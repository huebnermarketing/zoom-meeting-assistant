# Book Exchange Platform — Plan 1: Foundation, Auth, Books & Map

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a browseable MVP: a logged-in user can list a book with photo, see nearby books on a Google Map, and view book details. No swap flow yet.

**Architecture:** pnpm monorepo with `apps/web` (React + Vite) and `apps/api` (Node + Express). Supabase Postgres (with PostGIS) for data + Auth. Firebase Storage for photos. Google Maps JS SDK for the map UI.

**Tech Stack:** React 18, Vite, TypeScript, Tailwind, Zustand, Axios, Google Maps JS SDK, Node 20, Express, Zod, pino, Supabase JS client, Firebase JS SDK, Vitest, Supertest, Playwright.

**Spec:** `docs/superpowers/specs/2026-05-25-book-exchange-platform-design.md`

---

## File Map (Plan 1)

```
book-exchange/
├── package.json                       # pnpm workspace root
├── pnpm-workspace.yaml
├── .gitignore
├── .env.example
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── vitest.config.ts
│   │   ├── src/
│   │   │   ├── index.ts               # entry, http server
│   │   │   ├── app.ts                 # express app factory
│   │   │   ├── env.ts                 # env loader + validation
│   │   │   ├── logger.ts              # pino instance
│   │   │   ├── supabase.ts            # service-role client
│   │   │   ├── middleware/
│   │   │   │   ├── auth.ts            # JWT verify
│   │   │   │   ├── error.ts           # async wrapper + handler
│   │   │   │   └── rateLimit.ts
│   │   │   ├── lib/
│   │   │   │   ├── geo.ts             # jitter helper
│   │   │   │   └── response.ts        # ok / fail helpers
│   │   │   ├── schemas/
│   │   │   │   ├── profile.ts
│   │   │   │   └── book.ts
│   │   │   └── routes/
│   │   │       ├── profile.ts
│   │   │       └── books.ts
│   │   └── tests/
│   │       ├── geo.test.ts
│   │       ├── profile.int.test.ts
│   │       └── books.int.test.ts
│   └── web/
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts
│       ├── tailwind.config.js
│       ├── postcss.config.js
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── App.tsx
│           ├── index.css
│           ├── lib/
│           │   ├── api.ts
│           │   ├── supabase.ts
│           │   ├── firebase.ts
│           │   └── maps.ts
│           ├── store/
│           │   ├── auth.store.ts
│           │   └── books.store.ts
│           ├── routes/
│           │   ├── Login.tsx
│           │   ├── Signup.tsx
│           │   ├── Onboarding.tsx
│           │   ├── Home.tsx
│           │   ├── BookDetail.tsx
│           │   ├── AddBook.tsx
│           │   └── MyBooks.tsx
│           ├── components/
│           │   ├── Common/Navbar.tsx
│           │   ├── Common/Toast.tsx
│           │   ├── Map/MapView.tsx
│           │   ├── Books/BookCard.tsx
│           │   ├── Books/BookForm.tsx
│           │   └── Books/PhotoUploader.tsx
│           └── types/index.ts
├── supabase/
│   ├── migrations/
│   │   ├── 0001_init.sql              # profiles + books + PostGIS
│   │   └── 0002_rls.sql               # RLS policies
│   └── seed.sql                       # optional sample data
└── .github/workflows/ci.yml
```

---

## Task 1: Initialize pnpm monorepo

**Files:**
- Create: `package.json`
- Create: `pnpm-workspace.yaml`
- Create: `.gitignore`
- Create: `.env.example`

- [ ] **Step 1: Create the workspace root**

`package.json`:
```json
{
  "name": "book-exchange",
  "private": true,
  "scripts": {
    "dev": "pnpm -r --parallel run dev",
    "build": "pnpm -r run build",
    "typecheck": "pnpm -r run typecheck",
    "test": "pnpm -r run test",
    "lint": "pnpm -r run lint"
  },
  "devDependencies": {
    "typescript": "5.4.5",
    "eslint": "9.0.0"
  },
  "engines": { "node": ">=20" },
  "packageManager": "pnpm@9.0.0"
}
```

`pnpm-workspace.yaml`:
```yaml
packages:
  - "apps/*"
```

`.gitignore`:
```
node_modules
dist
.env
.env.local
*.log
.DS_Store
coverage
```

`.env.example`:
```
# Supabase
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_JWT_SECRET=

# Google Maps (server-side geocoding key, restrict by IP)
GOOGLE_MAPS_SERVER_KEY=

# Firebase (frontend)
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_APP_ID=

# Frontend → backend URL
VITE_API_BASE_URL=http://localhost:8080/api/v1

# Frontend → Google Maps JS SDK key (restrict by referrer)
VITE_GOOGLE_MAPS_BROWSER_KEY=

# Frontend → Supabase
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

- [ ] **Step 2: Install root deps and verify**

Run: `pnpm install`
Expected: success, no apps yet so nothing to build.

- [ ] **Step 3: Commit**

```bash
git add package.json pnpm-workspace.yaml .gitignore .env.example
git commit -m "chore: init pnpm monorepo for book-exchange"
```

---

## Task 2: Scaffold the API app

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/src/env.ts`
- Create: `apps/api/src/logger.ts`
- Create: `apps/api/src/supabase.ts`
- Create: `apps/api/src/app.ts`
- Create: `apps/api/src/index.ts`

- [ ] **Step 1: Create package.json**

`apps/api/package.json`:
```json
{
  "name": "@bx/api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit",
    "lint": "eslint src --ext .ts"
  },
  "dependencies": {
    "@supabase/supabase-js": "^2.45.0",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "express-rate-limit": "^7.4.0",
    "helmet": "^7.1.0",
    "jose": "^5.6.3",
    "pino": "^9.3.2",
    "pino-pretty": "^11.2.2",
    "socket.io": "^4.7.5",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^4.17.21",
    "@types/node": "^20.14.10",
    "@types/supertest": "^6.0.2",
    "supertest": "^7.0.0",
    "tsx": "^4.16.0",
    "typescript": "^5.4.5",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

`apps/api/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: Env loader**

`apps/api/src/env.ts`:
```ts
import 'dotenv/config'
import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(8080),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_JWT_SECRET: z.string().min(1),
  GOOGLE_MAPS_SERVER_KEY: z.string().optional(),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
})

export const env = schema.parse(process.env)
```

- [ ] **Step 4: Logger**

`apps/api/src/logger.ts`:
```ts
import pino from 'pino'
import { env } from './env.js'

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: { paths: ['req.headers.authorization', '*.token', '*.password'], remove: true },
  transport: env.NODE_ENV === 'development'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
})
```

- [ ] **Step 5: Supabase service client**

`apps/api/src/supabase.ts`:
```ts
import { createClient } from '@supabase/supabase-js'
import { env } from './env.js'

export const supabaseAdmin = createClient(
  env.SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
)
```

- [ ] **Step 6: App factory and entry**

`apps/api/src/app.ts`:
```ts
import express, { type Express } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { env } from './env.js'

export function createApp(): Express {
  const app = express()
  app.use(helmet())
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }))
  app.use(express.json({ limit: '1mb' }))
  app.get('/healthz', (_req, res) => res.json({ ok: true }))
  return app
}
```

`apps/api/src/index.ts`:
```ts
import { createApp } from './app.js'
import { env } from './env.js'
import { logger } from './logger.js'

const app = createApp()
app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'api listening')
})
```

- [ ] **Step 7: Install and verify**

Run: `pnpm install`
Run from `apps/api`: `pnpm typecheck`
Expected: success.

- [ ] **Step 8: Commit**

```bash
git add apps/api
git commit -m "feat(api): scaffold express + supabase + pino"
```

---

## Task 3: Scaffold the Web app

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/tailwind.config.js`
- Create: `apps/web/postcss.config.js`
- Create: `apps/web/index.html`
- Create: `apps/web/src/main.tsx`
- Create: `apps/web/src/App.tsx`
- Create: `apps/web/src/index.css`

- [ ] **Step 1: package.json**

`apps/web/package.json`:
```json
{
  "name": "@bx/web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "lint": "eslint src --ext .ts,.tsx"
  },
  "dependencies": {
    "@supabase/supabase-js": "^2.45.0",
    "axios": "^1.7.2",
    "firebase": "^10.12.4",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.25.0",
    "socket.io-client": "^4.7.5",
    "zustand": "^4.5.4"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.4.5",
    "@testing-library/react": "^16.0.0",
    "@types/react": "^18.3.3",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.1",
    "autoprefixer": "^10.4.19",
    "jsdom": "^24.1.0",
    "postcss": "^8.4.39",
    "tailwindcss": "^3.4.4",
    "typescript": "^5.4.5",
    "vite": "^5.3.3",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 2: tsconfig.json**

`apps/web/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Vite + Tailwind + entry files**

`apps/web/vite.config.ts`:
```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', globals: true, setupFiles: ['./src/test-setup.ts'] },
})
```

`apps/web/tailwind.config.js`:
```js
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: { extend: {} },
  plugins: [],
}
```

`apps/web/postcss.config.js`:
```js
export default { plugins: { tailwindcss: {}, autoprefixer: {} } }
```

`apps/web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Book Exchange</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`apps/web/src/index.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

`apps/web/src/main.tsx`:
```tsx
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
```

`apps/web/src/App.tsx`:
```tsx
import { Routes, Route, Navigate } from 'react-router-dom'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<div className="p-8 text-lg">Hello Book Exchange</div>} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  )
}
```

- [ ] **Step 4: Verify**

Run: `pnpm install`
Run from `apps/web`: `pnpm dev`
Expected: Vite serves on http://localhost:5173 with "Hello Book Exchange".
Stop the server.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): scaffold vite + react + tailwind + router"
```

---

## Task 4: Supabase schema migration (profiles + books + PostGIS)

**Files:**
- Create: `supabase/migrations/0001_init.sql`

- [ ] **Step 1: Write the migration**

`supabase/migrations/0001_init.sql`:
```sql
-- Extensions
create extension if not exists postgis;
create extension if not exists pgcrypto;

-- Profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  avatar_url text,
  city text not null,
  home_point geography(Point, 4326) not null,
  approx_point geography(Point, 4326) not null,
  rating_avg numeric(2,1) not null default 0,
  rating_count int not null default 0,
  created_at timestamptz not null default now()
);

-- Books
create table public.books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  author text not null,
  genre text,
  condition text not null check (condition in ('new','good','fair','worn')),
  description text,
  photo_url text,
  status text not null check (status in ('available','reserved','swapped','removed'))
    default 'available',
  location_point geography(Point, 4326) not null,
  created_at timestamptz not null default now()
);

create index books_location_gix on public.books using gist (location_point);
create index books_status_genre_idx on public.books (status, genre);
create index books_owner_idx on public.books (owner_id);
```

- [ ] **Step 2: Apply locally**

Run (using Supabase CLI): `supabase db reset` then `supabase db push`.
Or via the Supabase dashboard SQL editor — paste and run the SQL.
Expected: both tables exist, no errors.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/0001_init.sql
git commit -m "feat(db): add profiles + books schema with postgis"
```

---

## Task 5: Supabase RLS policies

**Files:**
- Create: `supabase/migrations/0002_rls.sql`

- [ ] **Step 1: Write policies**

`supabase/migrations/0002_rls.sql`:
```sql
alter table public.profiles enable row level security;
alter table public.books enable row level security;

-- Profiles: read all public fields; update own row
create policy profiles_read_all on public.profiles
  for select using (true);

create policy profiles_insert_self on public.profiles
  for insert with check (id = auth.uid());

create policy profiles_update_self on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Books: read available rows for everyone; mutate own rows
create policy books_read_available on public.books
  for select using (status = 'available' or owner_id = auth.uid());

create policy books_insert_own on public.books
  for insert with check (owner_id = auth.uid());

create policy books_update_own on public.books
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy books_delete_own on public.books
  for delete using (owner_id = auth.uid());
```

- [ ] **Step 2: Apply**

Run via Supabase dashboard or CLI. Verify in the Supabase UI that RLS is on
for both tables.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/0002_rls.sql
git commit -m "feat(db): RLS policies for profiles + books"
```

---

## Task 6: API — response helpers & error middleware

**Files:**
- Create: `apps/api/src/lib/response.ts`
- Create: `apps/api/src/middleware/error.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Response helpers**

`apps/api/src/lib/response.ts`:
```ts
import type { Response } from 'express'

export type ApiOk<T> = { ok: true; data: T }
export type ApiErr = { ok: false; error: { code: string; message: string } }

export function ok<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({ ok: true, data } satisfies ApiOk<T>)
}

export class ApiError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message)
  }
  static notFound(msg = 'Not found') { return new ApiError('NOT_FOUND', 404, msg) }
  static forbidden(msg = 'Forbidden') { return new ApiError('FORBIDDEN', 403, msg) }
  static validation(msg: string) { return new ApiError('VALIDATION', 400, msg) }
  static authRequired() { return new ApiError('AUTH_REQUIRED', 401, 'Auth required') }
  static conflict(msg: string) { return new ApiError('CONFLICT', 409, msg) }
}
```

- [ ] **Step 2: Error middleware**

`apps/api/src/middleware/error.ts`:
```ts
import type { ErrorRequestHandler, RequestHandler } from 'express'
import { ZodError } from 'zod'
import { ApiError } from '../lib/response.js'
import { logger } from '../logger.js'

export const asyncH = (fn: RequestHandler): RequestHandler =>
  (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ ok: false, error: { code: err.code, message: err.message } })
  }
  if (err instanceof ZodError) {
    return res.status(400).json({ ok: false, error: { code: 'VALIDATION', message: err.issues[0]?.message ?? 'Invalid input' } })
  }
  logger.error({ err }, 'unhandled error')
  return res.status(500).json({ ok: false, error: { code: 'INTERNAL', message: 'Internal error' } })
}
```

- [ ] **Step 3: Wire into app**

Modify `apps/api/src/app.ts`:
```ts
import express, { type Express } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { env } from './env.js'
import { errorHandler } from './middleware/error.js'

export function createApp(): Express {
  const app = express()
  app.use(helmet())
  app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }))
  app.use(express.json({ limit: '1mb' }))
  app.get('/healthz', (_req, res) => res.json({ ok: true }))
  // routes get mounted here in later tasks
  app.use(errorHandler)
  return app
}
```

- [ ] **Step 4: Verify**

Run: `pnpm --filter @bx/api typecheck`
Expected: success.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/response.ts apps/api/src/middleware/error.ts apps/api/src/app.ts
git commit -m "feat(api): response envelope + zod-aware error handler"
```

---

## Task 7: API — JWT auth middleware

**Files:**
- Create: `apps/api/src/middleware/auth.ts`
- Modify: `apps/api/src/app.ts` (declaration merge)

- [ ] **Step 1: Write the failing test**

`apps/api/tests/auth.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { requireUser } from '../src/middleware/auth.js'

describe('requireUser', () => {
  it('returns 401 without Authorization header', async () => {
    const app = createApp()
    app.get('/me', requireUser, (req, res) => res.json({ id: req.user!.id }))
    const r = await request(app).get('/me')
    expect(r.status).toBe(401)
    expect(r.body.error.code).toBe('AUTH_REQUIRED')
  })
})
```

- [ ] **Step 2: Run — expect fail**

Run: `pnpm --filter @bx/api test`
Expected: FAIL (file `auth.ts` does not exist).

- [ ] **Step 3: Implement middleware**

`apps/api/src/middleware/auth.ts`:
```ts
import type { RequestHandler } from 'express'
import { jwtVerify } from 'jose'
import { env } from '../env.js'
import { ApiError } from '../lib/response.js'

declare module 'express-serve-static-core' {
  interface Request { user?: { id: string; email?: string } }
}

const secret = new TextEncoder().encode(env.SUPABASE_JWT_SECRET)

export const requireUser: RequestHandler = async (req, _res, next) => {
  try {
    const auth = req.headers.authorization
    if (!auth?.startsWith('Bearer ')) throw ApiError.authRequired()
    const token = auth.slice(7)
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] })
    if (!payload.sub) throw ApiError.authRequired()
    req.user = { id: payload.sub as string, email: payload.email as string | undefined }
    next()
  } catch (e) {
    next(e instanceof ApiError ? e : ApiError.authRequired())
  }
}
```

- [ ] **Step 4: Run — expect pass**

Run: `pnpm --filter @bx/api test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/middleware/auth.ts apps/api/tests/auth.test.ts
git commit -m "feat(api): JWT verify middleware (supabase HS256)"
```

---

## Task 8: API — geo helper (jitter)

**Files:**
- Create: `apps/api/src/lib/geo.ts`
- Create: `apps/api/tests/geo.test.ts`

- [ ] **Step 1: Write the failing test**

`apps/api/tests/geo.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { jitterPoint, haversineMeters } from '../src/lib/geo.js'

describe('jitterPoint', () => {
  it('produces a point between 250m and 500m from the original', () => {
    const origin = { lat: 19.0760, lng: 72.8777 }
    for (let i = 0; i < 50; i++) {
      const out = jitterPoint(origin, 250, 500)
      const d = haversineMeters(origin, out)
      expect(d).toBeGreaterThanOrEqual(250)
      expect(d).toBeLessThanOrEqual(500)
    }
  })
})
```

- [ ] **Step 2: Run — expect fail**

Run: `pnpm --filter @bx/api test`
Expected: FAIL.

- [ ] **Step 3: Implement**

`apps/api/src/lib/geo.ts`:
```ts
export type LatLng = { lat: number; lng: number }

const R = 6371000 // earth radius in m

export function haversineMeters(a: LatLng, b: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const s = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2)
  return 2 * R * Math.asin(Math.sqrt(s))
}

export function jitterPoint(p: LatLng, minM: number, maxM: number): LatLng {
  const distance = minM + Math.random() * (maxM - minM)
  const bearing = Math.random() * 2 * Math.PI
  const lat1 = (p.lat * Math.PI) / 180
  const lng1 = (p.lng * Math.PI) / 180
  const dR = distance / R
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(bearing))
  const lng2 = lng1 + Math.atan2(
    Math.sin(bearing) * Math.sin(dR) * Math.cos(lat1),
    Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2),
  )
  return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI }
}
```

- [ ] **Step 4: Run — expect pass**

Run: `pnpm --filter @bx/api test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/geo.ts apps/api/tests/geo.test.ts
git commit -m "feat(api): geo helpers (haversine + jitter)"
```

---

## Task 9: API — Profile init route

**Files:**
- Create: `apps/api/src/schemas/profile.ts`
- Create: `apps/api/src/routes/profile.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Schemas**

`apps/api/src/schemas/profile.ts`:
```ts
import { z } from 'zod'

export const ProfileInit = z.object({
  display_name: z.string().min(1).max(60),
  city: z.string().min(1).max(80),
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
})

export const ProfilePatch = z.object({
  display_name: z.string().min(1).max(60).optional(),
  avatar_url: z.string().url().optional(),
  city: z.string().min(1).max(80).optional(),
}).strict()
```

- [ ] **Step 2: Route**

`apps/api/src/routes/profile.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { ProfileInit, ProfilePatch } from '../schemas/profile.js'
import { supabaseAdmin } from '../supabase.js'
import { jitterPoint } from '../lib/geo.js'

export const profileRouter = Router()

profileRouter.post('/init', requireUser, asyncH(async (req, res) => {
  const body = ProfileInit.parse(req.body)
  const approx = jitterPoint({ lat: body.lat, lng: body.lng }, 250, 500)
  const { data, error } = await supabaseAdmin.from('profiles').upsert({
    id: req.user!.id,
    display_name: body.display_name,
    city: body.city,
    home_point: `SRID=4326;POINT(${body.lng} ${body.lat})`,
    approx_point: `SRID=4326;POINT(${approx.lng} ${approx.lat})`,
  }, { onConflict: 'id' }).select('id, display_name, city, avatar_url, rating_avg, rating_count').single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

profileRouter.get('/me', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, display_name, city, avatar_url, rating_avg, rating_count, created_at')
    .eq('id', req.user!.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Profile not found')
  return ok(res, data)
}))

profileRouter.patch('/me', requireUser, asyncH(async (req, res) => {
  const body = ProfilePatch.parse(req.body)
  const { data, error } = await supabaseAdmin.from('profiles').update(body).eq('id', req.user!.id)
    .select('id, display_name, city, avatar_url, rating_avg, rating_count').single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

profileRouter.get('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, display_name, city, avatar_url, rating_avg, rating_count')
    .eq('id', req.params.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Profile not found')
  return ok(res, data)
}))
```

- [ ] **Step 3: Mount router**

Modify `apps/api/src/app.ts` — add inside `createApp` before `errorHandler`:
```ts
import { profileRouter } from './routes/profile.js'
// ...
app.use('/api/v1/profile', profileRouter)
```

- [ ] **Step 4: Manual smoke test**

Sign up a test user via the Supabase dashboard. Get their JWT (Settings → API
docs → Auth helpers, or sign in from the dashboard). Then:
```
curl -X POST http://localhost:8080/api/v1/profile/init \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"display_name":"Jay","city":"Mumbai","lat":19.0760,"lng":72.8777}'
```
Expected: `{ ok: true, data: { id, display_name, city, ... } }`. Verify a row
appears in `public.profiles` in the Supabase dashboard.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/schemas/profile.ts apps/api/src/routes/profile.ts apps/api/src/app.ts
git commit -m "feat(api): profile init + me + patch + public read"
```

---

## Task 10: API — Books CRUD

**Files:**
- Create: `apps/api/src/schemas/book.ts`
- Create: `apps/api/src/routes/books.ts`
- Modify: `apps/api/src/app.ts`

- [ ] **Step 1: Schemas**

`apps/api/src/schemas/book.ts`:
```ts
import { z } from 'zod'

export const BookCreate = z.object({
  title: z.string().min(1).max(200),
  author: z.string().min(1).max(120),
  genre: z.string().max(60).optional(),
  condition: z.enum(['new', 'good', 'fair', 'worn']),
  description: z.string().max(2000).optional(),
  photo_url: z.string().url().optional(),
})

export const BookPatch = BookCreate.partial().extend({
  status: z.enum(['available', 'reserved', 'swapped', 'removed']).optional(),
}).strict()

export const NearbyQuery = z.object({
  lat: z.coerce.number().gte(-90).lte(90),
  lng: z.coerce.number().gte(-180).lte(180),
  radius_km: z.coerce.number().positive().max(50).default(5),
  genre: z.string().optional(),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
})
```

- [ ] **Step 2: Routes**

`apps/api/src/routes/books.ts`:
```ts
import { Router } from 'express'
import { asyncH } from '../middleware/error.js'
import { requireUser } from '../middleware/auth.js'
import { ok, ApiError } from '../lib/response.js'
import { BookCreate, BookPatch, NearbyQuery } from '../schemas/book.js'
import { supabaseAdmin } from '../supabase.js'

export const booksRouter = Router()
const PAGE_SIZE = 20

booksRouter.post('/', requireUser, asyncH(async (req, res) => {
  const body = BookCreate.parse(req.body)
  const { data: profile, error: pErr } = await supabaseAdmin
    .from('profiles').select('approx_point').eq('id', req.user!.id).single()
  if (pErr || !profile) throw ApiError.validation('Complete onboarding first')

  // approx_point is a geography; reuse it directly
  const { data, error } = await supabaseAdmin.from('books').insert({
    owner_id: req.user!.id,
    title: body.title,
    author: body.author,
    genre: body.genre,
    condition: body.condition,
    description: body.description,
    photo_url: body.photo_url,
    location_point: profile.approx_point,
  }).select().single()
  if (error) throw ApiError.validation(error.message)
  return ok(res, data, 201)
}))

booksRouter.get('/nearby', requireUser, asyncH(async (req, res) => {
  const q = NearbyQuery.parse(req.query)
  const offset = (q.page - 1) * PAGE_SIZE
  const { data, error } = await supabaseAdmin.rpc('books_nearby', {
    p_lat: q.lat, p_lng: q.lng, p_radius_m: q.radius_km * 1000,
    p_genre: q.genre ?? null, p_q: q.q ?? null, p_limit: PAGE_SIZE, p_offset: offset,
  })
  if (error) throw ApiError.validation(error.message)
  return ok(res, { items: data, page: q.page, page_size: PAGE_SIZE })
}))

booksRouter.get('/mine', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('books').select('*').eq('owner_id', req.user!.id).order('created_at', { ascending: false })
  if (error) throw ApiError.validation(error.message)
  return ok(res, data)
}))

booksRouter.get('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('books').select('*, owner:profiles!owner_id(id, display_name, rating_avg, rating_count)')
    .eq('id', req.params.id).maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Book not found')
  return ok(res, data)
}))

booksRouter.patch('/:id', requireUser, asyncH(async (req, res) => {
  const body = BookPatch.parse(req.body)
  const { data, error } = await supabaseAdmin
    .from('books').update(body).eq('id', req.params.id).eq('owner_id', req.user!.id).select().maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Book not found or not yours')
  return ok(res, data)
}))

booksRouter.delete('/:id', requireUser, asyncH(async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('books').update({ status: 'removed' }).eq('id', req.params.id).eq('owner_id', req.user!.id).select().maybeSingle()
  if (error) throw ApiError.validation(error.message)
  if (!data) throw ApiError.notFound('Book not found or not yours')
  return ok(res, data)
}))
```

- [ ] **Step 3: Create the RPC for nearby**

Create `supabase/migrations/0003_books_nearby_rpc.sql`:
```sql
create or replace function public.books_nearby(
  p_lat double precision,
  p_lng double precision,
  p_radius_m double precision,
  p_genre text,
  p_q text,
  p_limit int,
  p_offset int
) returns table (
  id uuid, title text, author text, genre text, condition text, photo_url text,
  approx_lat double precision, approx_lng double precision,
  owner_id uuid, owner_name text, owner_rating numeric,
  distance_m double precision, created_at timestamptz
) language sql stable as $$
  select
    b.id, b.title, b.author, b.genre, b.condition, b.photo_url,
    st_y(b.location_point::geometry) as approx_lat,
    st_x(b.location_point::geometry) as approx_lng,
    p.id as owner_id, p.display_name as owner_name, p.rating_avg as owner_rating,
    st_distance(b.location_point, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) as distance_m,
    b.created_at
  from public.books b
  join public.profiles p on p.id = b.owner_id
  where b.status = 'available'
    and st_dwithin(b.location_point, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, p_radius_m)
    and (p_genre is null or b.genre = p_genre)
    and (
      p_q is null
      or b.title ilike '%' || p_q || '%'
      or b.author ilike '%' || p_q || '%'
    )
  order by distance_m asc
  limit p_limit offset p_offset;
$$;
```
Apply via Supabase dashboard SQL editor.

- [ ] **Step 4: Mount router**

Modify `apps/api/src/app.ts`:
```ts
import { booksRouter } from './routes/books.js'
// ...
app.use('/api/v1/books', booksRouter)
```

- [ ] **Step 5: Smoke test**

With a JWT and an existing profile:
```
curl -X POST http://localhost:8080/api/v1/books \
  -H "Authorization: Bearer <jwt>" -H "Content-Type: application/json" \
  -d '{"title":"Dune","author":"Herbert","condition":"good"}'

curl "http://localhost:8080/api/v1/books/nearby?lat=19.07&lng=72.87&radius_km=10" \
  -H "Authorization: Bearer <jwt>"
```
Expected: book is returned by both.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/schemas/book.ts apps/api/src/routes/books.ts apps/api/src/app.ts supabase/migrations/0003_books_nearby_rpc.sql
git commit -m "feat(api): books CRUD + nearby RPC"
```

---

## Task 11: Web — Supabase + API client

**Files:**
- Create: `apps/web/src/lib/supabase.ts`
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/types/index.ts`

- [ ] **Step 1: Types**

`apps/web/src/types/index.ts`:
```ts
export interface Profile {
  id: string
  display_name: string
  avatar_url?: string | null
  city: string
  rating_avg: number
  rating_count: number
  created_at?: string
}

export interface Book {
  id: string
  owner_id: string
  title: string
  author: string
  genre?: string | null
  condition: 'new' | 'good' | 'fair' | 'worn'
  description?: string | null
  photo_url?: string | null
  status: 'available' | 'reserved' | 'swapped' | 'removed'
  created_at: string
}

export interface NearbyBook {
  id: string
  title: string
  author: string
  genre: string | null
  condition: string
  photo_url: string | null
  approx_lat: number
  approx_lng: number
  owner_id: string
  owner_name: string
  owner_rating: number
  distance_m: number
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }
```

- [ ] **Step 2: Supabase client**

`apps/web/src/lib/supabase.ts`:
```ts
import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL!,
  import.meta.env.VITE_SUPABASE_ANON_KEY!,
)
```

- [ ] **Step 3: API client**

`apps/web/src/lib/api.ts`:
```ts
import axios, { AxiosError } from 'axios'
import { supabase } from './supabase'
import type { ApiResponse } from '../types'

export const http = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL })

http.interceptors.request.use(async (cfg) => {
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) {
    cfg.headers.Authorization = `Bearer ${session.access_token}`
  }
  return cfg
})

export async function call<T>(p: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  try {
    const r = await p
    if (!r.data.ok) throw new Error(r.data.error.message)
    return r.data.data
  } catch (e) {
    if (e instanceof AxiosError && e.response?.data?.error) {
      throw new Error(e.response.data.error.message)
    }
    throw e
  }
}
```

- [ ] **Step 4: Verify**

Run: `pnpm --filter @bx/web typecheck`
Expected: success.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/supabase.ts apps/web/src/lib/api.ts apps/web/src/types/index.ts
git commit -m "feat(web): supabase client + axios api wrapper + types"
```

---

## Task 12: Web — Auth store + Login/Signup

**Files:**
- Create: `apps/web/src/store/auth.store.ts`
- Create: `apps/web/src/routes/Login.tsx`
- Create: `apps/web/src/routes/Signup.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Auth store**

`apps/web/src/store/auth.store.ts`:
```ts
import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { http, call } from '../lib/api'
import type { Profile } from '../types'

interface AuthState {
  loading: boolean
  user: User | null
  session: Session | null
  profile: Profile | null
  init: () => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  fetchProfile: () => Promise<void>
}

export const useAuth = create<AuthState>((set, get) => ({
  loading: true,
  user: null,
  session: null,
  profile: null,
  init: async () => {
    const { data: { session } } = await supabase.auth.getSession()
    set({ session, user: session?.user ?? null })
    if (session) await get().fetchProfile()
    supabase.auth.onAuthStateChange((_e, s) => {
      set({ session: s, user: s?.user ?? null })
    })
    set({ loading: false })
  },
  signIn: async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    await get().fetchProfile()
  },
  signUp: async (email, password) => {
    const { error } = await supabase.auth.signUp({ email, password })
    if (error) throw error
  },
  signOut: async () => {
    await supabase.auth.signOut()
    set({ profile: null })
  },
  fetchProfile: async () => {
    try {
      const p = await call<Profile>(http.get('/profile/me'))
      set({ profile: p })
    } catch {
      set({ profile: null })
    }
  },
}))
```

- [ ] **Step 2: Login page**

`apps/web/src/routes/Login.tsx`:
```tsx
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../store/auth.store'

export default function Login() {
  const nav = useNavigate()
  const signIn = useAuth(s => s.signIn)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setLoading(true)
    try { await signIn(email, password); nav('/') }
    catch (e: any) { setErr(e.message) }
    finally { setLoading(false) }
  }

  return (
    <div className="max-w-sm mx-auto p-8">
      <h1 className="text-2xl font-semibold mb-6">Log in</h1>
      <form onSubmit={submit} className="space-y-3">
        <input className="w-full border rounded px-3 py-2" type="email" placeholder="Email"
               value={email} onChange={e=>setEmail(e.target.value)} required />
        <input className="w-full border rounded px-3 py-2" type="password" placeholder="Password"
               value={password} onChange={e=>setPassword(e.target.value)} required />
        {err && <p className="text-red-600 text-sm">{err}</p>}
        <button disabled={loading} className="w-full bg-black text-white py-2 rounded">
          {loading ? 'Signing in…' : 'Log in'}
        </button>
      </form>
      <p className="mt-4 text-sm">No account? <Link className="underline" to="/signup">Sign up</Link></p>
    </div>
  )
}
```

- [ ] **Step 3: Signup page**

`apps/web/src/routes/Signup.tsx`:
```tsx
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../store/auth.store'

export default function Signup() {
  const nav = useNavigate()
  const signUp = useAuth(s => s.signUp)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setMsg(''); setLoading(true)
    try {
      await signUp(email, password)
      setMsg('Check your email to confirm, then log in.')
      setTimeout(() => nav('/login'), 1500)
    } catch (e: any) { setErr(e.message) }
    finally { setLoading(false) }
  }

  return (
    <div className="max-w-sm mx-auto p-8">
      <h1 className="text-2xl font-semibold mb-6">Sign up</h1>
      <form onSubmit={submit} className="space-y-3">
        <input className="w-full border rounded px-3 py-2" type="email" placeholder="Email"
               value={email} onChange={e=>setEmail(e.target.value)} required />
        <input className="w-full border rounded px-3 py-2" type="password" placeholder="Password (min 6)"
               minLength={6} value={password} onChange={e=>setPassword(e.target.value)} required />
        {err && <p className="text-red-600 text-sm">{err}</p>}
        {msg && <p className="text-green-700 text-sm">{msg}</p>}
        <button disabled={loading} className="w-full bg-black text-white py-2 rounded">
          {loading ? 'Creating…' : 'Sign up'}
        </button>
      </form>
      <p className="mt-4 text-sm">Have an account? <Link className="underline" to="/login">Log in</Link></p>
    </div>
  )
}
```

- [ ] **Step 4: Wire up routing + auth init**

Modify `apps/web/src/App.tsx`:
```tsx
import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './store/auth.store'
import Login from './routes/Login'
import Signup from './routes/Signup'

function Guard({ children }: { children: JSX.Element }) {
  const { user, profile, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <div className="p-8">Loading…</div>
  if (!user) return <Navigate to="/login" state={{ from: loc }} />
  if (!profile) return <Navigate to="/onboarding" />
  return children
}

export default function App() {
  const init = useAuth(s => s.init)
  useEffect(() => { init() }, [init])

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/" element={<Guard><div className="p-8">Welcome</div></Guard>} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  )
}
```

- [ ] **Step 5: Smoke test**

Run web + api in two terminals. Sign up. Confirm email. Log in. Hitting `/`
should redirect to `/onboarding` (which is a TODO route that 404s — that's
fine, we add it next task).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/store/auth.store.ts apps/web/src/routes/Login.tsx apps/web/src/routes/Signup.tsx apps/web/src/App.tsx
git commit -m "feat(web): auth store + login/signup pages + routing guard"
```

---

## Task 13: Web — Onboarding (city + geolocation)

**Files:**
- Create: `apps/web/src/routes/Onboarding.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Onboarding component**

`apps/web/src/routes/Onboarding.tsx`:
```tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { http, call } from '../lib/api'
import { useAuth } from '../store/auth.store'

export default function Onboarding() {
  const nav = useNavigate()
  const fetchProfile = useAuth(s => s.fetchProfile)
  const [displayName, setDisplayName] = useState('')
  const [city, setCity] = useState('')
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)

  function locate() {
    if (!('geolocation' in navigator)) return setErr('Location not supported')
    navigator.geolocation.getCurrentPosition(
      pos => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      e => setErr(e.message),
    )
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!coords) return setErr('Please share your location first')
    setLoading(true); setErr('')
    try {
      await call(http.post('/profile/init', { display_name: displayName, city, ...coords }))
      await fetchProfile()
      nav('/')
    } catch (e: any) { setErr(e.message) }
    finally { setLoading(false) }
  }

  return (
    <div className="max-w-md mx-auto p-8 space-y-4">
      <h1 className="text-2xl font-semibold">Welcome — set up your profile</h1>
      <form onSubmit={save} className="space-y-3">
        <input className="w-full border rounded px-3 py-2" placeholder="Display name"
               value={displayName} onChange={e=>setDisplayName(e.target.value)} required />
        <input className="w-full border rounded px-3 py-2" placeholder="City"
               value={city} onChange={e=>setCity(e.target.value)} required />
        <button type="button" onClick={locate}
                className="w-full border rounded py-2">
          {coords ? `Location set (${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)})` : 'Share my location'}
        </button>
        {err && <p className="text-red-600 text-sm">{err}</p>}
        <button disabled={loading || !coords} className="w-full bg-black text-white py-2 rounded">
          {loading ? 'Saving…' : 'Finish setup'}
        </button>
      </form>
    </div>
  )
}
```

- [ ] **Step 2: Wire route**

Modify `apps/web/src/App.tsx` — add inside `<Routes>`:
```tsx
import Onboarding from './routes/Onboarding'
// inside Routes:
<Route path="/onboarding" element={
  useAuth(s => s.user) ? <Onboarding /> : <Navigate to="/login" />
} />
```

(Alternatively use a small helper component; the inline `useAuth` call inside
JSX is acceptable here but if your lint config disallows hooks-in-JSX, hoist
to a `OnboardingGate` component.)

- [ ] **Step 3: Smoke test**

Log in → redirected to `/onboarding` → share location → submit → land on `/`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/routes/Onboarding.tsx apps/web/src/App.tsx
git commit -m "feat(web): onboarding page with geolocation"
```

---

## Task 14: Web — Firebase Storage photo upload helper

**Files:**
- Create: `apps/web/src/lib/firebase.ts`
- Create: `apps/web/src/components/Books/PhotoUploader.tsx`

- [ ] **Step 1: Firebase init**

`apps/web/src/lib/firebase.ts`:
```ts
import { initializeApp } from 'firebase/app'
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage'

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
})

const storage = getStorage(app)

export async function uploadBookPhoto(file: File, ownerId: string): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Only images allowed')
  if (file.size > 5 * 1024 * 1024) throw new Error('Max 5 MB')
  const path = `books/${ownerId}/${crypto.randomUUID()}-${file.name}`
  const r = ref(storage, path)
  await uploadBytes(r, file, { contentType: file.type })
  return getDownloadURL(r)
}
```

- [ ] **Step 2: PhotoUploader component**

`apps/web/src/components/Books/PhotoUploader.tsx`:
```tsx
import { useState } from 'react'
import { uploadBookPhoto } from '../../lib/firebase'
import { useAuth } from '../../store/auth.store'

export function PhotoUploader({ onUploaded }: { onUploaded: (url: string) => void }) {
  const user = useAuth(s => s.user)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [err, setErr] = useState('')

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f || !user) return
    setBusy(true); setErr('')
    try {
      const url = await uploadBookPhoto(f, user.id)
      setPreview(url)
      onUploaded(url)
    } catch (e: any) { setErr(e.message) }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-2">
      <input type="file" accept="image/*" onChange={onFile} disabled={busy} />
      {busy && <p className="text-sm">Uploading…</p>}
      {err && <p className="text-red-600 text-sm">{err}</p>}
      {preview && <img src={preview} alt="" className="h-32 rounded border" />}
    </div>
  )
}
```

- [ ] **Step 3: Set Firebase Storage rules**

In the Firebase console → Storage → Rules:
```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /books/{userId}/{file=**} {
      allow read: if true;
      allow write: if request.auth != null
                   && request.auth.uid == userId
                   && request.resource.size < 5 * 1024 * 1024
                   && request.resource.contentType.matches('image/.*');
    }
  }
}
```

> Note: Firebase Auth and Supabase Auth are separate. For v1 we trust the
> client to upload to `books/<ownerId>/…` and validate ownership server-side
> when the URL is submitted in `POST /books`. If stricter rules are needed,
> bridge Supabase JWT → Firebase custom token in a later phase.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/firebase.ts apps/web/src/components/Books/PhotoUploader.tsx
git commit -m "feat(web): firebase storage photo upload helper"
```

---

## Task 15: Web — Add Book form

**Files:**
- Create: `apps/web/src/components/Books/BookForm.tsx`
- Create: `apps/web/src/routes/AddBook.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Form component**

`apps/web/src/components/Books/BookForm.tsx`:
```tsx
import { useState } from 'react'
import { PhotoUploader } from './PhotoUploader'

export interface BookFormValues {
  title: string
  author: string
  genre?: string
  condition: 'new' | 'good' | 'fair' | 'worn'
  description?: string
  photo_url?: string
}

export function BookForm({ onSubmit, busy }: {
  onSubmit: (v: BookFormValues) => Promise<void>
  busy: boolean
}) {
  const [v, setV] = useState<BookFormValues>({ title: '', author: '', condition: 'good' })
  const [err, setErr] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    try { await onSubmit(v) } catch (e: any) { setErr(e.message) }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <input className="w-full border rounded px-3 py-2" placeholder="Title"
             value={v.title} onChange={e => setV(s => ({...s, title: e.target.value}))} required />
      <input className="w-full border rounded px-3 py-2" placeholder="Author"
             value={v.author} onChange={e => setV(s => ({...s, author: e.target.value}))} required />
      <input className="w-full border rounded px-3 py-2" placeholder="Genre (optional)"
             value={v.genre ?? ''} onChange={e => setV(s => ({...s, genre: e.target.value}))} />
      <select className="w-full border rounded px-3 py-2"
              value={v.condition}
              onChange={e => setV(s => ({...s, condition: e.target.value as BookFormValues['condition']}))}>
        <option value="new">New</option>
        <option value="good">Good</option>
        <option value="fair">Fair</option>
        <option value="worn">Worn</option>
      </select>
      <textarea className="w-full border rounded px-3 py-2" placeholder="Description (optional)"
                value={v.description ?? ''} onChange={e => setV(s => ({...s, description: e.target.value}))} />
      <PhotoUploader onUploaded={url => setV(s => ({...s, photo_url: url}))} />
      {err && <p className="text-red-600 text-sm">{err}</p>}
      <button disabled={busy} className="bg-black text-white px-4 py-2 rounded">
        {busy ? 'Saving…' : 'List book'}
      </button>
    </form>
  )
}
```

- [ ] **Step 2: AddBook page**

`apps/web/src/routes/AddBook.tsx`:
```tsx
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookForm, type BookFormValues } from '../components/Books/BookForm'
import { http, call } from '../lib/api'
import type { Book } from '../types'

export default function AddBook() {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  async function submit(v: BookFormValues) {
    setBusy(true)
    try {
      const b = await call<Book>(http.post('/books', v))
      nav(`/books/${b.id}`)
    } finally { setBusy(false) }
  }
  return (
    <div className="max-w-md mx-auto p-8 space-y-4">
      <h1 className="text-2xl font-semibold">Add a book</h1>
      <BookForm onSubmit={submit} busy={busy} />
    </div>
  )
}
```

- [ ] **Step 3: Route**

Modify `apps/web/src/App.tsx`:
```tsx
import AddBook from './routes/AddBook'
// inside Routes:
<Route path="/add-book" element={<Guard><AddBook /></Guard>} />
```

- [ ] **Step 4: Smoke test**

Navigate to `/add-book`, fill form, upload photo, submit. Verify a row in
`public.books`. (The redirect target `/books/:id` is built in the next task.)

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/Books/BookForm.tsx apps/web/src/routes/AddBook.tsx apps/web/src/App.tsx
git commit -m "feat(web): add-book form with photo upload"
```

---

## Task 16: Web — Map + Home page (nearby books)

**Files:**
- Create: `apps/web/src/lib/maps.ts`
- Create: `apps/web/src/components/Map/MapView.tsx`
- Create: `apps/web/src/components/Books/BookCard.tsx`
- Create: `apps/web/src/store/books.store.ts`
- Create: `apps/web/src/routes/Home.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Google Maps loader**

`apps/web/src/lib/maps.ts`:
```ts
let promise: Promise<typeof google> | null = null

export function loadGoogleMaps(): Promise<typeof google> {
  if (promise) return promise
  promise = new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && (window as any).google?.maps) {
      return resolve((window as any).google)
    }
    const s = document.createElement('script')
    s.src = `https://maps.googleapis.com/maps/api/js?key=${import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY}&libraries=marker`
    s.async = true
    s.onload = () => resolve((window as any).google)
    s.onerror = reject
    document.head.appendChild(s)
  })
  return promise
}
```

- [ ] **Step 2: MapView component**

`apps/web/src/components/Map/MapView.tsx`:
```tsx
import { useEffect, useRef } from 'react'
import { loadGoogleMaps } from '../../lib/maps'
import type { NearbyBook } from '../../types'

export function MapView({
  center, books, onPinClick,
}: {
  center: { lat: number; lng: number }
  books: NearbyBook[]
  onPinClick: (b: NearbyBook) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<google.maps.Map | null>(null)
  const markersRef = useRef<google.maps.Marker[]>([])

  useEffect(() => {
    let cancelled = false
    loadGoogleMaps().then(g => {
      if (cancelled || !ref.current) return
      mapRef.current = new g.maps.Map(ref.current, { center, zoom: 13 })
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    markersRef.current.forEach(m => m.setMap(null))
    markersRef.current = books.map(b => {
      const marker = new google.maps.Marker({
        map, position: { lat: b.approx_lat, lng: b.approx_lng }, title: b.title,
      })
      marker.addListener('click', () => onPinClick(b))
      return marker
    })
  }, [books, onPinClick])

  return <div ref={ref} className="w-full h-[60vh] rounded border" />
}
```

- [ ] **Step 3: BookCard**

`apps/web/src/components/Books/BookCard.tsx`:
```tsx
import { Link } from 'react-router-dom'
import type { NearbyBook } from '../../types'

export function BookCard({ b }: { b: NearbyBook }) {
  return (
    <Link to={`/books/${b.id}`} className="flex gap-3 p-3 border rounded hover:bg-gray-50">
      {b.photo_url
        ? <img src={b.photo_url} alt="" className="w-16 h-16 object-cover rounded" />
        : <div className="w-16 h-16 bg-gray-100 rounded" />}
      <div className="flex-1 min-w-0">
        <p className="font-medium truncate">{b.title}</p>
        <p className="text-sm text-gray-600 truncate">{b.author}</p>
        <p className="text-xs text-gray-500">{(b.distance_m / 1000).toFixed(1)} km · {b.owner_name}</p>
      </div>
    </Link>
  )
}
```

- [ ] **Step 4: Books store**

`apps/web/src/store/books.store.ts`:
```ts
import { create } from 'zustand'
import { http, call } from '../lib/api'
import type { NearbyBook } from '../types'

interface BooksState {
  nearby: NearbyBook[]
  loading: boolean
  fetchNearby: (lat: number, lng: number, radiusKm: number, q?: string, genre?: string) => Promise<void>
}

export const useBooks = create<BooksState>(set => ({
  nearby: [],
  loading: false,
  fetchNearby: async (lat, lng, radiusKm, q, genre) => {
    set({ loading: true })
    try {
      const r = await call<{ items: NearbyBook[] }>(
        http.get('/books/nearby', { params: { lat, lng, radius_km: radiusKm, q, genre } }),
      )
      set({ nearby: r.items })
    } finally { set({ loading: false }) }
  },
}))
```

- [ ] **Step 5: Home page**

`apps/web/src/routes/Home.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MapView } from '../components/Map/MapView'
import { BookCard } from '../components/Books/BookCard'
import { useBooks } from '../store/books.store'

export default function Home() {
  const nav = useNavigate()
  const { nearby, loading, fetchNearby } = useBooks()
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null)
  const [q, setQ] = useState('')
  const [radius, setRadius] = useState(5)

  useEffect(() => {
    navigator.geolocation.getCurrentPosition(
      p => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setPos({ lat: 19.0760, lng: 72.8777 }), // Mumbai fallback
    )
  }, [])

  useEffect(() => {
    if (pos) fetchNearby(pos.lat, pos.lng, radius, q || undefined)
  }, [pos, radius, q, fetchNearby])

  if (!pos) return <div className="p-8">Locating…</div>

  return (
    <div className="max-w-6xl mx-auto p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="border rounded px-3 py-2 flex-1 min-w-[200px]"
               placeholder="Search title or author"
               value={q} onChange={e => setQ(e.target.value)} />
        <select className="border rounded px-3 py-2" value={radius}
                onChange={e => setRadius(Number(e.target.value))}>
          {[1,5,10,25,50].map(r => <option key={r} value={r}>{r} km</option>)}
        </select>
        <Link to="/add-book" className="bg-black text-white px-3 py-2 rounded">+ Add book</Link>
      </div>

      <MapView center={pos} books={nearby} onPinClick={b => nav(`/books/${b.id}`)} />

      <div className="grid md:grid-cols-2 gap-2 mt-4">
        {loading && <p>Loading…</p>}
        {!loading && nearby.length === 0 && <p>No books nearby.</p>}
        {nearby.map(b => <BookCard key={b.id} b={b} />)}
      </div>
    </div>
  )
}
```

- [ ] **Step 6: Route**

Modify `apps/web/src/App.tsx`:
```tsx
import Home from './routes/Home'
// replace the placeholder Welcome route:
<Route path="/" element={<Guard><Home /></Guard>} />
```

- [ ] **Step 7: Smoke test**

Run web + api. With a logged-in user and at least one book listed, hit `/`.
You should see the map, pins, and the list.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/lib/maps.ts apps/web/src/components/Map/MapView.tsx \
  apps/web/src/components/Books/BookCard.tsx apps/web/src/store/books.store.ts \
  apps/web/src/routes/Home.tsx apps/web/src/App.tsx
git commit -m "feat(web): home page with google map + nearby books list"
```

---

## Task 17: Web — Book detail + My books

**Files:**
- Create: `apps/web/src/routes/BookDetail.tsx`
- Create: `apps/web/src/routes/MyBooks.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: BookDetail**

`apps/web/src/routes/BookDetail.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { http, call } from '../lib/api'
import type { Book } from '../types'

type BookWithOwner = Book & {
  owner: { id: string; display_name: string; rating_avg: number; rating_count: number }
}

export default function BookDetail() {
  const { id } = useParams<{ id: string }>()
  const [book, setBook] = useState<BookWithOwner | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!id) return
    call<BookWithOwner>(http.get(`/books/${id}`)).then(setBook).catch(e => setErr(e.message))
  }, [id])

  if (err) return <div className="p-8 text-red-600">{err}</div>
  if (!book) return <div className="p-8">Loading…</div>

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-4">
      {book.photo_url && <img src={book.photo_url} alt="" className="w-full max-h-96 object-cover rounded" />}
      <h1 className="text-2xl font-semibold">{book.title}</h1>
      <p className="text-gray-700">{book.author}</p>
      <p className="text-sm text-gray-500">Condition: {book.condition}</p>
      {book.description && <p className="whitespace-pre-wrap">{book.description}</p>}
      <div className="border-t pt-3">
        <p className="text-sm">Offered by{' '}
          <Link to={`/profile/${book.owner.id}`} className="underline">{book.owner.display_name}</Link>{' '}
          · ★{book.owner.rating_avg.toFixed(1)} ({book.owner.rating_count})
        </p>
      </div>
      {/* Swap request button comes in Plan 2 */}
    </div>
  )
}
```

- [ ] **Step 2: MyBooks**

`apps/web/src/routes/MyBooks.tsx`:
```tsx
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { http, call } from '../lib/api'
import type { Book } from '../types'

export default function MyBooks() {
  const [books, setBooks] = useState<Book[]>([])
  useEffect(() => {
    call<Book[]>(http.get('/books/mine')).then(setBooks)
  }, [])

  return (
    <div className="max-w-2xl mx-auto p-8 space-y-3">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-semibold">My books</h1>
        <Link to="/add-book" className="bg-black text-white px-3 py-2 rounded">+ Add book</Link>
      </div>
      {books.length === 0 && <p>No books yet.</p>}
      <ul className="space-y-2">
        {books.map(b => (
          <li key={b.id} className="p-3 border rounded">
            <Link to={`/books/${b.id}`} className="font-medium underline">{b.title}</Link>
            <span className="ml-2 text-sm text-gray-600">{b.author}</span>
            <span className="ml-2 text-xs uppercase text-gray-500">{b.status}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

- [ ] **Step 3: Routes + simple Navbar**

`apps/web/src/components/Common/Navbar.tsx`:
```tsx
import { Link } from 'react-router-dom'
import { useAuth } from '../../store/auth.store'

export function Navbar() {
  const { user, profile, signOut } = useAuth()
  if (!user) return null
  return (
    <nav className="flex items-center gap-4 px-4 py-2 border-b">
      <Link to="/" className="font-semibold">BookExchange</Link>
      <Link to="/my-books">My books</Link>
      <Link to="/add-book">Add</Link>
      <span className="ml-auto text-sm">{profile?.display_name}</span>
      <button onClick={signOut} className="text-sm underline">Sign out</button>
    </nav>
  )
}
```

Modify `apps/web/src/App.tsx`:
```tsx
import BookDetail from './routes/BookDetail'
import MyBooks from './routes/MyBooks'
import { Navbar } from './components/Common/Navbar'

// wrap Routes:
return (
  <>
    <Navbar />
    <Routes>
      {/* ...existing routes... */}
      <Route path="/books/:id" element={<Guard><BookDetail /></Guard>} />
      <Route path="/my-books" element={<Guard><MyBooks /></Guard>} />
    </Routes>
  </>
)
```

- [ ] **Step 4: Smoke test**

Click a book pin or list item → land on `/books/:id` with the details. Visit
`/my-books` → see only your own books.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/routes/BookDetail.tsx apps/web/src/routes/MyBooks.tsx \
  apps/web/src/components/Common/Navbar.tsx apps/web/src/App.tsx
git commit -m "feat(web): book detail + my books + navbar"
```

---

## Task 18: API — Integration test for nearby

**Files:**
- Create: `apps/api/vitest.config.ts`
- Create: `apps/api/tests/setup.ts`
- Create: `apps/api/tests/books.int.test.ts`

This task assumes a separate Supabase test project (or schema) whose
credentials are in `.env.test`. Skip if you don't have one set up — the
manual smoke tests in earlier tasks already cover behavior.

- [ ] **Step 1: vitest config**

`apps/api/vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 15_000,
  },
})
```

- [ ] **Step 2: Test setup helper**

`apps/api/tests/setup.ts`:
```ts
import 'dotenv/config'
import { afterAll, beforeAll } from 'vitest'
import { createClient } from '@supabase/supabase-js'

export const admin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
)

beforeAll(async () => {
  // Clean test data with a known marker
  await admin.from('books').delete().ilike('title', 'TEST::%')
})

afterAll(async () => {
  await admin.from('books').delete().ilike('title', 'TEST::%')
})
```

- [ ] **Step 3: Write the failing test**

`apps/api/tests/books.int.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { admin } from './setup.js'

async function ensureUserAndToken() {
  // Use a pre-created test user; cache its access_token in env for CI.
  const token = process.env.TEST_USER_JWT
  const userId = process.env.TEST_USER_ID
  if (!token || !userId) throw new Error('Set TEST_USER_JWT and TEST_USER_ID')
  // Ensure profile exists at a known location
  await admin.from('profiles').upsert({
    id: userId,
    display_name: 'Tester',
    city: 'Mumbai',
    home_point: 'SRID=4326;POINT(72.8777 19.0760)',
    approx_point: 'SRID=4326;POINT(72.8777 19.0760)',
  })
  return { token, userId }
}

describe('books nearby', () => {
  it('lists a book within radius', async () => {
    const { token } = await ensureUserAndToken()
    const app = createApp()

    const post = await request(app).post('/api/v1/books')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'TEST::Dune', author: 'Herbert', condition: 'good' })
    expect(post.status).toBe(201)

    const near = await request(app).get('/api/v1/books/nearby?lat=19.0760&lng=72.8777&radius_km=5')
      .set('Authorization', `Bearer ${token}`)
    expect(near.status).toBe(200)
    expect(near.body.data.items.some((i: any) => i.title === 'TEST::Dune')).toBe(true)
  })
})
```

- [ ] **Step 4: Run — expect pass after env set**

Set env: `TEST_USER_JWT`, `TEST_USER_ID` (sign in via Supabase, copy
access token).
Run: `pnpm --filter @bx/api test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/api/vitest.config.ts apps/api/tests/setup.ts apps/api/tests/books.int.test.ts
git commit -m "test(api): integration test for nearby books"
```

---

## Task 19: CI — GitHub Actions

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: Workflow**

`.github/workflows/ci.yml`:
```yaml
name: CI
on:
  push: { branches: [main] }
  pull_request:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm typecheck
      - run: pnpm -r run test
        env:
          SUPABASE_URL: ${{ secrets.SUPABASE_URL }}
          SUPABASE_ANON_KEY: ${{ secrets.SUPABASE_ANON_KEY }}
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
          SUPABASE_JWT_SECRET: ${{ secrets.SUPABASE_JWT_SECRET }}
          TEST_USER_JWT: ${{ secrets.TEST_USER_JWT }}
          TEST_USER_ID: ${{ secrets.TEST_USER_ID }}
```

- [ ] **Step 2: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: typecheck + test on PR and main"
```

---

## Plan 1 — Done

At this point you have a deployable browseable MVP:
- Users sign up, complete onboarding, list books with photos.
- Anyone signed in sees nearby books on a Google Map and in a list.
- Anyone can view a book's detail and a public profile.

**Next:** Plan 2 (swap state machine + chat) and Plan 3 (reviews + wishlist +
notifications + polish).
