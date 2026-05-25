# Book Exchange Platform — Plan 2: Swap Flow & Chat

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the full swap state machine (request → accept/decline/cancel → complete) plus a real-time chat that unlocks when a swap is accepted.

**Architecture:** New tables `swap_requests` and `messages` with strict RLS. Backend exposes REST for the state machine and Socket.IO for live chat events. Frontend adds Swaps list, SwapDetail with chat panel, and a SwapRequestModal launched from BookDetail.

**Tech Stack:** Same as Plan 1, plus Socket.IO server + client.

**Spec:** `docs/superpowers/specs/2026-05-25-book-exchange-platform-design.md` (§4.4–4.5, §5)
**Depends on:** `docs/superpowers/plans/2026-05-25-book-exchange-plan-1-foundation.md` complete.

---

## File Map (Plan 2)

```
supabase/migrations/0004_swaps_messages.sql
supabase/migrations/0005_swaps_messages_rls.sql

apps/api/src/
├── schemas/swap.ts
├── schemas/message.ts
├── routes/swaps.ts
├── routes/messages.ts
├── socket/index.ts
└── socket/swap-room.ts

apps/api/tests/swap-state-machine.test.ts

apps/web/src/
├── store/swaps.store.ts
├── lib/socket.ts
├── components/Swap/SwapRequestModal.tsx
├── components/Swap/ChatPanel.tsx
├── components/Swap/CompleteSwapDialog.tsx
├── routes/Swaps.tsx
└── routes/SwapDetail.tsx
```

---

## Task 1: DB — swap_requests + messages

**Files:**
- Create: `supabase/migrations/0004_swaps_messages.sql`

- [ ] **Step 1: Migration**

```sql
create table public.swap_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  offered_book_id uuid not null references public.books(id),
  wanted_book_id  uuid not null references public.books(id),
  status text not null check (status in ('pending','accepted','declined','cancelled','completed'))
    default 'pending',
  requester_confirmed_complete boolean not null default false,
  owner_confirmed_complete     boolean not null default false,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (requester_id <> owner_id),
  check (offered_book_id <> wanted_book_id)
);

create index swaps_requester_idx on public.swap_requests (requester_id, status);
create index swaps_owner_idx     on public.swap_requests (owner_id, status);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  swap_id uuid not null references public.swap_requests(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index messages_swap_time_idx on public.messages (swap_id, created_at);
```

- [ ] **Step 2: Apply via Supabase**

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/0004_swaps_messages.sql
git commit -m "feat(db): swap_requests + messages tables"
```

---

## Task 2: DB — RLS for swaps + messages

**Files:**
- Create: `supabase/migrations/0005_swaps_messages_rls.sql`

- [ ] **Step 1: Policies**

```sql
alter table public.swap_requests enable row level security;
alter table public.messages enable row level security;

create policy swaps_participants_read on public.swap_requests
  for select using (requester_id = auth.uid() or owner_id = auth.uid());

create policy swaps_requester_insert on public.swap_requests
  for insert with check (requester_id = auth.uid());

-- Updates are done via service-role from the API; clients can't update directly.

create policy messages_participants_read on public.messages
  for select using (
    exists (
      select 1 from public.swap_requests s
      where s.id = swap_id and (s.requester_id = auth.uid() or s.owner_id = auth.uid())
    )
  );

create policy messages_participants_insert on public.messages
  for insert with check (
    sender_id = auth.uid() and
    exists (
      select 1 from public.swap_requests s
      where s.id = swap_id
        and s.status = 'accepted'
        and (s.requester_id = auth.uid() or s.owner_id = auth.uid())
    )
  );
```

- [ ] **Step 2: Apply**

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/0005_swaps_messages_rls.sql
git commit -m "feat(db): RLS for swap_requests + messages"
```

---

## Task 3: API — Swap schemas

**Files:**
- Create: `apps/api/src/schemas/swap.ts`
- Create: `apps/api/src/schemas/message.ts`

- [ ] **Step 1: Swap schema**

`apps/api/src/schemas/swap.ts`:
```ts
import { z } from 'zod'

export const SwapCreate = z.object({
  wanted_book_id: z.string().uuid(),
  offered_book_id: z.string().uuid(),
})

export const SwapListQuery = z.object({
  role: z.enum(['requester', 'owner']).optional(),
  status: z.enum(['pending', 'accepted', 'declined', 'cancelled', 'completed']).optional(),
}).strict()
```

- [ ] **Step 2: Message schema**

`apps/api/src/schemas/message.ts`:
```ts
import { z } from 'zod'

export const MessageCreate = z.object({
  body: z.string().min(1).max(2000),
})

export const MessageQuery = z.object({
  before: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict()
```

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/schemas/swap.ts apps/api/src/schemas/message.ts
git commit -m "feat(api): swap + message zod schemas"
```

---

## Task 4: API — Swap state machine helpers

**Files:**
- Create: `apps/api/src/lib/swap-state.ts`
- Create: `apps/api/tests/swap-state.test.ts`

- [ ] **Step 1: Write the failing test**

`apps/api/tests/swap-state.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { canTransition, type SwapStatus } from '../src/lib/swap-state.js'

describe('swap state machine', () => {
  const cases: Array<[SwapStatus, 'accept'|'decline'|'cancel'|'complete', boolean]> = [
    ['pending', 'accept', true],
    ['pending', 'decline', true],
    ['pending', 'cancel', true],
    ['pending', 'complete', false],
    ['accepted', 'accept', false],
    ['accepted', 'cancel', true],
    ['accepted', 'complete', true],
    ['completed', 'complete', false],
    ['declined', 'accept', false],
  ]
  it.each(cases)('from %s via %s allowed=%s', (from, action, allowed) => {
    expect(canTransition(from, action)).toBe(allowed)
  })
})
```

- [ ] **Step 2: Run — expect fail**

Run: `pnpm --filter @bx/api test`
Expected: FAIL.

- [ ] **Step 3: Implement**

`apps/api/src/lib/swap-state.ts`:
```ts
export type SwapStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'completed'
export type SwapAction = 'accept' | 'decline' | 'cancel' | 'complete'

const allowed: Record<SwapStatus, SwapAction[]> = {
  pending:   ['accept', 'decline', 'cancel'],
  accepted:  ['cancel', 'complete'],
  declined:  [],
  cancelled: [],
  completed: [],
}

export function canTransition(from: SwapStatus, action: SwapAction): boolean {
  return allowed[from].includes(action)
}
```

- [ ] **Step 4: Run — expect pass**

Run: `pnpm --filter @bx/api test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/swap-state.ts apps/api/tests/swap-state.test.ts
git commit -m "feat(api): swap state machine helper + tests"
```

---

## Task 5: API — Swaps router

**Files:**
- Create: `apps/api/src/routes/swaps.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Router**

`apps/api/src/routes/swaps.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { SwapCreate, SwapListQuery } from '../schemas/swap.js'
import { canTransition } from '../lib/swap-state.js'
import { supabaseAdmin } from '../supabase.js'

export const swapsRouter = Router()

swapsRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = SwapCreate.parse(req.body)
  const userId = req.user!.id

  // Validate both books and ownership
  const { data: books, error } = await supabaseAdmin
    .from('books').select('id, owner_id, status')
    .in('id', [body.offered_book_id, body.wanted_book_id])
  if (error) throw ApiError.validation(error.message)
  if (!books || books.length !== 2) throw ApiError.notFound('One or both books not found')

  const offered = books.find(b => b.id === body.offered_book_id)!
  const wanted  = books.find(b => b.id === body.wanted_book_id)!
  if (offered.owner_id !== userId) throw ApiError.forbidden('Offered book is not yours')
  if (wanted.owner_id === userId) throw ApiError.validation('You already own the wanted book')
  if (offered.status !== 'available' || wanted.status !== 'available')
    throw ApiError.conflict('One of the books is not available')

  const { data: swap, error: insErr } = await supabaseAdmin.from('swap_requests').insert({
    requester_id: userId,
    owner_id: wanted.owner_id,
    offered_book_id: offered.id,
    wanted_book_id: wanted.id,
  }).select().single()
  if (insErr) throw ApiError.validation(insErr.message)

  return ok(res, swap, 201)
}))

swapsRouter.get('/', requireUser, asyncH(async (req, res) => {
  const q = SwapListQuery.parse(req.query)
  let qb = supabaseAdmin.from('swap_requests')
    .select('*, offered:books!offered_book_id(id,title,author,photo_url), wanted:books!wanted_book_id(id,title,author,photo_url)')
    .order('created_at', { ascending: false })
  if (q.role === 'requester') qb = qb.eq('requester_id', req.user!.id)
  else if (q.role === 'owner') qb = qb.eq('owner_id', req.user!.id)
  else qb = qb.or(`requester_id.eq.${req.user!.id},owner_id.eq.${req.user!.id}`)
  if (q.status) qb = qb.eq('status', q.status)
  const { data, error } = await qb
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

swapsRouter.get('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin.from('swap_requests')
    .select('*, offered:books!offered_book_id(*), wanted:books!wanted_book_id(*)')
    .eq('id', req.params.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Swap not found')
  if (data.requester_id !== req.user!.id && data.owner_id !== req.user!.id)
    throw ApiError.forbidden('Not a participant')
  return ok(res, data)
}))

async function loadSwapOrThrow(id: string, userId: string) {
  const { data, error } = await supabaseAdmin.from('swap_requests').select().eq('id', id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Swap not found')
  if (data.requester_id !== userId && data.owner_id !== userId)
    throw ApiError.forbidden('Not a participant')
  return data
}

swapsRouter.post('/:id/accept', requireUser, asyncH(async (req, res) => {
  const s = await loadSwapOrThrow(req.params.id, req.user!.id)
  if (s.owner_id !== req.user!.id) throw ApiError.forbidden('Only owner can accept')
  if (!canTransition(s.status, 'accept')) throw ApiError.conflict(`Cannot accept from ${s.status}`)

  const { data, error } = await supabaseAdmin.rpc('swap_accept', { p_swap_id: s.id })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

swapsRouter.post('/:id/decline', requireUser, asyncH(async (req, res) => {
  const s = await loadSwapOrThrow(req.params.id, req.user!.id)
  if (s.owner_id !== req.user!.id) throw ApiError.forbidden('Only owner can decline')
  if (!canTransition(s.status, 'decline')) throw ApiError.conflict(`Cannot decline from ${s.status}`)
  const { data, error } = await supabaseAdmin.from('swap_requests')
    .update({ status: 'declined', decided_at: new Date().toISOString() })
    .eq('id', s.id).select().single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

swapsRouter.post('/:id/cancel', requireUser, asyncH(async (req, res) => {
  const s = await loadSwapOrThrow(req.params.id, req.user!.id)
  if (!canTransition(s.status, 'cancel')) throw ApiError.conflict(`Cannot cancel from ${s.status}`)
  if (s.status === 'pending' && s.requester_id !== req.user!.id)
    throw ApiError.forbidden('Only requester can cancel a pending swap')
  // If accepted, either party can cancel; restore books to available
  const { data, error } = await supabaseAdmin.rpc('swap_cancel', { p_swap_id: s.id })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

swapsRouter.post('/:id/complete', requireUser, asyncH(async (req, res) => {
  const s = await loadSwapOrThrow(req.params.id, req.user!.id)
  if (!canTransition(s.status, 'complete')) throw ApiError.conflict(`Cannot complete from ${s.status}`)
  const patch = s.requester_id === req.user!.id
    ? { requester_confirmed_complete: true }
    : { owner_confirmed_complete: true }
  const { data, error } = await supabaseAdmin.rpc('swap_complete', { p_swap_id: s.id, p_patch: patch })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))
```

- [ ] **Step 2: RPCs to keep books + swap in sync**

`supabase/migrations/0006_swap_rpcs.sql`:
```sql
create or replace function public.swap_accept(p_swap_id uuid)
returns public.swap_requests language plpgsql as $$
declare s public.swap_requests;
begin
  update public.swap_requests
    set status = 'accepted', decided_at = now()
    where id = p_swap_id and status = 'pending'
  returning * into s;
  if s is null then raise exception 'Invalid swap state'; end if;
  update public.books set status = 'reserved'
    where id in (s.offered_book_id, s.wanted_book_id);
  return s;
end $$;

create or replace function public.swap_cancel(p_swap_id uuid)
returns public.swap_requests language plpgsql as $$
declare s public.swap_requests;
begin
  update public.swap_requests
    set status = 'cancelled', decided_at = now()
    where id = p_swap_id and status in ('pending','accepted')
  returning * into s;
  if s is null then raise exception 'Invalid swap state'; end if;
  update public.books set status = 'available'
    where id in (s.offered_book_id, s.wanted_book_id) and status = 'reserved';
  return s;
end $$;

create or replace function public.swap_complete(p_swap_id uuid, p_patch jsonb)
returns public.swap_requests language plpgsql as $$
declare s public.swap_requests;
begin
  update public.swap_requests
    set requester_confirmed_complete =
          coalesce((p_patch->>'requester_confirmed_complete')::boolean, requester_confirmed_complete),
        owner_confirmed_complete =
          coalesce((p_patch->>'owner_confirmed_complete')::boolean, owner_confirmed_complete)
    where id = p_swap_id and status = 'accepted'
  returning * into s;
  if s is null then raise exception 'Invalid swap state'; end if;

  if s.requester_confirmed_complete and s.owner_confirmed_complete then
    update public.swap_requests set status = 'completed', decided_at = now() where id = s.id
      returning * into s;
    update public.books set status = 'swapped'
      where id in (s.offered_book_id, s.wanted_book_id);
  end if;
  return s;
end $$;
```
Apply via Supabase.

- [ ] **Step 3: Mount router**

Modify `apps/api/src/app.ts`:
```ts
import { swapsRouter } from './routes/swaps.js'
// ...
app.use('/api/v1/swaps', swapsRouter)
```

- [ ] **Step 4: Smoke test**

Create a second test user. Both users add a book. User A requests a swap;
user B accepts. Verify both books → reserved. Both call complete; status →
completed, books → swapped.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/routes/swaps.ts apps/api/src/app.ts supabase/migrations/0006_swap_rpcs.sql
git commit -m "feat(api): swap state machine routes + RPCs"
```

---

## Task 6: API — Socket.IO server skeleton

**Files:**
- Create: `apps/api/src/socket/index.ts`
- Modify: `apps/api/src/index.ts`

- [ ] **Step 1: Socket server**

`apps/api/src/socket/index.ts`:
```ts
import { Server } from 'socket.io'
import type { Server as HttpServer } from 'http'
import { jwtVerify } from 'jose'
import { env } from '../env.js'
import { logger } from '../logger.js'
import { supabaseAdmin } from '../supabase.js'

const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET)

export function attachSocket(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.CORS_ORIGIN, credentials: true },
  })

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined
      if (!token) return next(new Error('AUTH_REQUIRED'))
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] })
      ;(socket.data as any).userId = payload.sub
      next()
    } catch (e) {
      next(e as Error)
    }
  })

  io.on('connection', socket => {
    const userId = (socket.data as any).userId as string
    logger.debug({ userId }, 'socket connected')

    socket.on('join_swap', async ({ swap_id }: { swap_id: string }) => {
      const { data: s } = await supabaseAdmin.from('swap_requests')
        .select('requester_id, owner_id, status').eq('id', swap_id).maybeSingle()
      if (!s) return
      if (s.requester_id !== userId && s.owner_id !== userId) return
      if (s.status !== 'accepted') return
      socket.join(`swap:${swap_id}`)
    })

    socket.on('send_message', async ({ swap_id, body }: { swap_id: string; body: string }) => {
      if (!body || body.length > 2000) return
      const { data: s } = await supabaseAdmin.from('swap_requests')
        .select('requester_id, owner_id, status').eq('id', swap_id).maybeSingle()
      if (!s || s.status !== 'accepted') return
      if (s.requester_id !== userId && s.owner_id !== userId) return
      const { data: msg, error } = await supabaseAdmin.from('messages').insert({
        swap_id, sender_id: userId, body,
      }).select().single()
      if (error || !msg) return
      io.to(`swap:${swap_id}`).emit('message', msg)
    })
  })

  return io
}
```

- [ ] **Step 2: Wire into entrypoint**

Modify `apps/api/src/index.ts`:
```ts
import { createServer } from 'http'
import { createApp } from './app.js'
import { env } from './env.js'
import { logger } from './logger.js'
import { attachSocket } from './socket/index.js'

const app = createApp()
const server = createServer(app)
attachSocket(server)
server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'api listening')
})
```

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/socket/index.ts apps/api/src/index.ts
git commit -m "feat(api): socket.io with JWT auth + swap room join + send_message"
```

---

## Task 7: API — Messages REST (history)

**Files:**
- Create: `apps/api/src/routes/messages.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Router**

`apps/api/src/routes/messages.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { MessageQuery } from '../schemas/message.js'
import { supabaseAdmin } from '../supabase.js'

export const messagesRouter = Router({ mergeParams: true })

messagesRouter.get('/swaps/:id/messages', requireUser, asyncH(async (req, res) => {
  const q = MessageQuery.parse(req.query)
  const { data: s } = await supabaseAdmin.from('swap_requests')
    .select('requester_id, owner_id').eq('id', req.params.id).maybeSingle()
  if (!s) throw ApiError.notFound('Swap not found')
  if (s.requester_id !== req.user!.id && s.owner_id !== req.user!.id)
    throw ApiError.forbidden('Not a participant')

  let qb = supabaseAdmin.from('messages')
    .select('*').eq('swap_id', req.params.id).order('created_at', { ascending: false }).limit(q.limit)
  if (q.before) qb = qb.lt('created_at', q.before)
  const { data, error } = await qb
  if (error) throw ApiError.validation(error.message)
  return ok(res, data?.reverse() ?? [])
}))
```

- [ ] **Step 2: Mount**

Modify `apps/api/src/app.ts`:
```ts
import { messagesRouter } from './routes/messages.js'
// ...
app.use('/api/v1', messagesRouter)
```

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/routes/messages.ts apps/api/src/app.ts
git commit -m "feat(api): GET swaps/:id/messages history"
```

---

## Task 8: Web — Socket client

**Files:**
- Create: `apps/web/src/lib/socket.ts`

- [ ] **Step 1: Client**

`apps/web/src/lib/socket.ts`:
```ts
import { io, Socket } from 'socket.io-client'
import { supabase } from './supabase'

let socket: Socket | null = null

export async function getSocket(): Promise<Socket> {
  if (socket?.connected) return socket
  const { data: { session } } = await supabase.auth.getSession()
  const token = session?.access_token
  if (!token) throw new Error('Not signed in')
  socket = io(import.meta.env.VITE_API_BASE_URL!.replace(/\/api\/v1$/, ''), {
    auth: { token },
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  })
  return socket
}

export function disconnectSocket() {
  socket?.disconnect()
  socket = null
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/lib/socket.ts
git commit -m "feat(web): socket.io client wrapper"
```

---

## Task 9: Web — Swaps store

**Files:**
- Create: `apps/web/src/store/swaps.store.ts`
- Modify: `apps/web/src/types/index.ts`

- [ ] **Step 1: Extend types**

Add to `apps/web/src/types/index.ts`:
```ts
export type SwapStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'completed'

export interface Swap {
  id: string
  requester_id: string
  owner_id: string
  offered_book_id: string
  wanted_book_id: string
  status: SwapStatus
  requester_confirmed_complete: boolean
  owner_confirmed_complete: boolean
  created_at: string
  decided_at: string | null
  offered?: { id: string; title: string; author: string; photo_url: string | null }
  wanted?:  { id: string; title: string; author: string; photo_url: string | null }
}

export interface Message {
  id: string
  swap_id: string
  sender_id: string
  body: string
  created_at: string
}
```

- [ ] **Step 2: Store**

`apps/web/src/store/swaps.store.ts`:
```ts
import { create } from 'zustand'
import { http, call } from '../lib/api'
import type { Swap, SwapStatus } from '../types'

interface SwapsState {
  list: Swap[]
  current: Swap | null
  loading: boolean
  fetchList: (role?: 'requester' | 'owner', status?: SwapStatus) => Promise<void>
  fetchOne: (id: string) => Promise<void>
  request: (offered_book_id: string, wanted_book_id: string) => Promise<Swap>
  action: (id: string, kind: 'accept' | 'decline' | 'cancel' | 'complete') => Promise<Swap>
}

export const useSwaps = create<SwapsState>(set => ({
  list: [], current: null, loading: false,
  fetchList: async (role, status) => {
    set({ loading: true })
    try {
      const params = { role, status }
      const data = await call<Swap[]>(http.get('/swaps', { params }))
      set({ list: data })
    } finally { set({ loading: false }) }
  },
  fetchOne: async (id) => {
    const s = await call<Swap>(http.get(`/swaps/${id}`))
    set({ current: s })
  },
  request: async (offered, wanted) => {
    return call<Swap>(http.post('/swaps', { offered_book_id: offered, wanted_book_id: wanted }))
  },
  action: async (id, kind) => {
    const s = await call<Swap>(http.post(`/swaps/${id}/${kind}`))
    set(state => ({ current: state.current?.id === id ? s : state.current }))
    return s
  },
}))
```

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/store/swaps.store.ts apps/web/src/types/index.ts
git commit -m "feat(web): swaps zustand store + types"
```

---

## Task 10: Web — SwapRequestModal on BookDetail

**Files:**
- Create: `apps/web/src/components/Swap/SwapRequestModal.tsx`
- Modify: `apps/web/src/routes/BookDetail.tsx`

- [ ] **Step 1: Modal**

`apps/web/src/components/Swap/SwapRequestModal.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { http, call } from '../../lib/api'
import { useSwaps } from '../../store/swaps.store'
import type { Book } from '../../types'

export function SwapRequestModal({
  wantedBookId, onClose, onCreated,
}: { wantedBookId: string; onClose: () => void; onCreated: (swapId: string) => void }) {
  const [myBooks, setMyBooks] = useState<Book[]>([])
  const [offered, setOffered] = useState<string>('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useSwaps(s => s.request)

  useEffect(() => {
    call<Book[]>(http.get('/books/mine'))
      .then(bs => setMyBooks(bs.filter(b => b.status === 'available')))
      .catch(e => setErr(e.message))
  }, [])

  async function submit() {
    if (!offered) return setErr('Pick a book to offer')
    setBusy(true); setErr('')
    try {
      const swap = await request(offered, wantedBookId)
      onCreated(swap.id)
    } catch (e: any) { setErr(e.message) }
    finally { setBusy(false) }
  }

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center p-4 z-10">
      <div className="bg-white rounded p-6 max-w-md w-full space-y-3">
        <h2 className="text-lg font-semibold">Offer a book in exchange</h2>
        {myBooks.length === 0 && <p>You have no available books. Add one first.</p>}
        <ul className="space-y-1 max-h-64 overflow-auto">
          {myBooks.map(b => (
            <li key={b.id}>
              <label className="flex items-center gap-2 p-2 border rounded cursor-pointer">
                <input type="radio" name="offer" value={b.id}
                       checked={offered === b.id} onChange={() => setOffered(b.id)} />
                <span>{b.title} <span className="text-gray-600">— {b.author}</span></span>
              </label>
            </li>
          ))}
        </ul>
        {err && <p className="text-red-600 text-sm">{err}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-2 rounded border">Cancel</button>
          <button onClick={submit} disabled={busy || !offered}
                  className="px-3 py-2 rounded bg-black text-white">
            {busy ? 'Sending…' : 'Request swap'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Add button to BookDetail**

Modify `apps/web/src/routes/BookDetail.tsx` — add inside the component body
(after the `book` is loaded):
```tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../store/auth.store'
import { SwapRequestModal } from '../components/Swap/SwapRequestModal'

// inside component:
const [showModal, setShowModal] = useState(false)
const me = useAuth(s => s.user)
const nav = useNavigate()

// in JSX, right after the owner line:
{me && book.owner.id !== me.id && book.status === 'available' && (
  <button onClick={() => setShowModal(true)}
          className="bg-black text-white px-4 py-2 rounded">Request swap</button>
)}
{showModal && (
  <SwapRequestModal
    wantedBookId={book.id}
    onClose={() => setShowModal(false)}
    onCreated={(id) => nav(`/swaps/${id}`)}
  />
)}
```

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/Swap/SwapRequestModal.tsx apps/web/src/routes/BookDetail.tsx
git commit -m "feat(web): swap request modal on book detail"
```

---

## Task 11: Web — Swaps list page

**Files:**
- Create: `apps/web/src/routes/Swaps.tsx`
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/components/Common/Navbar.tsx`

- [ ] **Step 1: Page**

`apps/web/src/routes/Swaps.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSwaps } from '../store/swaps.store'
import type { SwapStatus } from '../types'

const TABS: { label: string; status?: SwapStatus }[] = [
  { label: 'Pending', status: 'pending' },
  { label: 'Active', status: 'accepted' },
  { label: 'Done', status: 'completed' },
]

export default function Swaps() {
  const { list, fetchList, loading } = useSwaps()
  const [tab, setTab] = useState<SwapStatus>('pending')

  useEffect(() => { fetchList(undefined, tab) }, [tab, fetchList])

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-3">
      <h1 className="text-2xl font-semibold">Swaps</h1>
      <div className="flex gap-2 border-b">
        {TABS.map(t => (
          <button key={t.label}
                  onClick={() => setTab(t.status!)}
                  className={`px-3 py-2 ${tab === t.status ? 'border-b-2 border-black font-medium' : ''}`}>
            {t.label}
          </button>
        ))}
      </div>
      {loading && <p>Loading…</p>}
      {!loading && list.length === 0 && <p className="text-gray-600">Nothing here.</p>}
      <ul className="space-y-2">
        {list.map(s => (
          <li key={s.id} className="p-3 border rounded">
            <Link to={`/swaps/${s.id}`} className="underline font-medium">
              {s.offered?.title} ↔ {s.wanted?.title}
            </Link>
            <p className="text-xs uppercase text-gray-500">{s.status}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

- [ ] **Step 2: Routes + nav**

`apps/web/src/App.tsx`:
```tsx
import Swaps from './routes/Swaps'
// inside Routes:
<Route path="/swaps" element={<Guard><Swaps /></Guard>} />
```

Modify `apps/web/src/components/Common/Navbar.tsx` — add a link:
```tsx
<Link to="/swaps">Swaps</Link>
```

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/routes/Swaps.tsx apps/web/src/App.tsx apps/web/src/components/Common/Navbar.tsx
git commit -m "feat(web): swaps list page with status tabs"
```

---

## Task 12: Web — ChatPanel

**Files:**
- Create: `apps/web/src/components/Swap/ChatPanel.tsx`

- [ ] **Step 1: Component**

`apps/web/src/components/Swap/ChatPanel.tsx`:
```tsx
import { useEffect, useRef, useState } from 'react'
import { http, call } from '../../lib/api'
import { getSocket } from '../../lib/socket'
import { useAuth } from '../../store/auth.store'
import type { Message } from '../../types'

export function ChatPanel({ swapId, disabled }: { swapId: string; disabled: boolean }) {
  const me = useAuth(s => s.user)
  const [msgs, setMsgs] = useState<Message[]>([])
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let mounted = true
    let socket: any = null
    ;(async () => {
      const history = await call<Message[]>(http.get(`/swaps/${swapId}/messages`))
      if (!mounted) return
      setMsgs(history)
      socket = await getSocket()
      socket.emit('join_swap', { swap_id: swapId })
      socket.on('message', (m: Message) => {
        if (m.swap_id === swapId) setMsgs(prev => [...prev, m])
      })
    })()
    return () => { mounted = false; socket?.off('message') }
  }, [swapId])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs])

  async function send() {
    if (!text.trim() || disabled) return
    const socket = await getSocket()
    socket.emit('send_message', { swap_id: swapId, body: text.trim() })
    setText('')
  }

  return (
    <div className="border rounded flex flex-col h-[400px]">
      <div className="flex-1 overflow-auto p-3 space-y-2">
        {msgs.map(m => (
          <div key={m.id} className={`max-w-[75%] p-2 rounded ${m.sender_id === me?.id ? 'bg-blue-100 ml-auto' : 'bg-gray-100'}`}>
            <p className="text-sm whitespace-pre-wrap">{m.body}</p>
            <p className="text-[10px] text-gray-500">{new Date(m.created_at).toLocaleTimeString()}</p>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="border-t p-2 flex gap-2">
        <input className="flex-1 border rounded px-2 py-1"
               placeholder={disabled ? 'Chat unlocks when swap is accepted' : 'Message…'}
               value={text} onChange={e => setText(e.target.value)}
               onKeyDown={e => e.key === 'Enter' && send()} disabled={disabled} />
        <button onClick={send} disabled={disabled} className="bg-black text-white px-3 rounded">Send</button>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/components/Swap/ChatPanel.tsx
git commit -m "feat(web): chat panel with socket.io + history"
```

---

## Task 13: Web — CompleteSwapDialog

**Files:**
- Create: `apps/web/src/components/Swap/CompleteSwapDialog.tsx`

- [ ] **Step 1: Component**

`apps/web/src/components/Swap/CompleteSwapDialog.tsx`:
```tsx
export function CompleteSwapDialog({
  myConfirmed, otherConfirmed, onConfirm, onCancel,
}: {
  myConfirmed: boolean
  otherConfirmed: boolean
  onConfirm: () => Promise<void>
  onCancel: () => void
}) {
  return (
    <div className="border rounded p-4 space-y-2">
      <h3 className="font-medium">Mark swap complete</h3>
      <p className="text-sm text-gray-600">
        Both parties must confirm. Other party: {otherConfirmed ? 'confirmed' : 'not yet'}.
      </p>
      <div className="flex gap-2">
        <button onClick={onConfirm} disabled={myConfirmed}
                className="bg-black text-white px-3 py-2 rounded">
          {myConfirmed ? 'You confirmed' : 'I have the book'}
        </button>
        <button onClick={onCancel} className="border px-3 py-2 rounded">Close</button>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/components/Swap/CompleteSwapDialog.tsx
git commit -m "feat(web): complete swap dialog"
```

---

## Task 14: Web — SwapDetail page

**Files:**
- Create: `apps/web/src/routes/SwapDetail.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Page**

`apps/web/src/routes/SwapDetail.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAuth } from '../store/auth.store'
import { useSwaps } from '../store/swaps.store'
import { ChatPanel } from '../components/Swap/ChatPanel'
import { CompleteSwapDialog } from '../components/Swap/CompleteSwapDialog'

export default function SwapDetail() {
  const { id } = useParams<{ id: string }>()
  const me = useAuth(s => s.user)
  const { current, fetchOne, action } = useSwaps()
  const [showComplete, setShowComplete] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => { if (id) fetchOne(id).catch(e => setErr(e.message)) }, [id, fetchOne])

  if (err) return <div className="p-6 text-red-600">{err}</div>
  if (!current || !me) return <div className="p-6">Loading…</div>

  const isOwner = current.owner_id === me.id
  const isRequester = current.requester_id === me.id
  const isAccepted = current.status === 'accepted'
  const myConfirmed = isRequester ? current.requester_confirmed_complete : current.owner_confirmed_complete
  const otherConfirmed = isRequester ? current.owner_confirmed_complete : current.requester_confirmed_complete

  async function doAction(kind: 'accept' | 'decline' | 'cancel' | 'complete') {
    try { await action(current!.id, kind) } catch (e: any) { setErr(e.message) }
  }

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-4">
      <h1 className="text-2xl font-semibold">Swap · {current.status}</h1>

      <div className="grid grid-cols-2 gap-4">
        <div className="border rounded p-3">
          <p className="text-xs uppercase text-gray-500">Offered</p>
          <p className="font-medium">{current.offered?.title}</p>
          <p className="text-sm">{current.offered?.author}</p>
        </div>
        <div className="border rounded p-3">
          <p className="text-xs uppercase text-gray-500">Wanted</p>
          <p className="font-medium">{current.wanted?.title}</p>
          <p className="text-sm">{current.wanted?.author}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {current.status === 'pending' && isOwner && (
          <>
            <button onClick={() => doAction('accept')} className="bg-black text-white px-3 py-2 rounded">Accept</button>
            <button onClick={() => doAction('decline')} className="border px-3 py-2 rounded">Decline</button>
          </>
        )}
        {current.status === 'pending' && isRequester && (
          <button onClick={() => doAction('cancel')} className="border px-3 py-2 rounded">Cancel</button>
        )}
        {isAccepted && (
          <>
            <button onClick={() => setShowComplete(true)}
                    className="bg-black text-white px-3 py-2 rounded">Mark complete</button>
            <button onClick={() => doAction('cancel')} className="border px-3 py-2 rounded">Cancel</button>
          </>
        )}
      </div>

      {showComplete && isAccepted && (
        <CompleteSwapDialog
          myConfirmed={myConfirmed}
          otherConfirmed={otherConfirmed}
          onConfirm={async () => { await doAction('complete'); setShowComplete(false) }}
          onCancel={() => setShowComplete(false)}
        />
      )}

      <ChatPanel swapId={current.id} disabled={!isAccepted} />
    </div>
  )
}
```

- [ ] **Step 2: Route**

`apps/web/src/App.tsx`:
```tsx
import SwapDetail from './routes/SwapDetail'
// inside Routes:
<Route path="/swaps/:id" element={<Guard><SwapDetail /></Guard>} />
```

- [ ] **Step 3: Smoke test (two browsers)**

User A requests swap of B's book offering one of A's. User B sees it in
`/swaps` (Pending tab) → opens it → Accept. Both refresh — books status =
reserved. Chat box becomes active. Send messages from both windows; both
should see them live. Each clicks "Mark complete"; after both confirm, status
flips to completed and books become swapped.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/routes/SwapDetail.tsx apps/web/src/App.tsx
git commit -m "feat(web): swap detail page with actions + chat"
```

---

## Task 15: Tests — Swap state machine integration

**Files:**
- Create: `apps/api/tests/swap-flow.int.test.ts`

This task requires two test users with JWTs in env (`TEST_USER_A_JWT`,
`TEST_USER_A_ID`, `TEST_USER_B_JWT`, `TEST_USER_B_ID`).

- [ ] **Step 1: Test**

```ts
import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { admin } from './setup.js'

const A = { token: process.env.TEST_USER_A_JWT!, id: process.env.TEST_USER_A_ID! }
const B = { token: process.env.TEST_USER_B_JWT!, id: process.env.TEST_USER_B_ID! }

beforeAll(async () => {
  for (const u of [A, B]) {
    await admin.from('profiles').upsert({
      id: u.id, display_name: u.id.slice(0, 6), city: 'Mumbai',
      home_point: 'SRID=4326;POINT(72.8777 19.0760)',
      approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
    })
  }
  await admin.from('books').delete().ilike('title', 'TEST::SWAP%')
})

describe('swap end-to-end', () => {
  it('A requests, B accepts, both complete → swapped', async () => {
    const app = createApp()
    const aBook = await request(app).post('/api/v1/books')
      .set('Authorization', `Bearer ${A.token}`)
      .send({ title: 'TEST::SWAPA', author: 'a', condition: 'good' })
    const bBook = await request(app).post('/api/v1/books')
      .set('Authorization', `Bearer ${B.token}`)
      .send({ title: 'TEST::SWAPB', author: 'b', condition: 'good' })

    const swap = await request(app).post('/api/v1/swaps')
      .set('Authorization', `Bearer ${A.token}`)
      .send({ offered_book_id: aBook.body.data.id, wanted_book_id: bBook.body.data.id })
    expect(swap.status).toBe(201)
    const sid = swap.body.data.id

    expect((await request(app).post(`/api/v1/swaps/${sid}/accept`).set('Authorization', `Bearer ${B.token}`)).status).toBe(200)
    expect((await request(app).post(`/api/v1/swaps/${sid}/complete`).set('Authorization', `Bearer ${A.token}`)).status).toBe(200)
    const final = await request(app).post(`/api/v1/swaps/${sid}/complete`).set('Authorization', `Bearer ${B.token}`)
    expect(final.body.data.status).toBe('completed')

    const aBookAfter = await admin.from('books').select('status').eq('id', aBook.body.data.id).single()
    expect(aBookAfter.data?.status).toBe('swapped')
  })
})
```

- [ ] **Step 2: Run — expect pass**

Run: `pnpm --filter @bx/api test`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/api/tests/swap-flow.int.test.ts
git commit -m "test(api): swap end-to-end integration"
```

---

## Plan 2 — Done

You now have the full swap flow with real-time chat. Next: Plan 3 (reviews +
wishlist + notifications + polish).
