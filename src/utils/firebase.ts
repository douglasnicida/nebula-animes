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

export type WatchRoomPlayback = {
  animeId: number
  episode: number
  playing: boolean
  currentTime: number
  updatedAt: number
  updatedBy?: string
}

export type WatchRoomState = {
  roomId: string
  hostUid: string
  createdAt: number
  participants: Record<string, { name: string; joinedAt: number }>
  playback: WatchRoomPlayback | null
}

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

  const rawDatabaseUrl = import.meta.env.VITE_FIREBASE_DATABASE_URL.trim()
  let parsedDatabaseUrl: URL
  try {
    parsedDatabaseUrl = new URL(rawDatabaseUrl)
  } catch {
    throw new Error('VITE_FIREBASE_DATABASE_URL inválida. Copie a URL exibida em Firebase Console → Realtime Database.')
  }
  const validDatabaseHost = parsedDatabaseUrl.hostname.endsWith('.firebaseio.com')
    || parsedDatabaseUrl.hostname.endsWith('.firebasedatabase.app')
  if (parsedDatabaseUrl.protocol !== 'https:' || !validDatabaseHost || parsedDatabaseUrl.pathname !== '/' || parsedDatabaseUrl.search || parsedDatabaseUrl.hash) {
    throw new Error('VITE_FIREBASE_DATABASE_URL inválida. Use a URL HTTPS completa copiada de Firebase Console → Realtime Database, sem aspas.')
  }

  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    databaseURL: parsedDatabaseUrl.origin,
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

export async function createWatchRoom(hostUid: string, displayName: string, playback: WatchRoomPlayback | null = null) {
  const db = getFirebaseDatabase()
  const roomId = crypto.randomUUID()
  const now = Date.now()
  const initialRoom: Record<string, unknown> = {
    hostUid,
    createdAt: now,
    participants: { [hostUid]: { name: displayName, joinedAt: now } },
  }
  if (playback) initialRoom.playback = playback
  await set(ref(db, `rooms/${roomId}`), initialRoom)
  const memberRef = ref(db, `rooms/${roomId}/participants/${hostUid}`)
  await onDisconnect(memberRef).remove()
  return roomId
}

export async function joinWatchRoom(roomIdInput: string, uid: string, displayName: string): Promise<WatchRoomState> {
  const roomId = normalizeRoomId(roomIdInput)
  if (!roomId) throw new Error('Digite um código de sala válido.')
  const db = getFirebaseDatabase()
  const roomRef = ref(db, `rooms/${roomId}`)
  const snapshot = await get(roomRef)
  if (!snapshot.exists()) throw new Error('Sala não encontrada. Confira o código e tente novamente.')
  const values = snapshot.val() as Record<string, unknown>
  const legacyPlayback = Number(values.animeId) > 0 && Number(values.episode) > 0
    ? {
      animeId: Number(values.animeId),
      episode: Number(values.episode),
      playing: values.playing === true,
      currentTime: Number(values.currentTime) || 0,
      updatedAt: Number(values.updatedAt) || Date.now(),
      updatedBy: '',
    }
    : null
  const room: WatchRoomState = {
    roomId,
    hostUid: String(values.hostUid || ''),
    createdAt: Number(values.createdAt) || Date.now(),
    participants: (values.participants || {}) as WatchRoomState['participants'],
    playback: (values.playback as WatchRoomPlayback | null) || legacyPlayback,
  }
  const memberRef = ref(db, `rooms/${roomId}/participants/${uid}`)
  await onDisconnect(memberRef).remove()
  const participant = { name: displayName, joinedAt: Date.now() }
  await set(memberRef, participant)
  return { ...room, participants: { ...room.participants, [uid]: participant } }
}

export function subscribeToWatchRoom(roomIdInput: string, listener: (room: WatchRoomState | null) => void): Unsubscribe {
  const roomId = normalizeRoomId(roomIdInput)
  return onValue(ref(getFirebaseDatabase(), `rooms/${roomId}`), snapshot => {
    if (!snapshot.exists()) {
      listener(null)
      return
    }
    const values = snapshot.val() as Record<string, unknown>
    const legacyPlayback = Number(values.animeId) > 0 && Number(values.episode) > 0
      ? {
        animeId: Number(values.animeId),
        episode: Number(values.episode),
        playing: values.playing === true,
        currentTime: Number(values.currentTime) || 0,
        updatedAt: Number(values.updatedAt) || Date.now(),
        updatedBy: '',
      }
      : null
    listener({
      roomId,
      hostUid: String(values.hostUid || ''),
      createdAt: Number(values.createdAt) || Date.now(),
      participants: (values.participants || {}) as WatchRoomState['participants'],
      playback: (values.playback as WatchRoomPlayback | null) || legacyPlayback,
    })
  })
}

export async function writeWatchRoomPlayback(roomIdInput: string, playback: WatchRoomPlayback) {
  const roomId = normalizeRoomId(roomIdInput)
  await set(ref(getFirebaseDatabase(), `rooms/${roomId}/playback`), playback)
}

export async function writeWatchRoomControl(roomIdInput: string, control: Pick<WatchRoomPlayback, 'playing' | 'currentTime' | 'updatedAt' | 'updatedBy'>) {
  const roomId = normalizeRoomId(roomIdInput)
  await update(ref(getFirebaseDatabase(), `rooms/${roomId}/playback`), control)
}

export async function leaveWatchRoom(roomIdInput: string, uid: string) {
  const roomId = normalizeRoomId(roomIdInput)
  await remove(ref(getFirebaseDatabase(), `rooms/${roomId}/participants/${uid}`))
}

export async function endWatchRoom(roomIdInput: string) {
  const roomId = normalizeRoomId(roomIdInput)
  await remove(ref(getFirebaseDatabase(), `rooms/${roomId}`))
}
