import { test, expect } from '@playwright/test'
import {
  createTestUser, deleteTestUser, createBook, createSwapRequest,
  SUPABASE_CONFIGURED,
  type TestUser
} from './helpers'

let userA: TestUser
let userB: TestUser
let bookA: { id: string; title: string }
let bookB: { id: string; title: string }
let swapId: string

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
  userA = await createTestUser('swap-a')
  userB = await createTestUser('swap-b')
  // Each user has an available book to offer
  bookA = await createBook(userA.token, { title: 'Book A by A', author: 'Author A' })
  bookB = await createBook(userB.token, { title: 'Book B by B', author: 'Author B' })
})

test.afterAll(async () => {
  if (userA) await deleteTestUser(userA.id).catch(() => {})
  if (userB) await deleteTestUser(userB.id).catch(() => {})
})

test('full swap lifecycle: request → accept → chat → confirm → review', async ({ page }) => {
  test.skip(!SUPABASE_CONFIGURED, 'Supabase credentials not configured')
  // ---------- Step 1: User A requests User B's book ----------
  await loginAs(page, userA)
  await page.goto(`/books/${bookB.id}`)
  await expect(page.locator('[data-testid="swap-request-section"]')).toBeVisible()

  // Select offered book and submit
  await page.selectOption('[data-testid="offered-book-select"]', bookA.id)
  await page.click('[data-testid="submit-swap-request"]')
  await expect(page.locator('[data-testid="swap-request-success"]')).toBeVisible()

  // Verify swap shows as pending in swap list
  await page.goto('/swaps')
  const swapLink = page.locator('a', { hasText: /Book A by A.*Book B by B|Book B by B.*Book A by A/ }).first()
  await expect(swapLink).toBeVisible()

  // Capture swap ID from the link href
  const href = await swapLink.getAttribute('href')
  expect(href).toMatch(/\/swaps\/[\w-]+/)
  swapId = href!.split('/swaps/')[1]!

  // Status should be pending
  await expect(page.locator(`[data-testid="swap-status-${swapId}"]`)).toHaveText('pending')

  // ---------- Step 2: User B accepts ----------
  // Sign out User A, sign in User B
  await page.goto('/login')
  await page.fill('[type="email"]', userB.email)
  await page.fill('[type="password"]', userB.password)
  await page.click('[type="submit"]')
  await page.waitForURL('/')

  await page.goto(`/swaps/${swapId}`)
  await expect(page.locator('[data-testid="swap-status"]')).toHaveText('pending')
  await page.click('[data-testid="accept-swap"]')
  await expect(page.locator('[data-testid="swap-status"]')).toHaveText('accepted', { timeout: 8000 })

  // ---------- Step 3: Both users chat (at least 2 messages each) ----------
  // User B sends 2 messages
  for (const msg of ['Hello from B - message 1', 'Hello from B - message 2']) {
    await page.fill('[data-testid="chat-input"]', msg)
    await page.click('[data-testid="send-message"]')
    await expect(page.locator('[data-testid="chat-message"]', { hasText: msg })).toBeVisible({ timeout: 5000 })
  }

  // Switch to User A and send 2 messages
  await page.goto('/login')
  await page.fill('[type="email"]', userA.email)
  await page.fill('[type="password"]', userA.password)
  await page.click('[type="submit"]')
  await page.waitForURL('/')
  await page.goto(`/swaps/${swapId}`)

  for (const msg of ['Hello from A - message 1', 'Hello from A - message 2']) {
    await page.fill('[data-testid="chat-input"]', msg)
    await page.click('[data-testid="send-message"]')
    await expect(page.locator('[data-testid="chat-message"]', { hasText: msg })).toBeVisible({ timeout: 5000 })
  }

  // ---------- Step 4: Both confirm → completed ----------
  await page.click('[data-testid="confirm-swap"]')
  // User A confirmed — swap still accepted until B confirms
  await expect(page.locator('[data-testid="swap-status"]')).toHaveText(/accepted|completed/)

  // User B confirms
  await page.goto('/login')
  await page.fill('[type="email"]', userB.email)
  await page.fill('[type="password"]', userB.password)
  await page.click('[type="submit"]')
  await page.waitForURL('/')
  await page.goto(`/swaps/${swapId}`)
  await page.click('[data-testid="confirm-swap"]')
  await expect(page.locator('[data-testid="swap-status"]')).toHaveText('completed', { timeout: 8000 })

  // ---------- Step 5: Both submit reviews ----------
  // User B reviews User A
  await expect(page.locator('[data-testid="review-section"]')).toBeVisible()
  await page.selectOption('[data-testid="review-stars"]', '4')
  await page.fill('[data-testid="review-comment"]', 'Great swap, very reliable!')
  await page.click('[data-testid="submit-review"]')
  await expect(page.locator('[data-testid="review-submitted"]')).toBeVisible()

  // User A reviews User B
  await page.goto('/login')
  await page.fill('[type="email"]', userA.email)
  await page.fill('[type="password"]', userA.password)
  await page.click('[type="submit"]')
  await page.waitForURL('/')
  await page.goto(`/swaps/${swapId}`)
  await expect(page.locator('[data-testid="review-section"]')).toBeVisible()
  await page.selectOption('[data-testid="review-stars"]', '5')
  await page.fill('[data-testid="review-comment"]', 'Wonderful! Books arrived in great condition.')
  await page.click('[data-testid="submit-review"]')
  await expect(page.locator('[data-testid="review-submitted"]')).toBeVisible()

  // Verify reviews appear on User B's profile
  await page.goto(`/profile/${userB.id}`)
  await expect(page.locator('[data-testid="review-item"]')).toHaveCount(1)
  await expect(page.locator('[data-testid="reviews-list"]')).toContainText('Wonderful')
})
