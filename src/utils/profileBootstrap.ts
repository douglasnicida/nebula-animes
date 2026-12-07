export type BootstrapProfile = {
  id: string
  name: string
  avatar: string
  is_default: boolean
  created_at: string
  updated_at: string
}

type BackendError = { message: string }
type BackendResult<T> = { data: T | null; error: BackendError | null }

export type ProfileBootstrapApi = {
  loadProfiles: () => Promise<BackendResult<BootstrapProfile[]>>
  createDefaultProfile: () => Promise<BackendResult<BootstrapProfile>>
}

function chooseProfile(profiles: BootstrapProfile[], savedProfileId: string) {
  return profiles.find(profile => profile.id === savedProfileId)
    || profiles.find(profile => profile.is_default)
    || (profiles.length === 1 ? profiles[0] : null)
}

export async function loadOrCreateInitialProfile(api: ProfileBootstrapApi, savedProfileId: string) {
  const loaded = await api.loadProfiles()
  if (loaded.error) throw new Error(loaded.error.message)

  let profiles = loaded.data || []
  if (profiles.length === 0) {
    const created = await api.createDefaultProfile()
    if (!created.error && created.data) {
      profiles = [created.data]
    } else {
      const afterCreate = await api.loadProfiles()
      if (afterCreate.error) throw new Error(afterCreate.error.message)
      profiles = afterCreate.data || []
      if (profiles.length === 0) {
        throw new Error(created.error?.message || 'Supabase did not return the default profile.')
      }
    }
  }

  return { profiles, profile: chooseProfile(profiles, savedProfileId) }
}

export async function syncInitialProgress<T>(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  migratedKey: string,
  rows: T[],
  upsert: (rows: T[]) => Promise<{ error: BackendError | null }>,
) {
  try {
    if (storage.getItem(migratedKey) === 'true') return
  } catch {
    // Storage can be unavailable; the idempotent upsert still protects the data.
  }

  if (rows.length > 0) {
    const { error } = await upsert(rows)
    if (error) throw new Error(error.message)
  }

  try {
    storage.setItem(migratedKey, 'true')
  } catch {
    // A later reload can safely retry the same upsert.
  }
}
