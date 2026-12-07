import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no .env.local.')
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey)

type ConnectionResult = { error: { message: string } | null }

export async function checkSupabaseConnection(
  query: () => PromiseLike<ConnectionResult> = () => supabase.from('profiles').select('id').limit(1),
) {
  const { error } = await query()
  if (error) throw new Error(`Supabase connection failed: ${error.message}`)
}
