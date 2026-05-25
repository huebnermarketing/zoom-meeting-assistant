/**
 * E2E test helpers — create/destroy throwaway users and seed data.
 * Requires environment variables:
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
 *   VITE_API_BASE_URL (default: http://localhost:8080/api/v1)
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? ''
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const API_BASE = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1'

/** True only when the required Supabase env vars are set. Specs use this to skip gracefully in CI without credentials. */
export const SUPABASE_CONFIGURED =
  Boolean(process.env.VITE_SUPABASE_URL) && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)

export interface TestUser {
  id: string
  email: string
  password: string
  /** Supabase access token — short-lived, sign in again in browser */
  token: string
}

async function supabaseAdminFetch(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      apikey: SERVICE_ROLE_KEY,
      ...(opts.headers ?? {}),
    },
  })
  return res
}

/** Create a Supabase auth user without email confirmation. */
export async function createTestUser(tag: string): Promise<TestUser> {
  const email = `bx-e2e-${tag}-${Date.now()}@test.invalid`
  const password = 'E2EPassword1!'

  // Create via admin API (bypasses email confirmation)
  const createRes = await supabaseAdminFetch('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true }),
  })
  if (!createRes.ok) {
    const body = await createRes.text()
    throw new Error(`Failed to create test user: ${body}`)
  }
  const { id } = await createRes.json()

  // Sign in to get access token
  const signInRes = await supabaseAdminFetch('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY ?? SERVICE_ROLE_KEY },
  })
  if (!signInRes.ok) throw new Error('Failed to sign in test user')
  const { access_token } = await signInRes.json()

  // Create profile via app API
  const profileRes = await fetch(`${API_BASE}/profile/init`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${access_token}`,
    },
    body: JSON.stringify({
      display_name: `E2E User ${tag}`,
      city: 'TestCity',
      lat: 51.5074,
      lng: -0.1278,
    }),
  })
  if (!profileRes.ok) {
    const body = await profileRes.text()
    throw new Error(`Failed to create profile: ${body}`)
  }

  return { id, email, password, token: access_token }
}

/** Delete a test user (cascade removes profile, books, swaps, etc). */
export async function deleteTestUser(userId: string) {
  await supabaseAdminFetch(`/auth/v1/admin/users/${userId}`, { method: 'DELETE' })
}

/** Create a book for a user, returns { id }. */
export async function createBook(token: string, data: {
  title: string; author: string; condition?: string; description?: string
}) {
  const res = await fetch(`${API_BASE}/books`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      title: data.title,
      author: data.author,
      condition: data.condition ?? 'good',
      description: data.description ?? null,
      genre: null,
      photo_url: null,
    }),
  })
  if (!res.ok) throw new Error(`Failed to create book: ${await res.text()}`)
  const body = await res.json()
  return body.data as { id: string; title: string }
}

/** Create a swap request (User A requests User B's book, offering their own book). */
export async function createSwapRequest(requesterToken: string, offeredBookId: string, wantedBookId: string) {
  const res = await fetch(`${API_BASE}/swaps`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${requesterToken}` },
    body: JSON.stringify({ offered_book_id: offeredBookId, wanted_book_id: wantedBookId }),
  })
  if (!res.ok) throw new Error(`Failed to create swap: ${await res.text()}`)
  const body = await res.json()
  return body.data as { id: string; status: string }
}

/** Sign in via Supabase and return fresh access_token. */
export async function signIn(email: string, password: string): Promise<string> {
  const signInRes = await supabaseAdminFetch('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY ?? SERVICE_ROLE_KEY },
  })
  if (!signInRes.ok) throw new Error('Failed to sign in')
  const { access_token } = await signInRes.json()
  return access_token
}

/** Add a wishlist entry. */
export async function addWishlistEntry(token: string, title: string, author: string) {
  const res = await fetch(`${API_BASE}/wishlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ title, author }),
  })
  if (!res.ok) throw new Error(`Failed to add wishlist entry: ${await res.text()}`)
  const body = await res.json()
  return body.data
}
