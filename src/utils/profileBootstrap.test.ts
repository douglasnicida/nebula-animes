import { describe, expect, it, vi } from 'vitest'
import { loadOrCreateInitialProfile, syncInitialProgress, type BootstrapProfile } from './profileBootstrap'
import { checkSupabaseConnection } from './supabase'

const profile: BootstrapProfile = {
  id: 'profile-1',
  name: 'Meu perfil',
  avatar: '🌙',
  is_default: true,
  created_at: '2026-11-14T00:00:00.000Z',
  updated_at: '2026-11-14T00:00:00.000Z',
}

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    clear: () => values.clear(),
    key: index => [...values.keys()][index] ?? null,
    get length() { return values.size },
  }
}

describe('loadOrCreateInitialProfile', () => {
  it('creates a default profile when the database is empty', async () => {
    const api = {
      loadProfiles: vi.fn().mockResolvedValue({ data: [], error: null }),
      createDefaultProfile: vi.fn().mockResolvedValue({ data: profile, error: null }),
    }

    await expect(loadOrCreateInitialProfile(api, '')).resolves.toEqual({
      profiles: [profile],
      profile,
    })
    expect(api.createDefaultProfile).toHaveBeenCalledOnce()
  })

  it('uses the existing default profile without creating another', async () => {
    const api = {
      loadProfiles: vi.fn().mockResolvedValue({ data: [profile], error: null }),
      createDefaultProfile: vi.fn(),
    }

    await expect(loadOrCreateInitialProfile(api, '')).resolves.toEqual({
      profiles: [profile],
      profile,
    })
    expect(api.createDefaultProfile).not.toHaveBeenCalled()
  })

  it('recovers when another browser creates the default profile first', async () => {
    const api = {
      loadProfiles: vi.fn()
        .mockResolvedValueOnce({ data: [], error: null })
        .mockResolvedValueOnce({ data: [profile], error: null }),
      createDefaultProfile: vi.fn().mockResolvedValue({ data: null, error: { message: 'unique constraint' } }),
    }

    await expect(loadOrCreateInitialProfile(api, '')).resolves.toEqual({
      profiles: [profile],
      profile,
    })
  })

  it('surfaces database errors when no profile can be loaded or created', async () => {
    const api = {
      loadProfiles: vi.fn().mockResolvedValue({ data: null, error: { message: 'relation missing' } }),
      createDefaultProfile: vi.fn(),
    }

    await expect(loadOrCreateInitialProfile(api, '')).rejects.toThrow('relation missing')
  })
})

describe('syncInitialProgress', () => {
  it('syncs local progress before setting the migration marker', async () => {
    const storage = memoryStorage()
    const upsert = vi.fn().mockResolvedValue({ error: null })

    await syncInitialProgress(storage, 'migrated', [{ anime_id: 1, episode: 2 }], upsert)

    expect(upsert).toHaveBeenCalledWith([{ anime_id: 1, episode: 2 }])
    expect(storage.getItem('migrated')).toBe('true')
  })

  it('keeps the migration marker unset if the remote write fails, allowing retry', async () => {
    const storage = memoryStorage()
    const upsert = vi.fn()
      .mockResolvedValueOnce({ error: { message: 'offline' } })
      .mockResolvedValueOnce({ error: null })

    await expect(syncInitialProgress(storage, 'migrated', [{ anime_id: 1, episode: 2 }], upsert)).rejects.toThrow('offline')
    expect(storage.getItem('migrated')).toBeNull()

    await syncInitialProgress(storage, 'migrated', [{ anime_id: 1, episode: 2 }], upsert)
    expect(storage.getItem('migrated')).toBe('true')
    expect(upsert).toHaveBeenCalledTimes(2)
  })

  it('does not re-import once the migration marker is set', async () => {
    const storage = memoryStorage()
    storage.setItem('migrated', 'true')
    const upsert = vi.fn()

    await syncInitialProgress(storage, 'migrated', [{ anime_id: 1, episode: 2 }], upsert)

    expect(upsert).not.toHaveBeenCalled()
  })
})

describe('checkSupabaseConnection', () => {
  it('resolves when Supabase responds successfully', async () => {
    const query = vi.fn().mockResolvedValue({ error: null })
    await expect(checkSupabaseConnection(query)).resolves.toBeUndefined()
    expect(query).toHaveBeenCalledOnce()
  })

  it('reports database connection errors', async () => {
    await expect(checkSupabaseConnection(async () => ({ error: { message: 'unauthorized' } })))
      .rejects.toThrow('Supabase connection failed: unauthorized')
  })
})
