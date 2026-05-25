# Book Exchange Platform — Plan 3: Reviews, Wishlist, Notifications & Polish

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Round out v1 with ratings/reviews after completed swaps, a wishlist with automatic match notifications, a notification center, public profile pages, an E2E test, and deployment scaffolding.

**Architecture:** Three new tables (`reviews`, `wishlist`, `notifications`) with RLS. A DB trigger fires wishlist-match notifications when a new book is inserted. Notifications are delivered live via Socket.IO and listed on a notifications page.

**Tech Stack:** Same as Plans 1 & 2, plus Playwright for E2E.

**Spec:** `docs/superpowers/specs/2026-05-25-book-exchange-platform-design.md` (§3, §4.6–4.7, §7)
**Depends on:** Plans 1 & 2 complete.

---

## File Map (Plan 3)

```
supabase/migrations/
├── 0007_reviews_wishlist_notifications.sql
├── 0008_reviews_wishlist_rls.sql
└── 0009_wishlist_match_trigger.sql

apps/api/src/
├── schemas/{review,wishlist}.ts
├── routes/{reviews,wishlist,notifications}.ts
└── socket/notifications.ts

apps/web/src/
├── store/notifications.store.ts
├── components/Reviews/{StarRating,ReviewForm,ReviewList}.tsx
├── routes/{Wishlist,Notifications,Profile}.tsx
└── components/Common/NotificationBell.tsx

apps/web/e2e/
└── browse-and-list.spec.ts

apps/web/playwright.config.ts
```

---

## Task 1: DB — reviews + wishlist + notifications

**Files:**
- Create: `supabase/migrations/0007_reviews_wishlist_notifications.sql`

- [ ] **Step 1: Migration**

```sql
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  swap_id uuid not null references public.swap_requests(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id),
  reviewee_id uuid not null references public.profiles(id),
  stars int not null check (stars between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique (swap_id, reviewer_id),
  check (reviewer_id <> reviewee_id)
);

create table public.wishlist (
  user_id uuid references public.profiles(id) on delete cascade,
  book_key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, book_key)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  payload jsonb not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

-- Aggregate rating helper
create or replace function public.recompute_rating(p_user_id uuid)
returns void language sql as $$
  update public.profiles
    set rating_avg = coalesce((select round(avg(stars)::numeric, 1) from public.reviews where reviewee_id = p_user_id), 0),
        rating_count = (select count(*) from public.reviews where reviewee_id = p_user_id)
    where id = p_user_id;
$$;

create or replace function public.reviews_after_insert()
returns trigger language plpgsql as $$
begin
  perform public.recompute_rating(new.reviewee_id);
  return new;
end $$;

create trigger reviews_recompute_rating
after insert on public.reviews
for each row execute function public.reviews_after_insert();
```

- [ ] **Step 2: Apply**

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/0007_reviews_wishlist_notifications.sql
git commit -m "feat(db): reviews + wishlist + notifications + rating recompute"
```

---

## Task 2: DB — RLS for new tables

**Files:**
- Create: `supabase/migrations/0008_reviews_wishlist_rls.sql`

- [ ] **Step 1: Policies**

```sql
alter table public.reviews enable row level security;
alter table public.wishlist enable row level security;
alter table public.notifications enable row level security;

create policy reviews_read_all on public.reviews
  for select using (true);

create policy reviews_insert_participant on public.reviews
  for insert with check (
    reviewer_id = auth.uid()
    and exists (
      select 1 from public.swap_requests s
      where s.id = swap_id
        and s.status = 'completed'
        and (s.requester_id = auth.uid() or s.owner_id = auth.uid())
        and reviewee_id in (s.requester_id, s.owner_id)
        and reviewee_id <> auth.uid()
    )
  );

create policy wishlist_self_rw on public.wishlist
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy notifications_self_read on public.notifications
  for select using (user_id = auth.uid());

create policy notifications_self_update on public.notifications
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
```

- [ ] **Step 2: Apply, commit**

```bash
git add supabase/migrations/0008_reviews_wishlist_rls.sql
git commit -m "feat(db): RLS for reviews + wishlist + notifications"
```

---

## Task 3: DB — wishlist match trigger

**Files:**
- Create: `supabase/migrations/0009_wishlist_match_trigger.sql`

- [ ] **Step 1: Function + trigger**

```sql
create or replace function public.book_key(title text, author text)
returns text language sql immutable as $$
  select lower(trim(title)) || '|' || lower(trim(author));
$$;

create or replace function public.books_after_insert_wishlist_match()
returns trigger language plpgsql as $$
declare
  key text := public.book_key(new.title, new.author);
begin
  insert into public.notifications (user_id, type, payload)
  select w.user_id,
         'wishlist_match',
         jsonb_build_object('book_id', new.id, 'title', new.title, 'author', new.author)
  from public.wishlist w
  join public.profiles p on p.id = w.user_id
  where w.book_key = key
    and w.user_id <> new.owner_id
    and st_dwithin(p.approx_point, new.location_point, 10000);  -- 10km
  return new;
end $$;

create trigger books_wishlist_match
after insert on public.books
for each row execute function public.books_after_insert_wishlist_match();
```

- [ ] **Step 2: Apply, commit**

```bash
git add supabase/migrations/0009_wishlist_match_trigger.sql
git commit -m "feat(db): wishlist match notification trigger"
```

---

## Task 4: API — Review schema + route

**Files:**
- Create: `apps/api/src/schemas/review.ts`
- Create: `apps/api/src/routes/reviews.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Schema**

`apps/api/src/schemas/review.ts`:
```ts
import { z } from 'zod'

export const ReviewCreate = z.object({
  swap_id: z.string().uuid(),
  stars: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
})
```

- [ ] **Step 2: Routes**

`apps/api/src/routes/reviews.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { ReviewCreate } from '../schemas/review.js'
import { supabaseAdmin } from '../supabase.js'

export const reviewsRouter = Router()

reviewsRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = ReviewCreate.parse(req.body)
  const { data: swap, error: sErr } = await supabaseAdmin.from('swap_requests')
    .select('id, requester_id, owner_id, status').eq('id', body.swap_id).maybeSingle()
  if (sErr) throw ApiError.validation(sErr.message)
  if (!swap) throw ApiError.notFound('Swap not found')
  if (swap.status !== 'completed') throw ApiError.conflict('Swap not yet completed')
  if (swap.requester_id !== req.user!.id && swap.owner_id !== req.user!.id)
    throw ApiError.forbidden('Not a participant')

  const reviewee = swap.requester_id === req.user!.id ? swap.owner_id : swap.requester_id

  const { data, error } = await supabaseAdmin.from('reviews').insert({
    swap_id: swap.id, reviewer_id: req.user!.id, reviewee_id: reviewee,
    stars: body.stars, comment: body.comment,
  }).select().single()
  if (error) {
    if (error.code === '23505') throw ApiError.conflict('Already reviewed this swap')
    throw ApiError.validation(error.message)
  }
  return ok(res, data, 201)
}))

reviewsRouter.get('/user/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin.from('reviews')
    .select('*, reviewer:profiles!reviewer_id(id, display_name, avatar_url)')
    .eq('reviewee_id', req.params.id).order('created_at', { ascending: false }).limit(50)
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))
```

- [ ] **Step 3: Mount**

`apps/api/src/app.ts`:
```ts
import { reviewsRouter } from './routes/reviews.js'
app.use('/api/v1/reviews', reviewsRouter)
```

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/schemas/review.ts apps/api/src/routes/reviews.ts apps/api/src/app.ts
git commit -m "feat(api): reviews route + uniqueness handling"
```

---

## Task 5: API — Wishlist routes

**Files:**
- Create: `apps/api/src/schemas/wishlist.ts`
- Create: `apps/api/src/routes/wishlist.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Schema**

`apps/api/src/schemas/wishlist.ts`:
```ts
import { z } from 'zod'
export const WishlistCreate = z.object({
  title: z.string().min(1).max(200),
  author: z.string().min(1).max(120),
})
export function bookKey(title: string, author: string) {
  return `${title.trim().toLowerCase()}|${author.trim().toLowerCase()}`
}
```

- [ ] **Step 2: Routes**

`apps/api/src/routes/wishlist.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { WishlistCreate, bookKey } from '../schemas/wishlist.js'
import { supabaseAdmin } from '../supabase.js'

export const wishlistRouter = Router()

wishlistRouter.get('/', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin.from('wishlist')
    .select('*').eq('user_id', req.user!.id).order('created_at', { ascending: false })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

wishlistRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = WishlistCreate.parse(req.body)
  const key = bookKey(body.title, body.author)
  const { data, error } = await supabaseAdmin.from('wishlist')
    .upsert({ user_id: req.user!.id, book_key: key }, { onConflict: 'user_id,book_key' })
    .select().single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data, 201)
}))

wishlistRouter.delete('/:book_key', requireUser, asyncH(async (req, res) => {
  const { error } = await supabaseAdmin.from('wishlist')
    .delete().eq('user_id', req.user!.id).eq('book_key', req.params.book_key)
  if (error) throw ApiError.validation(error.message)
  return ok(res, { deleted: true })
}))
```

- [ ] **Step 3: Mount + commit**

`apps/api/src/app.ts`:
```ts
import { wishlistRouter } from './routes/wishlist.js'
app.use('/api/v1/wishlist', wishlistRouter)
```

```bash
git add apps/api/src/schemas/wishlist.ts apps/api/src/routes/wishlist.ts apps/api/src/app.ts
git commit -m "feat(api): wishlist routes"
```

---

## Task 6: API — Notifications routes + Socket push

**Files:**
- Create: `apps/api/src/routes/notifications.ts`
- Create: `apps/api/src/socket/notifications.ts`
- Modify: `apps/api/src/socket/index.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: REST**

`apps/api/src/routes/notifications.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { supabaseAdmin } from '../supabase.js'

export const notificationsRouter = Router()

notificationsRouter.get('/', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin.from('notifications')
    .select('*').eq('user_id', req.user!.id)
    .order('created_at', { ascending: false }).limit(100)
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

notificationsRouter.post('/:id/read', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin.from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', req.params.id).eq('user_id', req.user!.id).select().maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Notification not found')
  return ok(res, data)
}))
```

- [ ] **Step 2: Live push via Supabase Realtime → Socket.IO bridge**

Simplest: when a notification is created (via the wishlist trigger or future
in-app creations), the frontend will fetch on demand and also poll Socket.IO
which we update by having the API broadcast on a per-user room. We add a
helper.

`apps/api/src/socket/notifications.ts`:
```ts
import type { Server } from 'socket.io'

let ioRef: Server | null = null
export function setIo(io: Server) { ioRef = io }
export function pushNotification(userId: string, payload: any) {
  ioRef?.to(`user:${userId}`).emit('notification', payload)
}
```

Modify `apps/api/src/socket/index.ts` — on connection, join a per-user room
and call `setIo`:
```ts
// at top:
import { setIo } from './notifications.js'

// inside attachSocket, after `const io = new Server(...)`:
setIo(io)

// inside `io.on('connection', socket => { ... })` add:
socket.join(`user:${userId}`)
```

For wishlist trigger-generated notifications, the DB writes them — the API
doesn't see them in real time. For v1, frontend will poll the
`/notifications` endpoint every 30s when on the Notifications page; live push
only fires for notifications created by the API itself (future use).

- [ ] **Step 3: Mount router + commit**

`apps/api/src/app.ts`:
```ts
import { notificationsRouter } from './routes/notifications.js'
app.use('/api/v1/notifications', notificationsRouter)
```

```bash
git add apps/api/src/routes/notifications.ts apps/api/src/socket/notifications.ts apps/api/src/socket/index.ts apps/api/src/app.ts
git commit -m "feat(api): notifications REST + socket per-user room"
```

---

## Task 7: Web — StarRating + ReviewList + ReviewForm

**Files:**
- Create: `apps/web/src/components/Reviews/StarRating.tsx`
- Create: `apps/web/src/components/Reviews/ReviewList.tsx`
- Create: `apps/web/src/components/Reviews/ReviewForm.tsx`
- Modify: `apps/web/src/types/index.ts`

- [ ] **Step 1: Types**

Add to `apps/web/src/types/index.ts`:
```ts
export interface Review {
  id: string
  swap_id: string
  reviewer_id: string
  reviewee_id: string
  stars: number
  comment: string | null
  created_at: string
  reviewer?: { id: string; display_name: string; avatar_url: string | null }
}
```

- [ ] **Step 2: StarRating**

`apps/web/src/components/Reviews/StarRating.tsx`:
```tsx
export function StarRating({
  value, onChange, readOnly,
}: { value: number; onChange?: (n: number) => void; readOnly?: boolean }) {
  return (
    <div className="flex gap-1">
      {[1,2,3,4,5].map(n => (
        <button key={n} type="button" disabled={readOnly}
                onClick={() => onChange?.(n)}
                className={`text-2xl leading-none ${n <= value ? 'text-yellow-500' : 'text-gray-300'}`}>
          ★
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 3: ReviewList**

`apps/web/src/components/Reviews/ReviewList.tsx`:
```tsx
import type { Review } from '../../types'
import { StarRating } from './StarRating'

export function ReviewList({ items }: { items: Review[] }) {
  if (items.length === 0) return <p className="text-gray-600 text-sm">No reviews yet.</p>
  return (
    <ul className="space-y-3">
      {items.map(r => (
        <li key={r.id} className="border rounded p-3">
          <div className="flex items-center gap-2">
            <StarRating value={r.stars} readOnly />
            <span className="text-sm text-gray-600">by {r.reviewer?.display_name ?? '—'}</span>
          </div>
          {r.comment && <p className="mt-1 text-sm whitespace-pre-wrap">{r.comment}</p>}
        </li>
      ))}
    </ul>
  )
}
```

- [ ] **Step 4: ReviewForm**

`apps/web/src/components/Reviews/ReviewForm.tsx`:
```tsx
import { useState } from 'react'
import { http, call } from '../../lib/api'
import { StarRating } from './StarRating'
import type { Review } from '../../types'

export function ReviewForm({ swapId, onSubmitted }: { swapId: string; onSubmitted: () => void }) {
  const [stars, setStars] = useState(5)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      await call<Review>(http.post('/reviews', { swap_id: swapId, stars, comment: comment || undefined }))
      onSubmitted()
    } catch (e: any) { setErr(e.message) }
    finally { setBusy(false) }
  }

  return (
    <form onSubmit={submit} className="border rounded p-3 space-y-2">
      <h3 className="font-medium">Leave a review</h3>
      <StarRating value={stars} onChange={setStars} />
      <textarea className="w-full border rounded px-2 py-1" placeholder="Optional comment"
                value={comment} onChange={e => setComment(e.target.value)} />
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <button disabled={busy} className="bg-black text-white px-3 py-2 rounded">
        {busy ? 'Submitting…' : 'Submit review'}
      </button>
    </form>
  )
}
```

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/Reviews apps/web/src/types/index.ts
git commit -m "feat(web): star rating + review list + review form components"
```

---

## Task 8: Web — Show ReviewForm on completed SwapDetail

**Files:**
- Modify: `apps/web/src/routes/SwapDetail.tsx`

- [ ] **Step 1: Insert review form when status=completed and user hasn't reviewed**

Add to `SwapDetail.tsx`:
```tsx
import { ReviewForm } from '../components/Reviews/ReviewForm'
import { useState } from 'react'

// inside component, after destructuring `current`:
const [reviewed, setReviewed] = useState(false)

// in JSX, after the action buttons section:
{current.status === 'completed' && !reviewed && (
  <ReviewForm swapId={current.id} onSubmitted={() => setReviewed(true)} />
)}
{current.status === 'completed' && reviewed && (
  <p className="text-sm text-green-700">Thanks for your review.</p>
)}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/routes/SwapDetail.tsx
git commit -m "feat(web): show review form on completed swap"
```

---

## Task 9: Web — Public Profile page with reviews

**Files:**
- Create: `apps/web/src/routes/Profile.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Page**

`apps/web/src/routes/Profile.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { http, call } from '../lib/api'
import { ReviewList } from '../components/Reviews/ReviewList'
import { StarRating } from '../components/Reviews/StarRating'
import type { Profile as P, Review } from '../types'

export default function Profile() {
  const { id } = useParams<{ id: string }>()
  const [profile, setProfile] = useState<P | null>(null)
  const [reviews, setReviews] = useState<Review[]>([])

  useEffect(() => {
    if (!id) return
    call<P>(http.get(`/profile/${id}`)).then(setProfile)
    call<Review[]>(http.get(`/reviews/user/${id}`)).then(setReviews)
  }, [id])

  if (!profile) return <div className="p-6">Loading…</div>
  return (
    <div className="max-w-2xl mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-semibold">{profile.display_name}</h1>
      <div className="flex items-center gap-2">
        <StarRating value={Math.round(profile.rating_avg)} readOnly />
        <span className="text-sm text-gray-600">
          {profile.rating_avg.toFixed(1)} ({profile.rating_count})
        </span>
      </div>
      <p className="text-sm text-gray-600">{profile.city}</p>
      <h2 className="font-medium mt-4">Reviews</h2>
      <ReviewList items={reviews} />
    </div>
  )
}
```

- [ ] **Step 2: Route + commit**

`apps/web/src/App.tsx`:
```tsx
import Profile from './routes/Profile'
<Route path="/profile/:id" element={<Guard><Profile /></Guard>} />
```

```bash
git add apps/web/src/routes/Profile.tsx apps/web/src/App.tsx
git commit -m "feat(web): public profile page with reviews"
```

---

## Task 10: Web — Wishlist page

**Files:**
- Create: `apps/web/src/routes/Wishlist.tsx`
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/components/Common/Navbar.tsx`

- [ ] **Step 1: Page**

`apps/web/src/routes/Wishlist.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { http, call } from '../lib/api'

interface WishlistItem { user_id: string; book_key: string; created_at: string }

export default function Wishlist() {
  const [items, setItems] = useState<WishlistItem[]>([])
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [err, setErr] = useState('')

  async function load() {
    setItems(await call<WishlistItem[]>(http.get('/wishlist')))
  }
  useEffect(() => { load() }, [])

  async function add(e: React.FormEvent) {
    e.preventDefault(); setErr('')
    try { await call(http.post('/wishlist', { title, author })); setTitle(''); setAuthor(''); load() }
    catch (e: any) { setErr(e.message) }
  }
  async function remove(key: string) {
    await call(http.delete(`/wishlist/${encodeURIComponent(key)}`)); load()
  }

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Wishlist</h1>
      <form onSubmit={add} className="flex gap-2 items-end">
        <input className="border rounded px-2 py-1 flex-1" placeholder="Title"
               value={title} onChange={e => setTitle(e.target.value)} required />
        <input className="border rounded px-2 py-1 flex-1" placeholder="Author"
               value={author} onChange={e => setAuthor(e.target.value)} required />
        <button className="bg-black text-white px-3 py-2 rounded">Add</button>
      </form>
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <ul className="space-y-2">
        {items.map(i => (
          <li key={i.book_key} className="border rounded p-3 flex justify-between items-center">
            <span>{i.book_key.replace('|', ' — ')}</span>
            <button onClick={() => remove(i.book_key)} className="text-sm underline">Remove</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

- [ ] **Step 2: Route + nav link + commit**

`apps/web/src/App.tsx`:
```tsx
import Wishlist from './routes/Wishlist'
<Route path="/wishlist" element={<Guard><Wishlist /></Guard>} />
```

`apps/web/src/components/Common/Navbar.tsx` — add `<Link to="/wishlist">Wishlist</Link>`.

```bash
git add apps/web/src/routes/Wishlist.tsx apps/web/src/App.tsx apps/web/src/components/Common/Navbar.tsx
git commit -m "feat(web): wishlist page"
```

---

## Task 11: Web — Notifications page + bell

**Files:**
- Create: `apps/web/src/store/notifications.store.ts`
- Create: `apps/web/src/routes/Notifications.tsx`
- Create: `apps/web/src/components/Common/NotificationBell.tsx`
- Modify: `apps/web/src/components/Common/Navbar.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Types + store**

Add to `apps/web/src/types/index.ts`:
```ts
export interface Notification {
  id: string
  user_id: string
  type: string
  payload: any
  read_at: string | null
  created_at: string
}
```

`apps/web/src/store/notifications.store.ts`:
```ts
import { create } from 'zustand'
import { http, call } from '../lib/api'
import type { Notification } from '../types'

interface NState {
  items: Notification[]
  unread: number
  fetch: () => Promise<void>
  markRead: (id: string) => Promise<void>
}

export const useNotifications = create<NState>((set, get) => ({
  items: [], unread: 0,
  fetch: async () => {
    const items = await call<Notification[]>(http.get('/notifications'))
    set({ items, unread: items.filter(i => !i.read_at).length })
  },
  markRead: async (id) => {
    await call(http.post(`/notifications/${id}/read`))
    await get().fetch()
  },
}))
```

- [ ] **Step 2: Bell + page**

`apps/web/src/components/Common/NotificationBell.tsx`:
```tsx
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useNotifications } from '../../store/notifications.store'

export function NotificationBell() {
  const { unread, fetch } = useNotifications()
  useEffect(() => {
    fetch()
    const t = setInterval(fetch, 30_000)
    return () => clearInterval(t)
  }, [fetch])
  return (
    <Link to="/notifications" className="relative">
      🔔
      {unread > 0 && (
        <span className="absolute -top-1 -right-2 bg-red-600 text-white text-[10px] rounded-full px-1">{unread}</span>
      )}
    </Link>
  )
}
```

`apps/web/src/routes/Notifications.tsx`:
```tsx
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useNotifications } from '../store/notifications.store'

export default function Notifications() {
  const { items, fetch, markRead } = useNotifications()
  useEffect(() => { fetch() }, [fetch])

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-3">
      <h1 className="text-2xl font-semibold">Notifications</h1>
      {items.length === 0 && <p className="text-gray-600">Nothing here.</p>}
      <ul className="space-y-2">
        {items.map(n => (
          <li key={n.id} className={`border rounded p-3 ${n.read_at ? 'opacity-60' : ''}`}>
            {n.type === 'wishlist_match' ? (
              <>
                <p className="font-medium">A book on your wishlist is nearby</p>
                <p className="text-sm">{n.payload.title} — {n.payload.author}</p>
                <Link to={`/books/${n.payload.book_id}`} className="underline text-sm">View</Link>
              </>
            ) : (
              <pre className="text-xs">{JSON.stringify(n.payload)}</pre>
            )}
            {!n.read_at && (
              <button onClick={() => markRead(n.id)} className="text-xs underline mt-1">Mark read</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
```

- [ ] **Step 3: Nav + route + commit**

Modify `apps/web/src/components/Common/Navbar.tsx` — add `<NotificationBell />` near sign-out.

`apps/web/src/App.tsx`:
```tsx
import Notifications from './routes/Notifications'
<Route path="/notifications" element={<Guard><Notifications /></Guard>} />
```

```bash
git add apps/web/src/store/notifications.store.ts apps/web/src/routes/Notifications.tsx \
        apps/web/src/components/Common/NotificationBell.tsx apps/web/src/components/Common/Navbar.tsx \
        apps/web/src/App.tsx apps/web/src/types/index.ts
git commit -m "feat(web): notifications page + bell + polling"
```

---

## Task 12: API — Rate limits

**Files:**
- Create: `apps/api/src/middleware/rateLimit.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/routes/swaps.ts`
- Modify: `apps/api/src/routes/messages.ts`

- [ ] **Step 1: Middleware**

`apps/api/src/middleware/rateLimit.ts`:
```ts
import rateLimit from 'express-rate-limit'

export const globalLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
})

export const swapCreateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10,
  keyGenerator: (req) => (req as any).user?.id ?? req.ip,
  message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many swap requests' } },
})

export const messageLimiter = rateLimit({
  windowMs: 60 * 1000, max: 30,
  keyGenerator: (req) => `${(req as any).user?.id ?? req.ip}:${req.params.id}`,
  message: { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many messages' } },
})
```

- [ ] **Step 2: Wire**

In `app.ts`, add `app.use(globalLimiter)` right after `helmet`.
In `routes/swaps.ts`, prepend `swapCreateLimiter` to the `POST /` handler.
In `routes/messages.ts`, prepend `messageLimiter` to the messages POST (if/when added; current REST only reads).

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/middleware/rateLimit.ts apps/api/src/app.ts apps/api/src/routes/swaps.ts apps/api/src/routes/messages.ts
git commit -m "feat(api): rate limits (global + swap create + messages)"
```

---

## Task 13: Web — Playwright E2E

**Files:**
- Create: `apps/web/playwright.config.ts`
- Create: `apps/web/e2e/browse-and-list.spec.ts`
- Modify: `apps/web/package.json`

- [ ] **Step 1: Install + config**

Add to `apps/web/package.json` devDeps:
```json
"@playwright/test": "^1.45.0"
```
Add script:
```json
"e2e": "playwright test"
```

`apps/web/playwright.config.ts`:
```ts
import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://localhost:5173', headless: true },
  webServer: { command: 'pnpm dev', port: 5173, reuseExistingServer: true },
})
```

Run `pnpm --filter @bx/web exec playwright install --with-deps`.

- [ ] **Step 2: Test (uses pre-seeded test user; see notes)**

`apps/web/e2e/browse-and-list.spec.ts`:
```ts
import { test, expect } from '@playwright/test'

const EMAIL = process.env.E2E_USER_EMAIL!
const PASSWORD = process.env.E2E_USER_PASSWORD!

test('user can log in, add a book, see it on home', async ({ page }) => {
  await page.goto('/login')
  await page.getByPlaceholder('Email').fill(EMAIL)
  await page.getByPlaceholder('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /log in/i }).click()

  // Onboarding might appear; if so, fill it
  if (await page.getByText(/Welcome — set up your profile/).isVisible()) {
    await page.getByPlaceholder('Display name').fill('E2E User')
    await page.getByPlaceholder('City').fill('Mumbai')
    // Geolocation prompt is granted via context permissions
    await page.context().grantPermissions(['geolocation'])
    await page.context().setGeolocation({ latitude: 19.0760, longitude: 72.8777 })
    await page.getByRole('button', { name: /share my location/i }).click()
    await page.getByRole('button', { name: /finish setup/i }).click()
  }

  await page.goto('/add-book')
  const title = `E2E::Book ${Date.now()}`
  await page.getByPlaceholder('Title').fill(title)
  await page.getByPlaceholder('Author').fill('E2E Author')
  await page.getByRole('button', { name: /list book/i }).click()

  await page.goto('/')
  await expect(page.getByText(title)).toBeVisible({ timeout: 10_000 })
})
```

- [ ] **Step 3: Commit**

```bash
git add apps/web/playwright.config.ts apps/web/e2e/browse-and-list.spec.ts apps/web/package.json
git commit -m "test(web): playwright E2E for login + add book + home"
```

---

## Task 14: Deployment scaffolding

**Files:**
- Create: `apps/api/Dockerfile`
- Create: `apps/api/.dockerignore`
- Create: `apps/web/vercel.json` (optional)
- Create: `README.md`

- [ ] **Step 1: API Dockerfile (for Render/Railway)**

`apps/api/Dockerfile`:
```dockerfile
FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable
COPY pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
RUN pnpm install --filter @bx/api --frozen-lockfile
COPY apps/api ./apps/api
RUN pnpm --filter @bx/api build

FROM node:20-alpine
WORKDIR /app
RUN corepack enable
COPY --from=build /app /app
WORKDIR /app/apps/api
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "dist/index.js"]
```

`apps/api/.dockerignore`:
```
node_modules
dist
.env
```

> Note: Dockerfile assumes workspace context is copied above. Render/Railway
> can also run a pnpm install + start command directly without Docker — pick
> whichever is simpler.

- [ ] **Step 2: README with setup steps**

`README.md`:
```markdown
# Book Exchange

Web app to swap books with people nearby.

## Local dev

1. `pnpm install`
2. Copy `.env.example` → `.env` and fill in:
   - Supabase URL + anon + service-role + JWT secret
   - Google Maps server + browser keys
   - Firebase project config
3. Apply migrations in `supabase/migrations/` via the Supabase SQL editor
   (in order).
4. `pnpm dev` (runs api on 8080, web on 5173).

## Deploy

- Frontend → Vercel (point at `apps/web`)
- Backend → Render or Railway (Dockerfile in `apps/api`)
- DB → Supabase
- Photos → Firebase Storage bucket (rules in `apps/web/src/lib/firebase.ts` comments)
```

- [ ] **Step 3: Commit**

```bash
git add apps/api/Dockerfile apps/api/.dockerignore README.md
git commit -m "chore: deployment scaffolding + readme"
```

---

## Plan 3 — Done

v1 is feature-complete:
- Sign up, onboard, browse nearby books on map + list.
- Add books with photos, request swaps, accept/decline/cancel, chat in real
  time, mark complete, leave ratings.
- Wishlist with automatic notifications when matches are listed nearby.
- Public profile pages with rating + reviews.
- CI runs typecheck + unit + integration; Playwright covers happy path.
- Deployable to Vercel + Render + Supabase + Firebase.
