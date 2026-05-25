import 'dotenv/config'
import { afterAll, beforeAll } from 'vitest'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import ws from 'ws'

// Only create admin client when env vars are present (integration tests only)
export let admin: SupabaseClient

if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
  admin = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      realtime: { transport: ws as unknown as typeof WebSocket },
    },
  )
}

beforeAll(async () => {
  if (admin) await admin.from('books').delete().ilike('title', 'TEST::%')
})

afterAll(async () => {
  if (admin) await admin.from('books').delete().ilike('title', 'TEST::%')
})
