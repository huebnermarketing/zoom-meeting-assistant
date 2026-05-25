import { test, expect, type BrowserContext } from '@playwright/test'
import { createTestUser, deleteTestUser, createBook, SUPABASE_CONFIGURED, type TestUser } from './helpers'

let userA: TestUser
let userB: TestUser
let bookA: { id: string; title: string }

async function loginAs(page: import('@playwright/test').Page, user: TestUser) {
  await page.goto('/login')
  await page.fill('[type="email"]', user.email)
  await page.fill('[type="password"]', user.password)
  await page.click('[type="submit"]')
  await page.waitForURL('/')
}

test.beforeAll(async () => {
  if (!SUPABASE_CONFIGURED) {
    test.skip()
    return
  }
  userA = await createTestUser('notif-a')
  userB = await createTestUser('notif-b')
  // User A has a book that User B will request
  bookA = await createBook(userA.token, { title: 'Notification Test Book', author: 'NTest Author' })
})

test.afterAll(async () => {
  if (userA) await deleteTestUser(userA.id).catch(() => {})
  if (userB) await deleteTestUser(userB.id).catch(() => {})
})

test('notification badge increments in real-time when User B requests User A\'s book', async ({ browser }) => {
  test.skip(!SUPABASE_CONFIGURED, 'Supabase credentials not configured')
  // Open two browser contexts so we can have both users active
  const ctxA: BrowserContext = await browser.newContext()
  const ctxB: BrowserContext = await browser.newContext()
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()

  try {
    // ---------- User A: log in and note current unread count ----------
    await loginAs(pageA, userA)
    await pageA.goto('/')

    // Wait for bell to render
    await expect(pageA.locator('[data-testid="notification-bell"]')).toBeVisible()

    // Get initial unread count (may be 0 if no previous unread)
    const initialBadge = pageA.locator('[data-testid="notification-badge"]')
    const initialCount = await initialBadge.isVisible()
      ? parseInt(await initialBadge.textContent() ?? '0', 10)
      : 0

    // ---------- User B: logs in, creates a book, then requests User A's book ----------
    await loginAs(pageB, userB)
    const bookB = await createBook(userB.token, { title: 'BNotif Test Book', author: 'BNotif Author' })

    // User B requests User A's book via API (direct API call from test)
    const API_BASE = process.env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1'
    const swapRes = await pageB.request.post(`${API_BASE}/swaps`, {
      data: { offered_book_id: bookB.id, wanted_book_id: bookA.id },
      headers: { Authorization: `Bearer ${userB.token}` },
    })
    expect(swapRes.ok()).toBeTruthy()

    // ---------- User A: assert badge incremented without refresh ----------
    // The new_notification Socket.IO event should update the badge in real time
    await pageA.waitForFunction(
      (expected: number) => {
        const badge = document.querySelector('[data-testid="notification-badge"]')
        if (!badge) return expected === 0 ? false : false
        const count = parseInt(badge.textContent ?? '0', 10)
        return count > expected
      },
      initialCount,
      { timeout: 10_000 }
    )

    const newBadge = pageA.locator('[data-testid="notification-badge"]')
    await expect(newBadge).toBeVisible()
    const newCount = parseInt(await newBadge.textContent() ?? '0', 10)
    expect(newCount).toBeGreaterThan(initialCount)
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})
