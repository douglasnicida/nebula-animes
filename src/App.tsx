import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, ChevronLeft, ChevronRight, Play, Star, Sparkles, RotateCw, ArrowLeft, Clock3, Check, ChevronDown, Plus, Pencil, Trash2, X, Users, Copy, Radio } from 'lucide-react'
import liveChartIndex from './data/livechart-current-season.json'
import narutoFillers from './data/naruto-fillers.json'
import { supabase } from './utils/supabase'
import { loadOrCreateInitialProfile, syncInitialProgress } from './utils/profileBootstrap'
import {
  createWatchRoom,
  endWatchRoom,
  ensureAnonymousFirebaseUser,
  hasLegacySupabaseImport,
  importSupabaseSnapshotOnce,
  isFirebaseConfigured,
  joinWatchRoom,
  leaveWatchRoom,
  readFirebaseProfiles,
  saveFirebaseProfile,
  setFirebaseDefaultProfile,
  subscribeToProfileProgress,
  subscribeToWatchRoom,
  writeFirebaseProgress,
  writeWatchRoomPlayback,
  type WatchRoomState,
} from './utils/firebase'

type Anime = {
  id: number
  title: { english: string | null; romaji: string; native?: string | null }
  synonyms?: string[]
  seasonYear: number | null
  episodes: number | null
  averageScore: number | null
  description: string | null
  coverImage: { large: string; extraLarge: string }
  siteUrl: string
  genres: string[]
  season: string | null
  bannerImage: string | null
  format: string | null
  status: string
  nextAiringEpisode: { episode: number; airingAt?: number } | null
}
type RecentEpisode = { id: number; airingAt: number; episode: number; media: Anime }
type EpisodeProgress = { accessed: boolean; currentTime: number; updatedAt: number }
type PendingResume = { animeId: number; episode: number; seconds: number }
type Profile = { id: string; name: string; avatar: string; is_default: boolean; created_at: string; updated_at: string }
type RemoteEpisodeProgress = { profile_id: string; anime_id: number; episode: number; accessed: boolean; current_time: number; updated_at: string }
type ScheduleEntry = {
  mal_id: number
  url: string
  title: string
  title_english: string | null
  title_japanese: string | null
  airing: boolean
  episodes: number | null
  broadcast?: { day: string | null; time: string | null; timezone: string | null; string: string | null }
}
type ScheduleEpisode = ScheduleEntry & { nextAirAt: number }
type LiveChartEntry = { livechartId: number; anilistId: number; title: string; poster: string; nextEpisode: number | null; nextAiringAt: number | null }
const liveChartEntries = (liveChartIndex as { source: string; syncedAt: string; records: LiveChartEntry[] }).records
const liveChartByAniListId = new Map(liveChartEntries.map(entry => [entry.anilistId, entry]))
const liveChartAniListIds = liveChartEntries.map(entry => entry.anilistId)
type Route = { page: 'home' | 'recent' | 'anime'; animeId?: number; episode?: number }
type ApiEnvelope<T> = { data?: T; errors?: Array<{ message: string }> }
type AnimeEmbedPlayer = {
  command: (command: 'play' | 'pause' | 'seek', options?: { time: number }) => Promise<unknown>
  on: (listener: (message: { event: string; data?: { currentTime?: number } }) => void) => (() => void) | void
  destroy: () => void
}
type AnimeEmbedSdk = { connect: (iframe: HTMLIFrameElement) => AnimeEmbedPlayer }
declare global { interface Window { AnimeEmbed?: AnimeEmbedSdk } }

const api = 'https://graphql.anilist.co'
const fields = 'id title { english romaji } seasonYear episodes averageScore description coverImage { large extraLarge } siteUrl genres season bannerImage format status nextAiringEpisode { episode airingAt }'
const searchFields = `${fields.replace('title { english romaji }', 'title { english romaji native }')} synonyms`
const scheduleWindowSeconds = 7 * 24 * 60 * 60
const episodePageSize = 30
const saoPauloTimeZone = 'America/Sao_Paulo'
const episodeProgressStorageKey = 'nebula-episode-progress'
const activeProfileStorageKey = 'nebula-active-profile'
const legacyProgressMigratedKey = 'nebula-legacy-progress-migrated'
const profileAvatars = ['🌙', '🐱', '🦊', '🐼', '🐸', '🐰', '🐯', '⭐', '🌸', '🦄', '🐺', '🦉']
const iframePriorityHint = { fetchpriority: 'high' } as unknown as React.IframeHTMLAttributes<HTMLIFrameElement>
const fillerRangesByAnimeId = narutoFillers as unknown as Record<string, [number, number][]>
let animeEmbedSdkPromise: Promise<AnimeEmbedSdk> | null = null

function loadAnimeEmbedSdk() {
  if (window.AnimeEmbed) return Promise.resolve(window.AnimeEmbed)
  if (!animeEmbedSdkPromise) {
    animeEmbedSdkPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://animeembed.com/assets/sdk.js'
      script.async = true
      script.onload = () => window.AnimeEmbed ? resolve(window.AnimeEmbed) : reject(new Error('AnimeEmbed SDK indisponível'))
      script.onerror = () => reject(new Error('Não foi possível carregar os controles do player.'))
      document.head.appendChild(script)
    })
  }
  return animeEmbedSdkPromise
}

async function query<T>(queryText: string, variables: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(api, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: queryText, variables }),
  })
  if (!response.ok) throw new Error('AniList indisponível')
  const json = await response.json() as ApiEnvelope<T>
  if (json.errors?.length || !json.data) throw new Error(json.errors?.[0]?.message || 'Resposta inválida do AniList')
  return json.data
}

const safe = (items: Anime[]) => items.filter(a => !a.genres.some(g => ['Erotica', 'Hentai'].includes(g)))
const animeName = (anime: Anime) => anime.title.english || anime.title.romaji
function normalizeAnimeSearchTerm(value: string) {
  return value.normalize('NFKC').toLowerCase().normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '')
}
function animeSearchAliases(anime: Anime) {
  return [anime.title.english, anime.title.romaji, anime.title.native, ...(anime.synonyms || [])]
    .filter((title): title is string => Boolean(title))
    .map(normalizeAnimeSearchTerm)
}
function damerauLevenshtein(left: string, right: string) {
  const a = Array.from(left)
  const b = Array.from(right)
  const matrix = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + substitutionCost,
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        matrix[i][j] = Math.min(matrix[i][j], matrix[i - 2][j - 2] + 1)
      }
    }
  }
  return matrix[a.length][b.length]
}
function animeSearchScore(anime: Anime, term: string) {
  const normalizedTerm = normalizeAnimeSearchTerm(term)
  if (!normalizedTerm) return 0
  return Math.max(0, ...animeSearchAliases(anime).map(alias => {
    if (alias === normalizedTerm) return 1.3
    if (alias.startsWith(normalizedTerm)) return 1.15
    if (alias.includes(normalizedTerm)) return 1
    const length = Math.max(alias.length, normalizedTerm.length)
    if (!length) return 0
    return 1 - damerauLevenshtein(alias, normalizedTerm) / length
  }))
}
function transposeSearchVariants(term: string) {
  if (!/^[a-z\s'-]+$/i.test(term) || normalizeAnimeSearchTerm(term).length < 4) return []
  const parts = term.split(/(\s+)/)
  const variants = new Set<string>()
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const letters = Array.from(parts[partIndex])
    for (let index = 0; index < letters.length - 1; index++) {
      if (letters[index].toLowerCase() === letters[index + 1].toLowerCase()) continue
      const swapped = [...letters]
      ;[swapped[index], swapped[index + 1]] = [swapped[index + 1], swapped[index]]
      const candidateParts = [...parts]
      candidateParts[partIndex] = swapped.join('')
      const variant = candidateParts.join('').trim()
      if (variant && variant.toLowerCase() !== term.toLowerCase()) variants.add(variant)
    }
  }
  return [...variants].slice(0, 6)
}
function releasedEpisodes(anime: Anime) {
  if (anime.status === 'FINISHED') return anime.episodes || 0
  if (anime.nextAiringEpisode) return Math.max(0, anime.nextAiringEpisode.episode - 1)
  return 0
}
function readRoute(): Route {
  const hash = window.location.hash
  if (hash === '#recentes') return { page: 'recent' }
  const match = hash.match(/^#anime\/(\d+)(?:\/episode\/(\d+))?$/)
  if (match) return { page: 'anime', animeId: Number(match[1]), episode: match[2] ? Number(match[2]) : undefined }
  return { page: 'home' }
}
function episodeProgressKey(animeId: number, episode: number) {
  return `${animeId}:${episode}`
}
function profileProgressStorageKey(profileId: string) {
  return `${episodeProgressStorageKey}:${profileId}`
}
function readEpisodeProgress(storageKey = episodeProgressStorageKey): Record<string, EpisodeProgress> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed).flatMap(([key, value]) => {
      const keyMatch = key.match(/^(\d+):(\d+)$/)
      if (!keyMatch || Number(keyMatch[1]) < 1 || Number(keyMatch[2]) < 1 || !value || typeof value !== 'object' || Array.isArray(value)) return []
      const record = value as Partial<EpisodeProgress>
      const currentTime = Number(record.currentTime)
      if (!Number.isFinite(currentTime) || currentTime < 0 || typeof record.accessed !== 'boolean') return []
      const updatedAt = Number(record.updatedAt)
      return [[key, { accessed: record.accessed, currentTime, updatedAt: Number.isFinite(updatedAt) && updatedAt >= 0 ? updatedAt : 0 } satisfies EpisodeProgress]]
    }))
  } catch {
    return {}
  }
}
function writeEpisodeProgress(records: Record<string, EpisodeProgress>, storageKey = episodeProgressStorageKey) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(records))
  } catch {
    // Playback continues when browser storage is disabled or full.
  }
  return records
}
function markEpisodeAccessed(animeId: number, episode: number, storageKey = episodeProgressStorageKey) {
  if (!Number.isInteger(animeId) || animeId <= 0 || !Number.isInteger(episode) || episode <= 0) return readEpisodeProgress(storageKey)
  const records = readEpisodeProgress(storageKey)
  const key = episodeProgressKey(animeId, episode)
  const existing = records[key]
  records[key] = { accessed: true, currentTime: existing?.currentTime || 0, updatedAt: Date.now() }
  return writeEpisodeProgress(records, storageKey)
}
function saveEpisodeTime(animeId: number, episode: number, seconds: number, storageKey = episodeProgressStorageKey) {
  if (!Number.isInteger(animeId) || animeId <= 0 || !Number.isInteger(episode) || episode <= 0 || !Number.isFinite(seconds) || seconds < 0) return readEpisodeProgress(storageKey)
  const records = readEpisodeProgress(storageKey)
  records[episodeProgressKey(animeId, episode)] = { accessed: true, currentTime: seconds, updatedAt: Date.now() }
  return writeEpisodeProgress(records, storageKey)
}
function clearEpisodeTime(animeId: number, episode: number, storageKey = episodeProgressStorageKey) {
  if (!Number.isInteger(animeId) || animeId <= 0 || !Number.isInteger(episode) || episode <= 0) return readEpisodeProgress(storageKey)
  const records = readEpisodeProgress(storageKey)
  const key = episodeProgressKey(animeId, episode)
  records[key] = { accessed: true, currentTime: 0, updatedAt: Date.now() }
  return writeEpisodeProgress(records, storageKey)
}
function mergeEpisodeProgress(...collections: Record<string, EpisodeProgress>[]) {
  const merged: Record<string, EpisodeProgress> = {}
  for (const collection of collections) {
    for (const [key, progress] of Object.entries(collection)) {
      if (!merged[key] || progress.updatedAt >= merged[key].updatedAt) merged[key] = progress
    }
  }
  return merged
}
function toRemoteProgress(profileId: string, records: Record<string, EpisodeProgress>): RemoteEpisodeProgress[] {
  return Object.entries(records).flatMap(([key, progress]) => {
    const [animeId, episode] = key.split(':').map(Number)
    if (!Number.isInteger(animeId) || !Number.isInteger(episode)) return []
    return [{ profile_id: profileId, anime_id: animeId, episode, accessed: progress.accessed, current_time: progress.currentTime, updated_at: new Date(progress.updatedAt).toISOString() }]
  })
}
function fromRemoteProgress(rows: RemoteEpisodeProgress[]): Record<string, EpisodeProgress> {
  return Object.fromEntries(rows.map(row => [episodeProgressKey(row.anime_id, row.episode), {
    accessed: row.accessed,
    currentTime: Number(row.current_time) || 0,
    updatedAt: Date.parse(row.updated_at) || 0,
  }]))
}
function formatPlaybackTime(seconds: number) {
  const totalSeconds = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const remainder = totalSeconds % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}
function animeEmbedUrl(animeId: number, episode: number, start = 0, server: 1 | 2 = 1) {
  const url = new URL(`https://animeembed.com/embed/ani/${animeId}/${episode}`)
  url.searchParams.set('track', 'sub')
  url.searchParams.set('accent', 'b791f3')
  url.searchParams.set('captionSize', 's')
  url.searchParams.set('start', String(Math.max(0, Math.floor(start))))
  url.searchParams.set('server', String(server))
  return url.toString()
}
function isFillerEpisode(animeId: number, episode: number) {
  return (fillerRangesByAnimeId[String(animeId)] || []).some(([start, end]) => episode >= start && episode <= end)
}
function saoPauloDateKey(timestamp: number) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: saoPauloTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(timestamp * 1000)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value || ''
  return `${part('year')}-${part('month')}-${part('day')}`
}
function formatClock(timestamp: number) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: saoPauloTimeZone, hour: '2-digit', minute: '2-digit' }).format(timestamp * 1000)
}
function formatDayHeading(key: string) {
  const today = saoPauloDateKey(Math.floor(Date.now() / 1000))
  const yesterday = saoPauloDateKey(Math.floor(Date.now() / 1000) - 24 * 60 * 60)
  if (key === today) return 'Hoje'
  if (key === yesterday) return 'Ontem'
  const [year, month, day] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { timeZone: saoPauloTimeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(Date.UTC(year, month - 1, day, 15)))
}
function scheduleDayLabel(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { timeZone: saoPauloTimeZone, weekday: 'short' }).format(new Date(Date.UTC(year, month - 1, day, 15))).replace('.', '')
}
function scheduleDayFullLabel(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { timeZone: saoPauloTimeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(Date.UTC(year, month - 1, day, 15)))
}
function scheduleDayDate(key: string) {
  const [, month, day] = key.split('-')
  return `${day}/${month}`
}
function nextBroadcastTimestamp(item: ScheduleEntry, now = Date.now()) {
  const dayName = item.broadcast?.day?.trim().slice(0, 3).toLowerCase()
  const targetDay = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(dayName || '')
  const time = item.broadcast?.time?.match(/^(\d{1,2}):(\d{2})$/)
  if (targetDay < 0 || !time) return null
  const timezone = item.broadcast?.timezone || 'Asia/Tokyo'
  const hour = Number(time[1])
  const minute = Number(time[2])
  if (hour > 23 || minute > 59) return null

  try {
    const dateParts = (date: Date) => {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date)
      const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value || ''
      return { year: Number(value('year')), month: Number(value('month')), day: Number(value('day')), weekday: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(value('weekday').toLowerCase()), hour: Number(value('hour')), minute: Number(value('minute')) }
    }
    const localToUtc = (year: number, month: number, day: number) => {
      const desired = Date.UTC(year, month - 1, day, hour, minute)
      let epoch = desired
      for (let attempt = 0; attempt < 3; attempt++) {
        const actual = dateParts(new Date(epoch))
        epoch += desired - Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute)
      }
      return epoch
    }
    const current = dateParts(new Date(now))
    const daysUntil = targetDay - current.weekday
    let candidate = new Date(Date.UTC(current.year, current.month - 1, current.day + daysUntil))
    let epoch = localToUtc(candidate.getUTCFullYear(), candidate.getUTCMonth() + 1, candidate.getUTCDate())
    const todayKey = saoPauloDateKey(Math.floor(now / 1000))
    const candidateDayKey = saoPauloDateKey(Math.floor(epoch / 1000))
    // Keep today's broadcast slots visible after their time has passed.
    if (candidateDayKey === todayKey) return epoch
    if (epoch <= now) {
      candidate = new Date(Date.UTC(current.year, current.month - 1, current.day + daysUntil + 7))
      epoch = localToUtc(candidate.getUTCFullYear(), candidate.getUTCMonth() + 1, candidate.getUTCDate())
    }
    return epoch
  } catch {
    return null
  }
}
function scheduleAniListId(item: ScheduleEpisode) {
  const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const names = [item.title, item.title_english || '', item.title_japanese || ''].filter(Boolean).map(normalize)
  return liveChartEntries.find(entry => names.includes(normalize(entry.title)))?.anilistId
}

function Card({ anime }: { anime: Anime }) {
  const poster = anime.coverImage.extraLarge || anime.coverImage.large
  return <a className="anime-card" href={`#anime/${anime.id}`} title={`Abrir ${animeName(anime)}`}>
    <div className="poster-wrap"><img src={poster} alt={`Pôster de ${animeName(anime)}`} loading="lazy" /><span className="score"><Star size={12} fill="currentColor" /> {(anime.averageScore ? (anime.averageScore / 10).toFixed(1) : null) ?? '—'}</span><span className="poster-action"><Play size={16} fill="currentColor"/></span></div>
    <div className="card-copy"><h3>{animeName(anime)}</h3><p>{anime.season ? `${anime.season} · ` : ''}{anime.seasonYear || 'Ano indisponível'} <span>·</span> {releasedEpisodes(anime)} eps. lançados</p></div>
  </a>
}

function RecentEpisodeCard({ item }: { item: RecentEpisode }) {
  const sourceEntry = liveChartByAniListId.get(item.media.id)
  const title = sourceEntry?.title || animeName(item.media)
  const poster = sourceEntry?.poster || item.media.coverImage.extraLarge || item.media.coverImage.large
  return <a className="release-card" href={`#anime/${item.media.id}/episode/${item.episode}`} title={`Assistir ${title}, episódio ${item.episode}`}>
    <div className="release-poster"><img src={poster} alt={`Pôster de ${title}`} loading="lazy" decoding="async"/><span className="release-play"><Play size={18} fill="currentColor"/></span></div>
    <div className="release-copy"><p className="eyebrow">EPISÓDIO {item.episode}</p><h3>{title}</h3><time dateTime={new Date(item.airingAt * 1000).toISOString()}>{formatClock(item.airingAt)} · Brasília</time></div>
  </a>
}

function ScheduleItem({ item }: { item: ScheduleEpisode }) {
  const animeId = scheduleAniListId(item)
  const date = new Date(item.nextAirAt)
  const title = item.title_english || item.title
  return <a className="schedule-item" href={animeId ? `#anime/${animeId}` : item.url} target={animeId ? undefined : '_blank'} rel={animeId ? undefined : 'noreferrer'}>
    <time dateTime={date.toISOString()}>{formatClock(date.getTime() / 1000)}</time>
    <span><strong>{title}</strong><small>Episódio não informado · horário semanal</small></span>
    <ChevronRight size={15}/>
  </a>
}

export default function App() {
  const [recentEpisodes, setRecentEpisodes] = useState<RecentEpisode[]>([])
  const [weekSchedule, setWeekSchedule] = useState<ScheduleEpisode[]>([])
  const [selectedScheduleDay, setSelectedScheduleDay] = useState(() => saoPauloDateKey(Math.floor(Date.now() / 1000)))
  const [scheduleLoading, setScheduleLoading] = useState(true)
  const [scheduleError, setScheduleError] = useState(false)
  const [scheduleErrorMessage, setScheduleErrorMessage] = useState('')
  const [scheduleCollapsed, setScheduleCollapsed] = useState(false)
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<Anime[]>([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [route, setRoute] = useState<Route>(readRoute)
  const [recentPage, setRecentPage] = useState(1)
  const [hasMoreReleases, setHasMoreReleases] = useState(false)
  const [animeDetail, setAnimeDetail] = useState<Anime | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [episodePage, setEpisodePage] = useState(1)
  const [selectedEpisode, setSelectedEpisode] = useState(1)
  const [episodeProgress, setEpisodeProgress] = useState<Record<string, EpisodeProgress>>(readEpisodeProgress)
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [activeProfile, setActiveProfile] = useState<Profile | null>(null)
  const [profilesLoading, setProfilesLoading] = useState(true)
  const [profilePickerOpen, setProfilePickerOpen] = useState(true)
  const [profileEditorOpen, setProfileEditorOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null)
  const [profileNameDraft, setProfileNameDraft] = useState('')
  const [profileAvatarDraft, setProfileAvatarDraft] = useState(profileAvatars[0])
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileMessage, setProfileMessage] = useState('')
  const [firebaseUid, setFirebaseUid] = useState('')
  const [roomId, setRoomId] = useState('')
  const [roomState, setRoomState] = useState<WatchRoomState | null>(null)
  const [roomDialogOpen, setRoomDialogOpen] = useState(false)
  const [roomCodeDraft, setRoomCodeDraft] = useState('')
  const [roomBusy, setRoomBusy] = useState(false)
  const [roomMessage, setRoomMessage] = useState('')
  const [roomCopied, setRoomCopied] = useState(false)
  const lastRoomBroadcastAt = useRef(0)
  const lastAppliedRoomUpdate = useRef(0)
  const [pendingResume, setPendingResume] = useState<PendingResume | null>(null)
  const [playerSrc, setPlayerSrc] = useState('')
  const [playerControlReady, setPlayerControlReady] = useState(false)
  const [playerStatus, setPlayerStatus] = useState<'idle'|'loading'|'ready'|'playing'|'buffering'|'stalled'|'unavailable'>('idle')
  const [playerServer, setPlayerServer] = useState<1 | 2>(1)
  const [playerRetry, setPlayerRetry] = useState(0)
  const lastAutomaticEpisodeRequest = useRef('')
  const bufferingProgressBaseline = useRef<number | null>(null)
  const lastPlayerProgressTime = useRef<number | null>(null)
  const activeProfileRef = useRef<Profile | null>(null)
  const firebaseUidRef = useRef('')
  const roomStateRef = useRef<WatchRoomState | null>(null)
  const animeEmbedPlayerRef = useRef<AnimeEmbedPlayer | null>(null)
  const pendingProgressSync = useRef(new Map<string, RemoteEpisodeProgress>())
  const progressSyncTimer = useRef<number | null>(null)
  const progressSyncInFlight = useRef(false)
  activeProfileRef.current = activeProfile
  firebaseUidRef.current = firebaseUid
  roomStateRef.current = roomState
  function currentProgressStorageKey() {
    const profile = activeProfileRef.current
    return profile ? profileProgressStorageKey(profile.id) : episodeProgressStorageKey
  }
  function getEpisodeProgress(animeId: number, episode: number) {
    return episodeProgress[episodeProgressKey(animeId, episode)] || null
  }
  async function flushProgressSync() {
    if (progressSyncTimer.current !== null) {
      window.clearTimeout(progressSyncTimer.current)
      progressSyncTimer.current = null
    }
    if (progressSyncInFlight.current || pendingProgressSync.current.size === 0) return
    const batch = [...pendingProgressSync.current.entries()]
    batch.forEach(([key]) => pendingProgressSync.current.delete(key))
    progressSyncInFlight.current = true
    const { error: syncError } = await supabase.from('episode_progress').upsert(batch.map(([, row]) => row), { onConflict: 'profile_id,anime_id,episode' })
    progressSyncInFlight.current = false
    if (syncError) {
      batch.forEach(([key, row]) => pendingProgressSync.current.set(key, row))
      setProfileMessage('Não foi possível sincronizar agora. O progresso continua salvo neste navegador.')
    } else {
      setProfileMessage('')
    }
    if (pendingProgressSync.current.size > 0) progressSyncTimer.current = window.setTimeout(() => void flushProgressSync(), 1000)
  }
  function queueProgressSync(profileId: string, animeId: number, episode: number, progress: EpisodeProgress) {
    const key = `${profileId}:${animeId}:${episode}`
    pendingProgressSync.current.set(key, {
      profile_id: profileId,
      anime_id: animeId,
      episode,
      accessed: progress.accessed,
      current_time: progress.currentTime,
      updated_at: new Date(progress.updatedAt).toISOString(),
    })
    if (progressSyncTimer.current === null) progressSyncTimer.current = window.setTimeout(() => void flushProgressSync(), 1500)
  }
  function storeEpisodeProgress(records: Record<string, EpisodeProgress>, animeId: number, episode: number) {
    writeEpisodeProgress(records, currentProgressStorageKey())
    setEpisodeProgress(records)
    const profile = activeProfileRef.current
    const progress = records[episodeProgressKey(animeId, episode)]
    if (profile && progress) {
      if (firebaseUidRef.current) {
        void writeFirebaseProgress(profile.id, animeId, episode, progress).catch(() => {
          setProfileMessage('Não foi possível sincronizar com Firebase agora. O progresso continua salvo neste navegador.')
        })
      } else {
        queueProgressSync(profile.id, animeId, episode, progress)
      }
    }
  }
  function broadcastRoomPlayback(playing: boolean, currentTime: number, animeId = animeDetail?.id || 0, episode = selectedEpisode) {
    const room = roomStateRef.current
    if (!room || room.hostUid !== firebaseUidRef.current || !animeId || episode < 1) return
    const now = Date.now()
    const sameEpisode = room.animeId === animeId && room.episode === episode
    if (sameEpisode && now - lastRoomBroadcastAt.current < 4000 && playing === room.playing) return
    lastRoomBroadcastAt.current = now
    const playback = { animeId, episode, playing, currentTime: Math.max(0, currentTime), updatedAt: now }
    roomStateRef.current = { ...room, ...playback }
    setRoomState(roomStateRef.current)
    void writeWatchRoomPlayback(room.roomId, playback).catch(() => setRoomMessage('A conexão da sala caiu. O player continua funcionando localmente.'))
  }

  async function startWatchRoom() {
    if (!firebaseUid || !animeDetail || selectedEpisode < 1) {
      setRoomMessage('Abra um episódio e aguarde a conexão ao Firebase para criar uma sala.')
      return
    }
    setRoomBusy(true)
    setRoomMessage('')
    try {
      const startAt = lastPlayerProgressTime.current ?? getEpisodeProgress(animeDetail.id, selectedEpisode)?.currentTime ?? 0
      const createdRoomId = await createWatchRoom(animeDetail.id, selectedEpisode, firebaseUid, activeProfile?.name || 'Visitante', startAt)
      const initialRoom: WatchRoomState = {
        roomId: createdRoomId,
        animeId: animeDetail.id,
        episode: selectedEpisode,
        hostUid: firebaseUid,
        playing: false,
        currentTime: startAt,
        updatedAt: Date.now(),
        createdAt: Date.now(),
        participants: { [firebaseUid]: { name: activeProfile?.name || 'Visitante', joinedAt: Date.now() } },
      }
      roomStateRef.current = initialRoom
      setRoomState(initialRoom)
      setRoomId(createdRoomId)
      setRoomDialogOpen(false)
    } catch {
      setRoomMessage('Não foi possível criar a sala. Confira as regras do Realtime Database.')
    } finally {
      setRoomBusy(false)
    }
  }

  async function enterWatchRoom() {
    if (!firebaseUid) {
      setRoomMessage('Aguarde a conexão ao Firebase e tente novamente.')
      return
    }
    setRoomBusy(true)
    setRoomMessage('')
    try {
      const joinedRoom = await joinWatchRoom(roomCodeDraft, firebaseUid, activeProfile?.name || 'Visitante')
      roomStateRef.current = joinedRoom
      setRoomState(joinedRoom)
      setRoomId(joinedRoom.roomId)
      setRoomDialogOpen(false)
      const destination = `#anime/${joinedRoom.animeId}/episode/${joinedRoom.episode}`
      if (window.location.hash === destination) requestEpisode(joinedRoom.animeId, joinedRoom.episode)
      else window.location.hash = destination
    } catch (error) {
      setRoomMessage(error instanceof Error ? error.message : 'Não foi possível entrar na sala.')
    } finally {
      setRoomBusy(false)
    }
  }

  async function exitWatchRoom() {
    const currentRoom = roomStateRef.current
    const uid = firebaseUidRef.current
    setRoomId('')
    setRoomState(null)
    roomStateRef.current = null
    if (currentRoom && uid) {
      if (currentRoom.hostUid === uid) await endWatchRoom(currentRoom.roomId).catch(() => undefined)
      else await leaveWatchRoom(currentRoom.roomId, uid).catch(() => undefined)
    }
  }

  async function copyRoomLink() {
    if (!roomId) return
    const link = `${window.location.origin}${window.location.pathname}#watch/${roomId}`
    try {
      await navigator.clipboard.writeText(link)
      setRoomCopied(true)
      window.setTimeout(() => setRoomCopied(false), 1800)
    } catch {
      setRoomMessage(`Compartilhe este código: ${roomId}`)
    }
  }

  function selectProfile(profile: Profile) {
    setActiveProfile(profile)
    activeProfileRef.current = profile
    try { localStorage.setItem(activeProfileStorageKey, profile.id) } catch { /* storage is optional */ }
    setProfilePickerOpen(false)
    setProfileEditorOpen(false)
    setProfileMessage('')
  }

  function editProfile(profile?: Profile) {
    setEditingProfile(profile || null)
    setProfileNameDraft(profile?.name || '')
    setProfileAvatarDraft(profile?.avatar || profileAvatars[0])
    setProfileEditorOpen(true)
  }

  async function saveProfileDraft(event: FormEvent) {
    event.preventDefault()
    const name = profileNameDraft.trim()
    if (!name) return
    setProfileBusy(true)
    try {
      const now = new Date().toISOString()
      const profile: Profile = {
        id: editingProfile?.id || crypto.randomUUID(),
        name,
        avatar: profileAvatarDraft,
        is_default: editingProfile?.is_default || profiles.length === 0,
        created_at: editingProfile?.created_at || now,
        updated_at: now,
      }
      if (isFirebaseConfigured()) {
        await saveFirebaseProfile(profile)
        if (profile.is_default) await setFirebaseDefaultProfile(profile.id)
      } else if (editingProfile) {
        const { error: updateError } = await supabase.from('profiles').update({ name, avatar: profile.avatar, updated_at: now }).eq('id', profile.id)
        if (updateError) throw updateError
      } else {
        const { data, error: insertError } = await supabase.from('profiles').insert({ name, avatar: profile.avatar, is_default: profile.is_default }).select('id,name,avatar,is_default,created_at,updated_at').single()
        if (insertError) throw insertError
        profile.id = (data as Profile).id
      }
      const updatedProfiles = editingProfile
        ? profiles.map(item => item.id === profile.id ? { ...profile, is_default: item.is_default } : item)
        : [...profiles, profile]
      setProfiles(updatedProfiles)
      if (!activeProfile || editingProfile?.id === activeProfile.id) selectProfile(profile)
      setProfileEditorOpen(false)
      setProfileMessage('')
    } catch {
      setProfileMessage('Não foi possível salvar esse perfil. Tente novamente.')
    } finally {
      setProfileBusy(false)
    }
  }

  async function makeDefaultProfile(profile: Profile) {
    try {
      if (isFirebaseConfigured()) await setFirebaseDefaultProfile(profile.id)
      else {
        const { error: defaultError } = await supabase.rpc('set_default_profile', { profile_uuid: profile.id })
        if (defaultError) throw defaultError
      }
      setProfiles(items => items.map(item => ({ ...item, is_default: item.id === profile.id })))
      setProfileMessage('')
    } catch {
      setProfileMessage('Não foi possível salvar o perfil padrão.')
    }
  }

  async function deleteProfile(profile: Profile) {
    if (profiles.length < 2) {
      setProfileMessage('Mantenha pelo menos um perfil.')
      return
    }
    setProfileBusy(true)
    try {
      const remaining = profiles.filter(item => item.id !== profile.id)
      if (isFirebaseConfigured()) {
        if (profile.is_default) await setFirebaseDefaultProfile(remaining[0].id)
        const { removeFirebaseProfile } = await import('./utils/firebase')
        await removeFirebaseProfile(profile.id)
      } else {
        if (profile.is_default) {
          const { error: defaultError } = await supabase.rpc('set_default_profile', { profile_uuid: remaining[0].id })
          if (defaultError) throw defaultError
        }
        const { error: deleteError } = await supabase.from('profiles').delete().eq('id', profile.id)
        if (deleteError) throw deleteError
      }
      setProfiles(remaining)
      if (activeProfile?.id === profile.id) selectProfile(remaining.find(item => item.is_default) || remaining[0])
    } catch {
      setProfileMessage('Não foi possível remover esse perfil.')
    } finally {
      setProfileBusy(false)
    }
  }
  const [range] = useState(() => {
    const now = Math.floor(Date.now() / 1000)
    return { from: now - scheduleWindowSeconds, to: now }
  })
  const scheduleDays = useMemo(() => {
    const today = saoPauloDateKey(Math.floor(Date.now() / 1000))
    const start = Math.floor(Date.parse(`${today}T00:00:00-03:00`) / 1000)
    return Array.from({ length: 7 }, (_, index) => {
      const key = saoPauloDateKey(start + index * 24 * 60 * 60)
      return { key, label: scheduleDayLabel(key), date: scheduleDayDate(key), fullLabel: scheduleDayFullLabel(key) }
    })
  }, [])

  useEffect(() => {
    const syncRoute = () => setRoute(readRoute())
    window.addEventListener('hashchange', syncRoute)
    return () => window.removeEventListener('hashchange', syncRoute)
  }, [])

  useEffect(() => {
    const showRoomJoin = () => {
      const match = window.location.hash.match(/^#watch\/([0-9a-f-]{20,36})$/i)
      if (!match) return
      setRoomCodeDraft(match[1])
      setRoomDialogOpen(true)
    }
    showRoomJoin()
    window.addEventListener('hashchange', showRoomJoin)
    return () => window.removeEventListener('hashchange', showRoomJoin)
  }, [])

  useEffect(() => {
    let alive = true
    async function loadProfiles() {
      let savedProfileId = ''
      try { savedProfileId = localStorage.getItem(activeProfileStorageKey) || '' } catch { /* storage is optional */ }
      try {
        if (isFirebaseConfigured()) {
          const user = await ensureAnonymousFirebaseUser()
          if (!alive) return
          setFirebaseUid(user.uid)

          try {
            const imported = await hasLegacySupabaseImport()
            if (!imported) {
              const [profileResult, progressResult] = await Promise.all([
                supabase.from('profiles').select('id,name,avatar,is_default,created_at,updated_at').order('created_at'),
                supabase.from('episode_progress').select('profile_id,anime_id,episode,accessed,current_time,updated_at'),
              ])
              if (profileResult.error || progressResult.error) {
                throw new Error(profileResult.error?.message || progressResult.error?.message || 'Não foi possível ler os dados antigos.')
              }
              await importSupabaseSnapshotOnce(
                (profileResult.data || []) as Profile[],
                (progressResult.data || []) as RemoteEpisodeProgress[],
              )
            }
            if (alive) setProfileMessage('')
          } catch {
            if (alive) setProfileMessage('O Firebase conectou, mas a importação do Supabase ainda não terminou. Os dados antigos continuam preservados no Supabase.')
          }

          let { profiles: loadedProfiles, defaultProfileId } = await readFirebaseProfiles()
          if (!loadedProfiles.length) {
            const now = new Date().toISOString()
            const newProfile: Profile = {
              id: crypto.randomUUID(), name: 'Meu perfil', avatar: profileAvatars[0], is_default: true, created_at: now, updated_at: now,
            }
            await saveFirebaseProfile(newProfile)
            await setFirebaseDefaultProfile(newProfile.id)
            loadedProfiles = [newProfile]
            defaultProfileId = newProfile.id
          } else if (!defaultProfileId) {
            const first = loadedProfiles[0]
            await setFirebaseDefaultProfile(first.id)
            defaultProfileId = first.id
            loadedProfiles = loadedProfiles.map(profile => ({ ...profile, is_default: profile.id === defaultProfileId }))
          }
          if (!alive) return
          setProfiles(loadedProfiles)
          const initialProfile = loadedProfiles.find(profile => profile.id === savedProfileId)
            || loadedProfiles.find(profile => profile.id === defaultProfileId)
            || loadedProfiles[0]
          setActiveProfile(initialProfile)
          setProfilePickerOpen(!savedProfileId)
          try { localStorage.setItem(activeProfileStorageKey, initialProfile.id) } catch { /* storage is optional */ }
          return
        }

        const { profiles: loadedProfiles, profile: initialProfile } = await loadOrCreateInitialProfile({
          loadProfiles: async () => {
            const { data, error } = await supabase.from('profiles')
              .select('id,name,avatar,is_default,created_at,updated_at')
              .order('created_at')
            return { data: data as Profile[] | null, error }
          },
          createDefaultProfile: async () => {
            const { data, error } = await supabase.from('profiles')
              .insert({ name: 'Meu perfil', avatar: profileAvatars[0], is_default: true })
              .select('id,name,avatar,is_default,created_at,updated_at')
              .single()
            return { data: data as Profile | null, error }
          },
        }, savedProfileId)
        if (!alive) return
        setProfiles(loadedProfiles)
        if (initialProfile) {
          setActiveProfile(initialProfile)
          setProfilePickerOpen(!savedProfileId)
          try { localStorage.setItem(activeProfileStorageKey, initialProfile.id) } catch { /* storage is optional */ }
        } else {
          setProfilePickerOpen(true)
        }
        setProfileMessage('')
      } catch {
        if (alive) setProfileMessage(isFirebaseConfigured()
          ? 'Não foi possível conectar ao Firebase. Confira as variáveis e as regras do Realtime Database.'
          : 'Não foi possível inicializar os perfis. Aplique as migrations do Supabase e recarregue.')
      } finally {
        if (alive) setProfilesLoading(false)
      }
    }
    void loadProfiles()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!activeProfile) return
    const profile = activeProfile
    let alive = true
    const storageKey = profileProgressStorageKey(profile.id)
    const cachedRecords = readEpisodeProgress(storageKey)
    let legacyRecords: Record<string, EpisodeProgress> = {}
    let migrationComplete = false
    let storage: Storage | null = null
    try {
      storage = window.localStorage
      migrationComplete = storage.getItem(legacyProgressMigratedKey) === 'true'
      if (!migrationComplete) legacyRecords = readEpisodeProgress()
    } catch { /* local cache is optional */ }
    setEpisodeProgress(mergeEpisodeProgress(cachedRecords, legacyRecords))
    if (isFirebaseConfigured()) {
      const unsubscribe = subscribeToProfileProgress(profile.id, remoteRecords => {
        if (!alive) return
        const merged = mergeEpisodeProgress(cachedRecords, legacyRecords, remoteRecords)
        setEpisodeProgress(merged)
        writeEpisodeProgress(merged, storageKey)
        const remoteNewer = Object.entries(merged).filter(([key, value]) => !remoteRecords[key] || value.updatedAt > remoteRecords[key].updatedAt)
        for (const [key, progress] of remoteNewer) {
          const [animeId, episode] = key.split(':').map(Number)
          if (Number.isInteger(animeId) && Number.isInteger(episode)) {
            void writeFirebaseProgress(profile.id, animeId, episode, progress)
          }
        }
        try { localStorage.setItem(legacyProgressMigratedKey, 'true') } catch { /* optional */ }
      })
      return () => { alive = false; unsubscribe() }
    }
    async function loadProfileProgress() {
      const { data, error: loadError } = await supabase.from('episode_progress')
        .select('profile_id,anime_id,episode,accessed,current_time,updated_at')
        .eq('profile_id', profile.id)
      if (!alive) return
      if (loadError) {
        setProfileMessage('O progresso local está disponível, mas não foi possível ler o Supabase. Confira a migration inicial e tente novamente.')
        return
      }
      const remoteRecords = fromRemoteProgress((data || []) as RemoteEpisodeProgress[])
      const merged = mergeEpisodeProgress(cachedRecords, legacyRecords, remoteRecords)
      setEpisodeProgress(merged)
      writeEpisodeProgress(merged, storageKey)
      const remoteByKey = remoteRecords
      const localNewer = Object.fromEntries(Object.entries(merged).filter(([key, value]) => !remoteByKey[key] || value.updatedAt > remoteByKey[key].updatedAt))
      const localRows = toRemoteProgress(profile.id, localNewer)
      if (!migrationComplete && storage) {
        try {
          await syncInitialProgress(storage, legacyProgressMigratedKey, localRows, async rows => {
            const { error: syncError } = await supabase.from('episode_progress')
              .upsert(rows, { onConflict: 'profile_id,anime_id,episode' })
            return { error: syncError }
          })
          if (alive) setProfileMessage('')
        } catch {
          if (!alive) return
          setProfileMessage('O progresso continua salvo neste navegador, mas não foi possível migrá-lo para o Supabase. A sincronização será tentada novamente.')
          for (const row of localRows) {
            queueProgressSync(profile.id, row.anime_id, row.episode, {
              accessed: row.accessed,
              currentTime: row.current_time,
              updatedAt: Date.parse(row.updated_at),
            })
          }
        }
      } else if (localRows.length > 0) {
        for (const row of localRows) {
          queueProgressSync(profile.id, row.anime_id, row.episode, {
            accessed: row.accessed,
            currentTime: row.current_time,
            updatedAt: Date.parse(row.updated_at),
          })
        }
      }
    }
    void loadProfileProgress()
    return () => { alive = false }
  }, [activeProfile?.id])

  useEffect(() => {
    let alive = true
    query<{ Page: { pageInfo: { hasNextPage: boolean }; airingSchedules: RecentEpisode[] } }>(
      `query($ids:[Int],$from:Int,$to:Int){Page(page:1,perPage:50){pageInfo{hasNextPage} airingSchedules(mediaId_in:$ids,airingAt_greater:$from,airingAt_lesser:$to,notYetAired:false,sort:TIME_DESC){id airingAt episode media{${fields}}}}}`,
      { ids: liveChartAniListIds, from: range.from, to: range.to },
    ).then(releases => {
      if (!alive) return
      setRecentEpisodes(releases.Page.airingSchedules.filter(entry => entry.media && !entry.media.genres.some(g => ['Erotica', 'Hentai'].includes(g))))
      setHasMoreReleases(releases.Page.pageInfo.hasNextPage)
      setError('')
    }).catch(() => alive && setError('Não foi possível consultar o catálogo agora. Tente novamente em instantes.')).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [range])

  useEffect(() => {
    let alive = true
    const loadWeekSchedule = async () => {
      try {
        const response = await fetch('/api/jikan/schedules')
        const body = await response.json() as ScheduleEntry[] | { error?: string }
        if (!response.ok) throw new Error(!Array.isArray(body) ? body.error : 'Tenrai indisponível')
        if (!Array.isArray(body)) throw new Error(body.error || 'Resposta inválida da Tenrai')
        if (!alive) return
        setWeekSchedule(body.flatMap(item => {
          const nextAirAt = nextBroadcastTimestamp(item)
          return item.airing && nextAirAt !== null ? [{ ...item, nextAirAt }] : []
        }))
        setScheduleError(false)
        setScheduleErrorMessage('')
      } catch (cause) {
        if (alive) {
          setScheduleError(true)
          setScheduleErrorMessage(cause instanceof Error ? cause.message : 'Não foi possível carregar a programação.')
        }
      } finally {
        if (alive) setScheduleLoading(false)
      }
    }
    void loadWeekSchedule()
    return () => { alive = false }
  }, [])

  const recentGroups = useMemo(() => {
    const groups = new Map<string, RecentEpisode[]>()
    for (const item of recentEpisodes) {
      const key = saoPauloDateKey(item.airingAt)
      groups.set(key, [...(groups.get(key) || []), item])
    }
    return [...groups.entries()]
  }, [recentEpisodes])
  const selectedSchedule = useMemo(() => weekSchedule.filter(item => saoPauloDateKey(Math.floor(item.nextAirAt / 1000)) === selectedScheduleDay).sort((a,b) => a.nextAirAt - b.nextAirAt), [weekSchedule, selectedScheduleDay])

  const animeById = useMemo(() => {
    const all = [...results, ...recentEpisodes.map(entry => entry.media)]
    return new Map(all.map(anime => [anime.id, anime]))
  }, [results, recentEpisodes])

  useEffect(() => {
    if (route.page !== 'anime' || !route.animeId) {
      lastAutomaticEpisodeRequest.current = ''
      setAnimeDetail(null)
      setDetailLoading(false)
      setPlayerSrc('')
      setPlayerStatus('idle')
      setPendingResume(null)
      return
    }
    const cached = animeById.get(route.animeId)
    if (cached) {
      setAnimeDetail(cached)
      setDetailLoading(false)
      return
    }
    let alive = true
    setAnimeDetail(null)
    setDetailLoading(true)
    query<{ Media: Anime | null }>(`query($id:Int){Media(id:$id,type:ANIME){${fields}}}`, { id: route.animeId })
      .then(data => alive && setAnimeDetail(data.Media))
      .catch(() => alive && setError('Não foi possível abrir os dados deste anime. Tente novamente.'))
      .finally(() => alive && setDetailLoading(false))
    return () => { alive = false }
  }, [route.page, route.animeId, animeById])

  useEffect(() => {
    if (route.page !== 'anime' || !animeDetail || animeDetail.id !== route.animeId) return
    if (!route.episode || route.episode < 1) {
      lastAutomaticEpisodeRequest.current = ''
      lastPlayerProgressTime.current = null
      bufferingProgressBaseline.current = null
      setPendingResume(null)
      setSelectedEpisode(0)
      setEpisodePage(1)
      setPlayerSrc('')
      setPlayerStatus('idle')
      return
    }
    setEpisodePage(Math.max(1, Math.ceil(route.episode / episodePageSize)))
    const routeKey = `${route.animeId}:${route.episode}`
    if (lastAutomaticEpisodeRequest.current !== routeKey) {
      lastAutomaticEpisodeRequest.current = routeKey
      requestEpisode(animeDetail.id, route.episode)
    }
  }, [route.page, route.animeId, route.episode, animeDetail, recentEpisodes])

  useEffect(() => {
    const onPlayerMessage = (event: MessageEvent) => {
      const frame = document.querySelector<HTMLIFrameElement>('.embedded-player')
      if (event.origin !== 'https://animeembed.com' || event.source !== frame?.contentWindow) return
      const message = event.data
      if (!message || message.channel !== 'animeembed' || message.version !== 1) return
      if (message.event === 'ready') setPlayerStatus('ready')
      if (message.event === 'play') {
        setPlayerStatus('playing')
        bufferingProgressBaseline.current = null
        const animeId = Number(frame?.dataset.animeId)
        const episode = Number(frame?.dataset.episodeNumber)
        storeEpisodeProgress(markEpisodeAccessed(animeId, episode, currentProgressStorageKey()), animeId, episode)
        broadcastRoomPlayback(true, lastPlayerProgressTime.current || 0, animeId, episode)
      }
      if (message.event === 'pause') {
        const animeId = Number(frame?.dataset.animeId)
        const episode = Number(frame?.dataset.episodeNumber)
        broadcastRoomPlayback(false, lastPlayerProgressTime.current || 0, animeId, episode)
      }
      if (message.event === 'buffering') {
        // AnimeEmbed may emit buffering repeatedly while seeking. Keep the first
        // baseline so those events cannot postpone detecting resumed playback.
        if (bufferingProgressBaseline.current === null) {
          bufferingProgressBaseline.current = lastPlayerProgressTime.current
        }
        setPlayerStatus('buffering')
      }
      if (message.event === 'progress') {
        const animeId = Number(frame?.dataset.animeId)
        const episode = Number(frame?.dataset.episodeNumber)
        const messageAnimeId = message.animeId
        const messageEpisode = message.episode
        const currentTime = message.data?.currentTime
        if (messageAnimeId !== animeId || messageEpisode !== episode || typeof currentTime !== 'number' || !Number.isFinite(currentTime) || currentTime < 0) return
        storeEpisodeProgress(saveEpisodeTime(animeId, episode, currentTime, currentProgressStorageKey()), animeId, episode)
        const room = roomStateRef.current
        if (room?.hostUid === firebaseUidRef.current && Date.now() - lastRoomBroadcastAt.current >= 5000) {
          broadcastRoomPlayback(room.playing, currentTime, animeId, episode)
        }
        const previousTime = lastPlayerProgressTime.current
        lastPlayerProgressTime.current = currentTime
        if (bufferingProgressBaseline.current === null && previousTime !== null) {
          bufferingProgressBaseline.current = previousTime
        }
        if (bufferingProgressBaseline.current !== null && Math.abs(currentTime - bufferingProgressBaseline.current) > 0.25) {
          bufferingProgressBaseline.current = null
          setPlayerStatus(status => status === 'buffering' || status === 'stalled' ? 'playing' : status)
        }
      }
      if (message.event === 'ended') {
        const animeId = Number(frame?.dataset.animeId)
        const episode = Number(frame?.dataset.episodeNumber)
        storeEpisodeProgress(clearEpisodeTime(animeId, episode, currentProgressStorageKey()), animeId, episode)
      }
      if (message.event === 'error') setPlayerStatus('unavailable')
    }
    window.addEventListener('message', onPlayerMessage)
    return () => window.removeEventListener('message', onPlayerMessage)
  }, [])

  useEffect(() => {
    if (!playerSrc || playerStatus !== 'loading') return
    const timeout = window.setTimeout(() => setPlayerStatus(status => status === 'loading' ? 'unavailable' : status), 15000)
    return () => window.clearTimeout(timeout)
  }, [playerSrc, playerRetry, playerStatus])

  useEffect(() => {
    if (!playerSrc) return
    let alive = true
    let connectStarted = false
    let player: AnimeEmbedPlayer | null = null
    const connectPlayer = () => {
      if (connectStarted) return
      connectStarted = true
      const iframe = document.querySelector<HTMLIFrameElement>('.embedded-player')
      if (!iframe) return
      void loadAnimeEmbedSdk().then(sdk => {
        if (!alive || !iframe.isConnected) return
        player = sdk.connect(iframe)
        animeEmbedPlayerRef.current = player
        setPlayerControlReady(true)
      }).catch(() => undefined)
    }
    const iframe = document.querySelector<HTMLIFrameElement>('.embedded-player')
    iframe?.addEventListener('load', connectPlayer)
    if (iframe?.contentWindow) connectPlayer()
    return () => {
      alive = false
      iframe?.removeEventListener('load', connectPlayer)
      if (animeEmbedPlayerRef.current === player) animeEmbedPlayerRef.current = null
      setPlayerControlReady(false)
      player?.destroy()
    }
  }, [playerSrc, playerRetry])

  useEffect(() => {
    if (!roomId) return
    return subscribeToWatchRoom(roomId, room => {
      if (!room) {
        setRoomMessage('A sala foi encerrada ou não existe mais.')
        setRoomId('')
        setRoomState(null)
        roomStateRef.current = null
        return
      }
      roomStateRef.current = room
      setRoomState(room)
      if (room.hostUid === firebaseUidRef.current) return

      const targetHash = `#anime/${room.animeId}/episode/${room.episode}`
      if (window.location.hash !== targetHash) {
        setPendingResume(null)
        window.location.hash = targetHash
        return
      }
      if (playerStatus !== 'ready' || !playerControlReady || !animeEmbedPlayerRef.current || room.updatedAt <= lastAppliedRoomUpdate.current) return
      lastAppliedRoomUpdate.current = room.updatedAt
      const elapsed = room.playing ? Math.max(0, Date.now() - room.updatedAt) / 1000 : 0
      const expectedTime = room.currentTime + elapsed
      const localTime = lastPlayerProgressTime.current || 0
      if (Math.abs(expectedTime - localTime) > 2.5) {
        void animeEmbedPlayerRef.current?.command('seek', { time: expectedTime }).catch(() => undefined)
      }
      void animeEmbedPlayerRef.current?.command(room.playing ? 'play' : 'pause').catch(() => undefined)
    })
  }, [roomId, playerStatus, playerControlReady])

  useEffect(() => {
    if (!playerSrc || playerStatus !== 'buffering') return
    const timeout = window.setTimeout(() => setPlayerStatus(status => status === 'buffering' ? 'stalled' : status), 8000)
    return () => window.clearTimeout(timeout)
  }, [playerSrc, playerStatus])

  const detailAvailableEpisodes = animeDetail
    ? Math.max(releasedEpisodes(animeDetail), ...recentEpisodes.filter(item => item.media.id === animeDetail.id).map(item => item.episode), 0)
    : 0
  const resumableEpisode = useMemo(() => {
    if (!animeDetail) return null
    return Object.entries(episodeProgress)
      .map(([key, progress]) => {
        const [animeId, episode] = key.split(':').map(Number)
        return { animeId, episode, progress }
      })
      .filter(({ animeId, episode, progress }) => animeId === animeDetail.id && episode <= detailAvailableEpisodes && progress.accessed && progress.currentTime > 0)
      .sort((a, b) => b.progress.updatedAt - a.progress.updatedAt)[0] || null
  }, [animeDetail, detailAvailableEpisodes, episodeProgress])
  const totalEpisodePages = Math.ceil(detailAvailableEpisodes / episodePageSize)
  const currentEpisodes = Array.from({ length: Math.max(0, Math.min(episodePageSize, detailAvailableEpisodes - (episodePage - 1) * episodePageSize)) }, (_, index) => (episodePage - 1) * episodePageSize + index + 1)

  function playEpisode(episode: number) {
    if (!animeDetail || episode < 1 || episode > detailAvailableEpisodes) return
    const targetHash = `#anime/${animeDetail.id}/episode/${episode}`
    if (window.location.hash === targetHash) requestEpisode(animeDetail.id, episode)
    else window.location.hash = targetHash
    document.getElementById('anime-player')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  function requestEpisode(animeId: number, episode: number) {
    setSelectedEpisode(episode)
    setPlayerRetry(0)
    setPlayerServer(1)
    bufferingProgressBaseline.current = null
    lastPlayerProgressTime.current = null
    const savedSeconds = getEpisodeProgress(animeId, episode)?.currentTime || 0
    setPlayerSrc('')
    setPlayerStatus('idle')
    const room = roomStateRef.current
    if (room && room.hostUid !== firebaseUidRef.current && room.animeId === animeId && room.episode === episode) {
      setPendingResume(null)
      setPlayerStatus('loading')
      setPlayerSrc(animeEmbedUrl(animeId, episode, room.currentTime, 1))
      return
    }
    if (room && room.hostUid === firebaseUidRef.current && (room.animeId !== animeId || room.episode !== episode)) {
      broadcastRoomPlayback(false, 0, animeId, episode)
    }
    if (savedSeconds >= 1) {
      setPendingResume({ animeId, episode, seconds: savedSeconds })
      return
    }
    setPendingResume(null)
    setPlayerStatus('loading')
    setPlayerSrc(animeEmbedUrl(animeId, episode, 0, 1))
  }

  function resolveResume(continueFromSaved: boolean) {
    if (!pendingResume) return
    const { animeId, episode, seconds } = pendingResume
    setPlayerServer(1)
    bufferingProgressBaseline.current = null
    lastPlayerProgressTime.current = null
    if (continueFromSaved) {
      setPlayerSrc(animeEmbedUrl(animeId, episode, seconds, 1))
    } else {
      storeEpisodeProgress(clearEpisodeTime(animeId, episode, currentProgressStorageKey()), animeId, episode)
      setPlayerSrc(animeEmbedUrl(animeId, episode, 0, 1))
    }
    setPendingResume(null)
    setPlayerRetry(0)
    setPlayerStatus('loading')
  }

  function switchPlayerServer() {
    if (!animeDetail || selectedEpisode < 1) return
    const nextServer: 1 | 2 = playerServer === 1 ? 2 : 1
    const savedSeconds = getEpisodeProgress(animeDetail.id, selectedEpisode)?.currentTime || 0
    setPlayerServer(nextServer)
    setPlayerRetry(0)
    bufferingProgressBaseline.current = null
    lastPlayerProgressTime.current = null
    setPlayerStatus('loading')
    setPlayerSrc(animeEmbedUrl(animeDetail.id, selectedEpisode, savedSeconds, nextServer))
  }

  async function loadMoreReleases() {
    if (loadingMore || !hasMoreReleases) return
    const page = recentPage + 1
    setLoadingMore(true)
    try {
      const data = await query<{ Page: { pageInfo: { hasNextPage: boolean }; airingSchedules: RecentEpisode[] } }>(
        `query($page:Int,$ids:[Int],$from:Int,$to:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} airingSchedules(mediaId_in:$ids,airingAt_greater:$from,airingAt_lesser:$to,notYetAired:false,sort:TIME_DESC){id airingAt episode media{${fields}}}}}`,
        { page, ids: liveChartAniListIds, from: range.from, to: range.to },
      )
      setRecentEpisodes(items => [...items, ...data.Page.airingSchedules.filter(entry => entry.media && !entry.media.genres.some(g => ['Erotica', 'Hentai'].includes(g)))])
      setHasMoreReleases(data.Page.pageInfo.hasNextPage)
      setRecentPage(page)
    } catch {
      setError('Não foi possível carregar mais episódios agora.')
    } finally {
      setLoadingMore(false)
    }
  }

  async function doSearch(event: FormEvent) {
    event.preventDefault()
    const term = search.trim()
    if (!term) return
    setSearching(true)
    setError('')
    try {
      const searchQuery = `query($search:String){Page(page:1,perPage:24){media(type:ANIME,search:$search,sort:SEARCH_MATCH,isAdult:false){${searchFields}}}}`
      const searchFor = async (value: string) => {
        const data = await query<{ Page: { media: Anime[] } }>(searchQuery, { search: value })
        return safe(data.Page.media)
      }
      const primaryResults = await searchFor(term)
      let candidates = [...primaryResults]
      const bestPrimaryScore = Math.max(0, ...primaryResults.map(anime => animeSearchScore(anime, term)))
      if (bestPrimaryScore < 1.05) {
        const variants = transposeSearchVariants(term)
        const variantResults = await Promise.allSettled(variants.map(searchFor))
        candidates.push(...variantResults.flatMap(result => result.status === 'fulfilled' ? result.value : []))
      }
      const uniqueCandidates = [...new Map(candidates.map(anime => [anime.id, anime])).values()]
      setResults(uniqueCandidates
        .map((anime, index) => ({ anime, index, score: animeSearchScore(anime, term) }))
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .map(result => result.anime))
      if (window.location.hash !== '#top') window.location.hash = '#top'
      window.setTimeout(() => document.getElementById('busca')?.scrollIntoView({ behavior: 'smooth' }), 0)
    } catch {
      setError('A busca não respondeu. Aguarde um pouco e tente de novo.')
    } finally {
      setSearching(false)
    }
  }

  const playerStyle = { '--stage-width': '80vw', '--stage-height': '80vh' } as React.CSSProperties

  return <div className="app-shell min-h-screen bg-[#090b12] text-[#f4f5f8]">
    <header className="topbar minimal-topbar">
      <a href="#top" className="brand"><span className="brand-mark"><Sparkles size={19}/></span><span>NÉBULA<span className="brand-dot">.</span><small>CATÁLOGO DE ANIME</small></span></a>
      <form className="search-field" onSubmit={doSearch}><Search size={17}/><input aria-label="Buscar anime" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar anime…"/><button aria-label="Buscar" type="submit">↵</button></form>
      <button type="button" className="active-profile-button" onClick={()=>setProfilePickerOpen(true)} disabled={profilesLoading} aria-label="Trocar perfil"><span>{activeProfile?.avatar || '🌙'}</span><span>{activeProfile?.name || 'Perfis'}</span><ChevronDown size={14}/></button>
    </header>
    <main id="top">
      {profileMessage && <div className="error-note" role="alert">{profileMessage}</div>}
      {route.page === 'anime' ? <>
        {detailLoading && <section className="anime-detail-heading"><a className="back-link" href="#top"><ArrowLeft size={16}/> Voltar aos lançamentos</a><p className="eyebrow">PÁGINA DO ANIME</p><h1>Carregando anime…</h1></section>}
        {!detailLoading && !animeDetail && <section className="anime-detail-heading"><a className="back-link" href="#top"><ArrowLeft size={16}/> Voltar aos lançamentos</a><p className="eyebrow">PÁGINA DO ANIME</p><h1>Anime não encontrado</h1><p>{error || 'Não foi possível carregar os dados agora.'}</p></section>}
        {animeDetail && <>
          <section className={`anime-watch-section anime-watch-minimal${route.episode ? '' : ' anime-lobby-mode'}`}>
            <section id="anime-player" className="anime-player-panel" aria-label={route.episode ? `Player de ${animeName(animeDetail)}, episódio ${selectedEpisode}` : `Lobby de ${animeName(animeDetail)}`}>
              {route.episode ? <>
                <div className="watch-room-bar">
                  {!roomId ? <><button className="watch-room-button" disabled={!isFirebaseConfigured() || !firebaseUid} onClick={()=>setRoomDialogOpen(true)}><Users size={15}/> Assistir junto</button><span>{isFirebaseConfigured() ? 'Crie uma sala ou entre com um código.' : 'Configure o Firebase para abrir salas.'}</span></> : <><span className="watch-room-live"><Radio size={14}/> Sala ativa · {Object.keys(roomState?.participants || {}).length} conectados</span><code>{roomId}</code><button className="watch-room-icon-button" title="Copiar convite" aria-label="Copiar convite" onClick={copyRoomLink}><Copy size={14}/>{roomCopied ? 'Copiado' : 'Convidar'}</button><button className="watch-room-leave" onClick={()=>void exitWatchRoom()}>Sair</button></>}
                </div>
                <div className="player-stage" style={playerStyle}>
                  {playerSrc ? <iframe {...iframePriorityHint} key={`${playerSrc}-${playerRetry}`} className="embedded-player" data-anime-id={animeDetail.id} data-episode-number={selectedEpisode} title={`${animeName(animeDetail)} · episódio ${selectedEpisode}`} src={playerSrc} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen loading="eager" referrerPolicy="no-referrer"/> : <div className="player-empty"><Play size={28}/><span>Carregando episódio {selectedEpisode}…</span></div>}
                </div>
                {playerStatus === 'loading' && <div className="player-message" role="status">Carregando o player…</div>}{playerStatus === 'ready' && <div className="player-message" role="status">Player carregado. Use ▶ no vídeo para iniciar.</div>}{playerStatus === 'buffering' && <div className="player-message" role="status">Carregando o trecho selecionado…</div>}{playerStatus === 'stalled' && <div className="player-message unavailable" role="status"><strong>Este trecho está demorando para carregar.</strong><span>Você pode tentar o servidor {playerServer === 1 ? 2 : 1} e continuar do último ponto salvo ({formatPlaybackTime(episodeProgress[episodeProgressKey(animeDetail.id, selectedEpisode)]?.currentTime || 0)}).</span><button onClick={switchPlayerServer}><RotateCw size={13}/> Tentar servidor {playerServer === 1 ? 2 : 1}</button></div>}{playerStatus === 'unavailable' && <div className="player-message unavailable" role="status"><strong>Este episódio não está disponível na fonte.</strong><span>Tente recarregar ou selecione outro episódio.</span><button onClick={()=>{setPlayerRetry(retry=>retry+1);setPlayerStatus('loading')}}><RotateCw size={13}/> Tentar novamente</button></div>}
                <small className="player-attribution">Player AnimeEmbed · disponibilidade conforme a fonte.</small>
              </> : <div className="anime-lobby">
                <img src={animeDetail.coverImage.extraLarge || animeDetail.coverImage.large} alt={`Pôster de ${animeName(animeDetail)}`} />
                <div className="anime-lobby-copy">
                  <p className="eyebrow">LOBBY DO ANIME</p>
                  <h2>{animeName(animeDetail)}</h2>
                  <p>Escolha um episódio na lista para começar a assistir.</p>
                  {resumableEpisode && <button className="lobby-resume-button" onClick={()=>playEpisode(resumableEpisode.episode)}><Play size={15} fill="currentColor"/><span>Continuar episódio {resumableEpisode.episode}<small>Você parou em {formatPlaybackTime(resumableEpisode.progress.currentTime)}</small></span></button>}
                </div>
              </div>}
            </section>
            <section className="anime-detail-heading anime-detail-below-player">
              <a className="back-link" href="#top"><ArrowLeft size={16}/> Voltar aos lançamentos</a>
              <div className="anime-detail-summary"><div className="anime-detail-copy">
                <p className="eyebrow">{animeDetail.format || 'ANIME'}{animeDetail.season && animeDetail.seasonYear ? ` · ${animeDetail.season} ${animeDetail.seasonYear}` : ''}</p>
                <h1>{animeName(animeDetail)}</h1>
                <div className="detail-meta">{animeDetail.averageScore && <span className="rating"><Star size={14} fill="currentColor"/> {(animeDetail.averageScore / 10).toFixed(1)}</span>}<span>{detailAvailableEpisodes} episódios lançados</span>{animeDetail.status === 'RELEASING' && <span>Em exibição</span>}</div>
                <p>{animeDetail.description?.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim() || 'Selecione um episódio para assistir.'}</p>
                <div className="genre-list">{animeDetail.genres.slice(0,5).map(genre=><span key={genre}>{genre}</span>)}</div>
              </div></div>
            </section>
            <div className="episode-list-panel"><div className="episode-list-heading"><div><p className="eyebrow">EPISÓDIOS</p><h2>{detailAvailableEpisodes ? `${detailAvailableEpisodes} episódios` : 'Ainda sem episódios lançados'}</h2></div>{totalEpisodePages > 1 && <span>{(episodePage - 1) * episodePageSize + 1}–{Math.min(episodePage * episodePageSize, detailAvailableEpisodes)} de {detailAvailableEpisodes}</span>}</div>
              {detailAvailableEpisodes > 0 ? <><div className="episode-grid">{currentEpisodes.map(episode=>{const filler=isFillerEpisode(animeDetail.id,episode);const progress=episodeProgress[episodeProgressKey(animeDetail.id,episode)];const accessed=progress?.accessed;return <button key={episode} aria-label={`Episódio ${episode}${accessed ? `, já acessado${progress.currentTime > 0 ? `, parou em ${formatPlaybackTime(progress.currentTime)}` : ''}` : ''}`} className={`episode-button ${selectedEpisode === episode ? 'selected' : ''} ${filler ? 'filler' : ''} ${accessed ? 'accessed' : ''}`} onClick={()=>playEpisode(episode)}><Play size={12} fill="currentColor"/> Episódio {episode}{progress?.currentTime > 0 && <small className="episode-progress-badge">{formatPlaybackTime(progress.currentTime)}</small>}{accessed && <Check size={14} className="episode-accessed-check" aria-label="Já acessado"/>}{filler && <small className="episode-filler-badge">Filler</small>}</button>})}</div>{totalEpisodePages > 1 && <div className="episode-pagination"><button className="outline-btn" disabled={episodePage === 1} onClick={()=>setEpisodePage(page=>Math.max(1,page-1))}><ChevronLeft size={14}/> Anteriores</button><span>Página {episodePage} de {totalEpisodePages}</span><button className="outline-btn" disabled={episodePage >= totalEpisodePages} onClick={()=>setEpisodePage(page=>Math.min(totalEpisodePages,page+1))}>Próximos <ChevronRight size={14}/></button></div>}</> : <p className="empty-note">A agenda ainda não registra episódios lançados para este anime.</p>}
            </div>
          </section>
        </>}
      </> : <>
        <section className="home-release-heading"><p className="eyebrow">{liveChartIndex.source.replace('https://www.livechart.me/','').replace('/tv','').toUpperCase()} · LIVECHART</p><h1>{results.length ? `Resultados para “${search}”` : 'Últimos episódios'}</h1></section>
        {error && <div className="error-note">{error}</div>}
        {results.length > 0 && <section className="search-result-grid" aria-label="Resultados da busca">{results.map(anime=><Card key={anime.id} anime={anime}/>)}</section>}
        {!results.length && <div className="home-release-layout">
          {createPortal(<aside className={`today-schedule${scheduleCollapsed ? ' schedule-panel-collapsed' : ''}`} aria-labelledby="today-schedule-title">
            <div className="today-schedule-heading"><span className="schedule-clock-icon"><Clock3 size={17}/></span><div className="schedule-heading-copy"><p className="eyebrow">PROGRAMAÇÃO · BRASÍLIA</p><h2 id="today-schedule-title">Lançamentos</h2></div><button className="schedule-toggle" type="button" aria-expanded={!scheduleCollapsed} aria-label={scheduleCollapsed ? 'Expandir programação' : 'Recolher programação'} title={scheduleCollapsed ? 'Expandir programação' : 'Recolher programação'} onClick={() => setScheduleCollapsed(collapsed => !collapsed)}>{scheduleCollapsed ? <ChevronLeft size={17}/> : <ChevronRight size={17}/>}<span>{scheduleCollapsed ? 'Abrir' : 'Recolher'}</span></button></div>
            {!scheduleCollapsed && <div className="schedule-day-tabs" role="tablist" aria-label="Dias da programação">
              {scheduleDays.map((day,index)=><button key={day.key} type="button" role="tab" aria-label={`${index === 0 ? 'Hoje, ' : ''}${day.fullLabel}`} title={`${index === 0 ? 'Hoje, ' : ''}${day.fullLabel}`} aria-selected={selectedScheduleDay === day.key} className={selectedScheduleDay === day.key ? 'active' : ''} onClick={()=>setSelectedScheduleDay(day.key)}><span>{day.label}</span><small>{day.date}</small></button>)}
            </div>}
            {!scheduleCollapsed && selectedScheduleDay === scheduleDays[0]?.key && <p className="schedule-day-note">Os horários de hoje continuam visíveis mesmo depois de passarem.</p>}
            {!scheduleCollapsed && (scheduleLoading ? <p className="schedule-state">Buscando os lançamentos…</p> : scheduleError ? <p className="schedule-state">{scheduleErrorMessage || 'Não foi possível carregar a programação agora.'}</p> : selectedSchedule.length ? <div className="today-schedule-list">{selectedSchedule.map(item=><ScheduleItem key={item.mal_id} item={item}/>)}</div> : <p className="schedule-state">{`Não há lançamentos previstos para ${selectedScheduleDay === scheduleDays[0]?.key ? 'hoje' : formatDayHeading(selectedScheduleDay)}.`}</p>)}
          </aside>, document.body)}
          <div className="recent-releases-column">
            {loading ? <section className="release-grid home-release-grid" aria-label="Carregando episódios recentes">{Array.from({length:12},(_,i)=><div className="release-skeleton" key={i}/>)}</section> : recentGroups.map(([day, items])=><section className="release-day-group" key={day} aria-label={`Episódios lançados ${formatDayHeading(day)}`}><div className="release-day-heading"><h2>{formatDayHeading(day)}</h2><span>{items.length} {items.length === 1 ? 'episódio' : 'episódios'}</span></div><div className="release-grid home-release-grid">{items.map(item=><RecentEpisodeCard key={item.id} item={item}/>)}</div></section>)}
            {!loading && recentEpisodes.length === 0 && <p className="empty-note">Nenhum episódio lançado foi encontrado nos últimos sete dias para os animes desta temporada.</p>}
            {hasMoreReleases && <div className="load-more-wrap"><button className="outline-btn" onClick={loadMoreReleases} disabled={loadingMore}>{loadingMore ? 'Carregando…' : 'Carregar mais episódios'}</button></div>}
          </div>
        </div>}
      </>}
    </main>
    {profilePickerOpen && <div className="resume-overlay profile-overlay">
      <section className="profile-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-picker-title">
        <p className="eyebrow">QUEM ESTÁ ASSISTINDO?</p>
        <h2 id="profile-picker-title">Escolha um perfil</h2>
        {profilesLoading ? <p>Carregando perfis…</p> : <div className="profile-choice-list">{profiles.map(profile=><div className={`profile-choice${activeProfile?.id === profile.id ? ' current' : ''}`} key={profile.id}>
          <button className="profile-select-button" onClick={()=>selectProfile(profile)}><span className="profile-avatar">{profile.avatar}</span><span className="profile-name">{profile.name}{profile.is_default && <small>Padrão</small>}</span></button>
          <div className="profile-actions"><button title="Editar perfil" aria-label={`Editar ${profile.name}`} onClick={()=>editProfile(profile)}><Pencil size={14}/></button>{!profile.is_default && <button title="Definir como padrão" aria-label={`Definir ${profile.name} como padrão`} onClick={()=>void makeDefaultProfile(profile)}><Star size={14}/></button>}{profiles.length > 1 && <button title="Remover perfil" aria-label={`Remover ${profile.name}`} disabled={profileBusy} onClick={()=>void deleteProfile(profile)}><Trash2 size={14}/></button>}</div>
        </div>)}</div>}
        <button className="profile-add-button" onClick={()=>editProfile()}><Plus size={15}/> Adicionar perfil</button>
        {profileMessage && <p className="watch-room-message" role="status">{profileMessage}</p>}
      </section>
    </div>}
    {profileEditorOpen && <div className="resume-overlay profile-editor-overlay">
      <form className="profile-editor-dialog" onSubmit={saveProfileDraft}>
        <button type="button" className="watch-room-close" aria-label="Fechar" onClick={()=>setProfileEditorOpen(false)}><X size={17}/></button>
        <p className="eyebrow">PERFIS</p><h2>{editingProfile ? 'Editar perfil' : 'Novo perfil'}</h2>
        <label htmlFor="profile-name">Nome</label><input id="profile-name" maxLength={32} value={profileNameDraft} onChange={event=>setProfileNameDraft(event.target.value)} autoFocus required/>
        <span className="profile-avatar-label">Escolha uma imagem</span><div className="profile-avatar-options">{profileAvatars.map(avatar=><button type="button" key={avatar} className={profileAvatarDraft === avatar ? 'chosen' : ''} onClick={()=>setProfileAvatarDraft(avatar)} aria-label={`Avatar ${avatar}`}>{avatar}</button>)}</div>
        <button className="profile-save-button" disabled={profileBusy || !profileNameDraft.trim()}>{profileBusy ? 'Salvando…' : 'Salvar perfil'}</button>
      </form>
    </div>}
    {roomDialogOpen && <div className="resume-overlay watch-room-overlay">
      <section className="watch-room-dialog" role="dialog" aria-modal="true" aria-labelledby="watch-room-title">
        <button type="button" className="watch-room-close" aria-label="Fechar" onClick={()=>{setRoomDialogOpen(false);setRoomMessage('')}}><X size={17}/></button>
        <p className="eyebrow">SESSÃO COMPARTILHADA</p>
        <h2 id="watch-room-title">Assista em sincronia</h2>
        <p>O vídeo abre em cada dispositivo. A sala sincroniza episódio, pausa e posição.</p>
        {!isFirebaseConfigured() && <div className="error-note">Configure o Firebase seguindo <code>docs/firebase-setup.md</code> para ativar as salas.</div>}
        <button className="watch-room-create" disabled={!firebaseUid || !isFirebaseConfigured() || roomBusy || route.page !== 'anime' || !route.episode} onClick={()=>void startWatchRoom()}><Users size={15}/>{roomBusy ? 'Conectando…' : 'Criar sala com este episódio'}</button>
        <div className="watch-room-divider"><span>ou entrar em uma sala</span></div>
        <label className="watch-room-code-label" htmlFor="watch-room-code">Código ou link de convite</label>
        <div className="watch-room-join-row"><input id="watch-room-code" value={roomCodeDraft} onChange={event=>setRoomCodeDraft(event.target.value)} placeholder="Cole o código ou link"/><button disabled={!firebaseUid || !isFirebaseConfigured() || roomBusy || !roomCodeDraft.trim()} onClick={()=>void enterWatchRoom()}>{roomBusy ? 'Entrando…' : 'Entrar'}</button></div>
        {roomMessage && <p className="watch-room-message" role="status">{roomMessage}</p>}
      </section>
    </div>}
    {pendingResume && animeDetail?.id === pendingResume.animeId && <div className="resume-overlay">
      <section className="resume-dialog" role="dialog" aria-modal="true" aria-labelledby="resume-dialog-title" aria-describedby="resume-dialog-description">
        <p className="eyebrow">CONTINUAR ASSISTINDO</p>
        <h2 id="resume-dialog-title">{animeName(animeDetail)} · Episódio {pendingResume.episode}</h2>
        <p id="resume-dialog-description">Você parou em <strong>{formatPlaybackTime(pendingResume.seconds)}</strong>. Quer continuar de onde parou?</p>
        <div className="resume-dialog-actions"><button className="resume-continue" onClick={()=>resolveResume(true)}>Continuar</button><button className="resume-restart" onClick={()=>resolveResume(false)}>Começar do início</button></div>
      </section>
    </div>}
    <footer><a className="brand footer-brand" href="#top"><span className="brand-mark"><Sparkles size={17}/></span><span>NÉBULA<span className="brand-dot">.</span><small>CATÁLOGO DE ANIME</small></span></a><span>Programação <a href="https://tenrai.org/" target="_blank" rel="noreferrer">Tenrai (compatível com Jikan)</a> · catálogo AniList / LiveChart</span></footer>
  </div>

}
