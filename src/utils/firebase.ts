import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  getAuth,
  signInAnonymously,
  type User,
} from 'firebase/auth'
import {
  getDatabase,
  get,
  onDisconnect,
  onValue,
  ref,
  remove,
  runTransaction,
  set,
  update,
  type Database,
  type Unsubscribe,
} from 'firebase/database'

export type FirebaseProfile = {
  id: string
  name: string
  avatar: string
  is_default: boolean
  created_at: string
  updated_at: string
}

export type FirebaseProgress = {
  accessed: boolean
  currentTime: number
  updatedAt: number
}

export type WatchRoomState = {
  roomId: string
  animeId: number
  episode: number
  hostUid: string
  playing: boolean
  currentTime: number
  updatedAt: number
  createdAt: number
  participants: Record<string, { name: string; joinedAt: number }>
}

export type WatchRoomPlayback = Pick<WatchRoomState, 'animeId' | 'episode' | 'playing' | 'currentTime' | 'updatedAt'>

let database: Database | null = null

export function isFirebaseConfigured() {
  return Boolean(
    import.meta.env.VITE_FIREBASE_API_KEY
      && import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
      && import.meta.env.VITE_FIREBASE_DATABASE_URL
      && import.meta.env.VITE_FIREBASE_STORAGE_BUCKET
      && import.meta.env.VITE_FIREBASE_PROJECT_ID
      && import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID
      && import.meta.env.VITE_FIREBASE_APP_ID,
  )
}

function getFirebaseDatabase() {
  if (database) return database
  if (!isFirebaseConfigured()) throw new Error('Firebase ainda não foi configurado.')

  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  }
  const app = getApps().length ? getApp() : initializeApp(config)
  database = getDatabase(app)
  return database
}

export async function ensureAnonymousFirebaseUser(): Promise<User> {
  getFirebaseDatabase()
  const auth = getAuth(getApp())
  if (auth.currentUser) return auth.currentUser
  const credential = await signInAnonymously(auth)
  return credential.user
}

export function getProfilesRef() {
  return ref(getFirebaseDatabase(), 'profiles')
}

export async function readFirebaseProfiles() {
  const [profilesSnapshot, defaultSnapshot] = await Promise.all([
    get(getProfilesRef()),
    get(getDefaultProfileRef()),
  ])
  const values = profilesSnapshot.val() as Record<string, Omit<FirebaseProfile, 'id'>> | null
  const defaultProfileId = defaultSnapshot.val() as string | null
  const profiles = Object.entries(values || {}).map(([id, profile]) => ({
    ...profile,
    id,
    is_default: id === defaultProfileId,
  }))
  return { profiles, defaultProfileId }
}

export async function hasLegacySupabaseImport() {
  const snapshot = await get(ref(getFirebaseDatabase(), 'system/migrations/supabase-import-v1'))
  return snapshot.exists()
}

export function getDefaultProfileRef() {
  return ref(getFirebaseDatabase(), 'settings/defaultProfileId')
}

export function getProfileProgressRef(profileId: string) {
  return ref(getFirebaseDatabase(), `progress/${profileId}`)
}

export async function writeFirebaseProgress(profileId: string, animeId: number, episode: number, progress: FirebaseProgress) {
  await runTransaction(ref(getFirebaseDatabase(), `progress/${profileId}/${animeId}_${episode}`), current => {
    if (current && Number(current.updatedAt) > progress.updatedAt) return
    return progress
  })
}

export function subscribeToProfileProgress(profileId: string, listener: (records: Record<string, FirebaseProgress>) => void): Unsubscribe {
  return onValue(getProfileProgressRef(profileId), snapshot => {
    const values = snapshot.val() as Record<string, FirebaseProgress> | null
    const records: Record<string, FirebaseProgress> = {}
    for (const [key, value] of Object.entries(values || {})) {
      const match = key.match(/^(\d+)_(\d+)$/)
      if (!match || !value || typeof value !== 'object') continue
      records[`${match[1]}:${match[2]}`] = {
        accessed: value.accessed === true,
        currentTime: Number(value.currentTime) || 0,
        updatedAt: Number(value.updatedAt) || 0,
      }
    }
    listener(records)
  })
}

export async function importSupabaseSnapshotOnce(
  profiles: FirebaseProfile[],
  progressRows: Array<{ profile_id: string; anime_id: number; episode: number; accessed: boolean; current_time: number; updated_at: string }>,
) {
  const db = getFirebaseDatabase()
  const marker = ref(db, 'system/migrations/supabase-import-v1')
  const alreadyImported = await new Promise<boolean>(resolve => onValue(marker, snapshot => resolve(snapshot.exists()), { onlyOnce: true }))
  if (alreadyImported) return false

  const writes: Record<string, unknown> = {}
  for (const profile of profiles) {
    writes[`profiles/${profile.id}`] = profile
    if (profile.is_default) writes['settings/defaultProfileId'] = profile.id
  }
  for (const row of progressRows) {
    writes[`progress/${row.profile_id}/${row.anime_id}_${row.episode}`] = {
      accessed: row.accessed,
      currentTime: Number(row.current_time) || 0,
      updatedAt: Date.parse(row.updated_at) || 0,
    }
  }
  if (Object.keys(writes).length) await update(ref(db), writes)
  await set(marker, { importedAt: Date.now(), profileCount: profiles.length, progressCount: progressRows.length })
  return true
}

export async function saveFirebaseProfile(profile: FirebaseProfile) {
  await set(ref(getFirebaseDatabase(), `profiles/${profile.id}`), profile)
}

export async function removeFirebaseProfile(profileId: string) {
  const db = getFirebaseDatabase()
  await Promise.all([
    remove(ref(db, `profiles/${profileId}`)),
    remove(ref(db, `progress/${profileId}`)),
  ])
}

export async function setFirebaseDefaultProfile(profileId: string) {
  await set(getDefaultProfileRef(), profileId)
}

function normalizeRoomId(roomId: string) {
  const inviteMatch = roomId.match(/#watch\/([0-9a-f-]{20,36})/i)
  const source = inviteMatch?.[1] || roomId
  return source.toLowerCase().replace(/[^a-f0-9-]/g, '').slice(0, 36)
}

export async function createWatchRoom(animeId: number, episode: number, hostUid: string, displayName: string, currentTime = 0) {
  const db = getFirebaseDatabase()
  const roomId = crypto.randomUUID()
  const now = Date.now()
  await set(ref(db, `rooms/${roomId}`), {
    animeId,
    episode,
    hostUid,
    playing: false,
    currentTime: Math.max(0, currentTime),
    updatedAt: now,
    createdAt: now,
    participants: { [hostUid]: { name: displayName, joinedAt: now } },
  })
  const memberRef = ref(db, `rooms/${roomId}/participants/${hostUid}`)
  await onDisconnect(memberRef).remove()
  return roomId
}

export async function joinWatchRoom(roomIdInput: string, uid: string, displayName: string) {
  const roomId = normalizeRoomId(roomIdInput)
  if (!roomId) throw new Error('Digite um código de sala válido.')
  const db = getFirebaseDatabase()
  const roomRef = ref(db, `rooms/${roomId}`)
  const room = await new Promise<WatchRoomState | null>((resolve, reject) => {
    onValue(roomRef, snapshot => {
      if (snapshot.exists()) resolve({ roomId, ...snapshot.val() } as WatchRoomState)
      else reject(new Error('Sala não encontrada. Confira o código e tente novamente.'))
    }, { onlyOnce: true })
  })
  const memberRef = ref(db, `rooms/${roomId}/participants/${uid}`)
  await onDisconnect(memberRef).remove()
  await set(memberRef, { name: displayName, joinedAt: Date.now() })
  return room
}

export function subscribeToWatchRoom(roomIdInput: string, listener: (room: WatchRoomState | null) => void): Unsubscribe {
  const roomId = normalizeRoomId(roomIdInput)
  return onValue(ref(getFirebaseDatabase(), `rooms/${roomId}`), snapshot => {
    listener(snapshot.exists() ? { roomId, ...snapshot.val() } as WatchRoomState : null)
  })
}

export async function writeWatchRoomPlayback(roomIdInput: string, playback: WatchRoomPlayback) {
  const roomId = normalizeRoomId(roomIdInput)
  await update(ref(getFirebaseDatabase(), `rooms/${roomId}`), playback)
}

export async function leaveWatchRoom(roomIdInput: string, uid: string) {
  const roomId = normalizeRoomId(roomIdInput)
  await remove(ref(getFirebaseDatabase(), `rooms/${roomId}/participants/${uid}`))
}

export async function endWatchRoom(roomIdInput: string) {
  const roomId = normalizeRoomId(roomIdInput)
  await remove(ref(getFirebaseDatabase(), `rooms/${roomId}`))
}
