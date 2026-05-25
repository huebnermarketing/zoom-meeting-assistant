import { test, expect } from '@playwright/test'
import {
  createTestUser, deleteTestUser, addWishlistEntry,
  SUPABASE_CONFIGURED,
  type TestUser
} from './helpers'

let userA: TestUser
let userB: TestUser

const BOOK_TITLE = `Wishlist Test Book ${Date.now()}`
const BOOK_AUTHOR = `Wishlist Author ${Date.now()}`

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
  userA = await createTestUser('wishlist-a')
  userB = await createTestUser('wishlist-b')
})

test.afterAll(async () => {
  if (userA) await deleteTestUser(userA.id).catch(() => {})
  if (userB) await deleteTestUser(userB.id).catch(() => {})
})

test('wishlist match: User B listing matching book triggers notification for User A', async ({ page }) => {
  test.skip(!SUPABASE_CONFIGURED, 'Supabase credentials not configured')
  // ---------- Step 1: User A adds wishlist entry ----------
  await loginAs(page, userA)
  await page.goto('/wishlist')
  await page.fill('[data-testid="wishlist-title"]', BOOK_TITLE)
  await page.fill('[data-testid="wishlist-author"]', BOOK_AUTHOR)
  await page.click('[data-testid="wishlist-add"]')
  await expect(page.locator('[data-testid="wishlist-item"]', { hasText: BOOK_TITLE })).toBeVisible()

  // ---------- Step 2: User B lists a matching book ----------
  await loginAs(page, userB)
  await page.goto('/add-book')
  await page.fill('[data-testid="book-title"]', BOOK_TITLE)
  await page.fill('[data-testid="book-author"]', BOOK_AUTHOR)
  await page.selectOption('[data-testid="book-condition"]', 'good')

  // Submit form — triggers DB wishlist_match notification for User A
  const [bookResponse] = await Promise.all([
    page.waitForResponse(res => res.url().includes('/books') && res.request().method() === 'POST'),
    page.click('[data-testid="book-submit"]'),
  ])
  expect(bookResponse.ok()).toBeTruthy()

  // ---------- Step 3: User A sees wishlist_match notification ----------
  await loginAs(page, userA)

  // Open notification panel
  await page.click('[data-testid="notification-bell"]')
  await expect(page.locator('[data-testid="notification-panel"]')).toBeVisible()

  // Should see at least one wishlist_match notification
  await expect(page.locator('[data-testid="notification-item-wishlist_match"]').first()).toBeVisible({ timeout: 10_000 })
})
