import 'dotenv/config'
import { afterAll, beforeAll } from 'vitest'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import ws from 'ws'

// Ensure env vars are set for unit tests that import app modules (no real Supabase needed)
process.env.SUPABASE_URL ??= 'https://fake.supabase.co'
process.env.SUPABASE_ANON_KEY ??= 'test_anon_key'
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test_service_role_key'
process.env.SUPABASE_JWT_SECRET ??= 'test-jwt-secret-for-unit-tests-only-min32ch'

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
