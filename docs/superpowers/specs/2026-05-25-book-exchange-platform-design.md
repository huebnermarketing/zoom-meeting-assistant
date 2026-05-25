# Book Exchange Platform — Design Spec

**Date:** 2026-05-25
**Status:** Draft (pending user review)

---

## 1. Overview

A web app where people nearby can list books they own and swap them with other
users. v1 supports **book-for-book swap only** (no money, no shipping, no
lending). Users meet in person to exchange. The word "decentralized" in the
original brief is treated as marketing only — this is a standard 3-tier web
app.

### Goals (v1)
- A user can sign up, set their city + location, list their books.
- A user can browse nearby books on a map and in a list, with search/filter.
- A user can request a swap (their book for another's), chat after acceptance,
  mark the swap complete, and rate the other user.
- A user can keep a wishlist and get notified when a matching book is listed
  nearby.

### Non-goals (v1)
- Shipping, lending, money, payments.
- Native mobile apps (web only; responsive).
- Multi-language, internationalization.
- Admin dashboard, moderation tooling beyond a basic report button.
- Push notifications outside the app (no email/SMS/FCM in v1).

### Target users
General public — anyone who wants to swap books with people nearby.

---

## 2. Architecture

```
[ React (Vite) SPA ]  ──HTTPS──►  [ Node + Express API ]  ──►  [ Supabase Postgres + PostGIS ]
        │                                  │
        │                                  ├─► Firebase Storage (book photos)
        │                                  ├─► Google Maps Geocoding (server side)
        │                                  └─► Socket.IO (chat + live events)
        │
        └──► Google Maps JS SDK (map render in browser)
```

### Stack

| Layer       | Tech                                            |
|-------------|-------------------------------------------------|
| Frontend    | React 18 + Vite + TypeScript + Tailwind         |
| State       | Zustand                                         |
| Routing     | React Router                                    |
| HTTP client | Axios                                           |
| Realtime    | Socket.IO client                                |
| Maps (UI)   | Google Maps JavaScript SDK                      |
| Backend     | Node 20 + Express + TypeScript                  |
| Validation  | Zod                                             |
| Realtime    | Socket.IO server                                |
| DB          | Supabase Postgres + PostGIS extension           |
| Auth        | Supabase Auth (email + password)                |
| Storage     | Firebase Storage (book photos)                  |
| Maps (API)  | Google Maps Geocoding REST API (server side)    |
| Logging     | pino (backend)                                  |
| Errors      | Sentry (frontend + backend)                     |
| Hosting     | Frontend → Vercel · Backend → Render/Railway    |

### Notes on key choices
- **Supabase + PostGIS** chosen over Mongo for first-class geospatial queries
  (`ST_DWithin`) and built-in Auth + RLS.
- **Firebase Storage** for photos — simple JS SDK, generous free tier; bucket
  lives in GCP under the hood.
- **Google Maps JS SDK** in the browser for the map UI; **Geocoding REST API**
  on the backend for address→coords. Composio's Google Maps MCP is **not**
  used at runtime (it's an AI-agent tool, not a production SDK); it may be
  used as a dev aid only.
- **Socket.IO** chosen over Supabase Realtime because chat + presence + room
  semantics are cleaner with rooms (`swap:<id>`) and the backend already
  exists for REST.

---

## 3. Data Model (Postgres + PostGIS)

Tables live in the `public` schema. `auth.users` is managed by Supabase Auth.

```sql
-- Extends auth.users
profiles
  id              uuid PK  (= auth.users.id)
  display_name    text     NOT NULL
  avatar_url      text
  city            text     NOT NULL
  home_point      geography(Point, 4326) NOT NULL  -- exact, never exposed
  approx_point    geography(Point, 4326) NOT NULL  -- jittered ~500m
  rating_avg      numeric(2,1) NOT NULL default 0
  rating_count    int          NOT NULL default 0
  created_at      timestamptz  NOT NULL default now()

books
  id              uuid PK default gen_random_uuid()
  owner_id        uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
  title           text NOT NULL
  author          text NOT NULL
  genre           text
  condition       text NOT NULL CHECK (condition IN ('new','good','fair','worn'))
  description     text
  photo_url       text
  status          text NOT NULL CHECK (status IN ('available','reserved','swapped','removed'))
                       default 'available'
  location_point  geography(Point, 4326) NOT NULL   -- copied from owner.approx_point
  created_at      timestamptz NOT NULL default now()

CREATE INDEX books_location_gix ON books USING GIST (location_point);
CREATE INDEX books_status_genre_idx ON books (status, genre);

wishlist
  user_id    uuid REFERENCES profiles(id) ON DELETE CASCADE
  book_key   text NOT NULL                   -- normalized "title|author" lowercased
  created_at timestamptz NOT NULL default now()
  PRIMARY KEY (user_id, book_key)

swap_requests
  id              uuid PK default gen_random_uuid()
  requester_id    uuid NOT NULL REFERENCES profiles(id)
  owner_id        uuid NOT NULL REFERENCES profiles(id)
  offered_book_id uuid NOT NULL REFERENCES books(id)
  wanted_book_id  uuid NOT NULL REFERENCES books(id)
  status          text NOT NULL CHECK (status IN
                    ('pending','accepted','declined','cancelled','completed'))
                    default 'pending'
  requester_confirmed_complete boolean default false
  owner_confirmed_complete     boolean default false
  created_at      timestamptz NOT NULL default now()
  decided_at      timestamptz

messages
  id              uuid PK default gen_random_uuid()
  swap_id         uuid NOT NULL REFERENCES swap_requests(id) ON DELETE CASCADE
  sender_id       uuid NOT NULL REFERENCES profiles(id)
  body            text NOT NULL
  created_at      timestamptz NOT NULL default now()

CREATE INDEX messages_swap_time_idx ON messages (swap_id, created_at);

reviews
  id              uuid PK default gen_random_uuid()
  swap_id         uuid NOT NULL REFERENCES swap_requests(id)
  reviewer_id     uuid NOT NULL REFERENCES profiles(id)
  reviewee_id     uuid NOT NULL REFERENCES profiles(id)
  stars           int  NOT NULL CHECK (stars BETWEEN 1 AND 5)
  comment         text
  created_at      timestamptz NOT NULL default now()
  UNIQUE (swap_id, reviewer_id)

notifications
  id         uuid PK default gen_random_uuid()
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE
  type       text NOT NULL  -- 'wishlist_match' | 'swap_request' | 'swap_accepted' | ...
  payload    jsonb NOT NULL
  read_at    timestamptz
  created_at timestamptz NOT NULL default now()
```

### Row-Level Security (RLS)
- `profiles`: read public columns for all; update only own row.
- `books`: read where `status='available'` for all; insert/update/delete only
  where `owner_id = auth.uid()`.
- `wishlist`, `notifications`: read/write only own rows.
- `swap_requests`: read where `requester_id = auth.uid() OR owner_id = auth.uid()`;
  insert where `requester_id = auth.uid()`; updates gated by the swap state
  machine (see §4.4).
- `messages`: read/insert where the user is part of the parent swap and
  `swap.status = 'accepted'`.
- `reviews`: read all; insert where the user is part of the swap and the swap
  is `completed`.

### Privacy
- `home_point` is **never** selected by the API layer. Only `approx_point` is
  used to populate `books.location_point`.
- Approximate point is computed by jittering the exact point by a random
  offset within 250–500 m at profile init.

---

## 4. Key Flows

### 4.1 Signup & onboarding
1. User signs up via Supabase Auth (email + password).
2. On first login, frontend routes to `/onboarding`.
3. User enters city; browser prompts for geolocation.
4. Frontend → `POST /profile/init` with `{ city, lat, lng }`.
5. Backend jitters the point, writes `profiles` row, returns profile.

### 4.2 Add a book
1. User opens `/add-book`, fills form, picks photo.
2. Frontend uploads photo to Firebase Storage; receives public URL.
3. Frontend → `POST /books` with metadata + `photo_url`.
4. Backend copies `owner.approx_point` to `books.location_point`.
5. Trigger fires to check wishlist matches; matching users get a notification.

### 4.3 Browse nearby
1. Frontend gets user location (or falls back to city centroid).
2. Frontend → `GET /books/nearby?lat&lng&radius_km&genre&q&page`.
3. Backend runs `ST_DWithin(location_point, point(:lng,:lat), :radius_m)`
   filtered by `status='available'` and optional `genre` / `q` (ILIKE on title
   + author).
4. Returns list with `approx_lat`, `approx_lng`, owner display name + rating.
5. Frontend renders pins on Google Map + scrollable list view (synced).

### 4.4 Swap state machine

```
                ┌──────────┐    accept    ┌──────────┐  both complete  ┌────────────┐
   create  ──►  │ pending  │ ───────────► │ accepted │ ──────────────► │ completed  │
                └────┬─────┘              └────┬─────┘                 └────────────┘
                     │ decline                 │
                     ▼                         │
                ┌──────────┐                   │
                │ declined │                   │
                └──────────┘                   │
                     ▲                         │
                     │ cancel (requester)      │
                ┌────┴─────┐                   │
                │cancelled │ ◄─────────────────┘  (either party before completion)
                └──────────┘
```

- On `accepted`: both books → `status='reserved'`; chat unlocks.
- On `completed`: both books → `status='swapped'`; review forms shown to both.
- On `declined`/`cancelled`: books returned to `status='available'`.

### 4.5 Chat & meetup
- Socket.IO room `swap:<id>` is joinable only by the two participants when
  `swap.status = 'accepted'`.
- Messages persisted to DB; also broadcast in real time.
- Users coordinate time + place in chat. No structured meetup data in v1.

### 4.6 Review
- After `completed`, each side has 14 days to submit one review.
- Backend recomputes `profiles.rating_avg` / `rating_count` on insert.

### 4.7 Wishlist match
- DB trigger on `INSERT INTO books` checks for matching `wishlist.book_key`
  rows within the same approximate area (`ST_DWithin`, e.g. 10 km).
- Inserts a `notifications` row of type `wishlist_match`.
- Pushed to user via Socket.IO if connected; otherwise visible on next load.

---

## 5. API (REST + Socket.IO)

Base path: `/api/v1`. All non-auth routes require `Authorization: Bearer
<supabase_jwt>`. The backend verifies the JWT against Supabase's JWKS.

### REST

```
PROFILE
  POST   /profile/init           { city, lat, lng }
  GET    /profile/me
  PATCH  /profile/me             { display_name?, avatar_url?, city? }
  GET    /profile/:id            (public fields only)

BOOKS
  POST   /books                  { title, author, genre?, condition, description?, photo_url? }
  GET    /books/nearby           ?lat&lng&radius_km&genre&q&page
  GET    /books/:id
  PATCH  /books/:id              (owner only)
  DELETE /books/:id              (owner only — soft delete → status='removed')
  GET    /books/mine

WISHLIST
  GET    /wishlist
  POST   /wishlist               { title, author }
  DELETE /wishlist/:book_key

SWAPS
  POST   /swaps                  { wanted_book_id, offered_book_id }
  GET    /swaps                  ?role=requester|owner&status=pending|accepted|completed
  GET    /swaps/:id
  POST   /swaps/:id/accept       (owner only)
  POST   /swaps/:id/decline      (owner only)
  POST   /swaps/:id/cancel       (requester only, while pending)
  POST   /swaps/:id/complete     (either party; needs both confirms)

MESSAGES                          (only when swap.status = 'accepted')
  GET    /swaps/:id/messages     ?before&limit
  POST   /swaps/:id/messages     { body }

REVIEWS
  POST   /reviews                { swap_id, stars, comment? }
  GET    /reviews/user/:id

NOTIFICATIONS
  GET    /notifications
  POST   /notifications/:id/read
```

### Response envelope

```json
{ "ok": true,  "data": { ... } }
{ "ok": false, "error": { "code": "NOT_FOUND", "message": "..." } }
```

### Socket.IO

```
client → server
  join_swap        { swap_id }
  send_message     { swap_id, body }
  typing           { swap_id }

server → client
  message          { ...message }
  swap_update      { swap_id, status }
  notification     { ...notification }
```

---

## 6. Frontend Structure

```
src/
├── main.tsx
├── App.tsx                     ← routes
├── lib/
│   ├── api.ts                  ← Axios; attaches Supabase JWT
│   ├── supabase.ts             ← Supabase client (auth only)
│   ├── firebase.ts             ← Firebase Storage client
│   ├── socket.ts               ← Socket.IO client
│   └── maps.ts                 ← Google Maps loader + helpers
├── store/
│   ├── auth.store.ts
│   ├── books.store.ts
│   ├── swaps.store.ts
│   └── ui.store.ts
├── routes/
│   ├── Login.tsx
│   ├── Signup.tsx
│   ├── Onboarding.tsx
│   ├── Home.tsx                ← map + list of nearby books
│   ├── BookDetail.tsx
│   ├── AddBook.tsx
│   ├── MyBooks.tsx
│   ├── Wishlist.tsx
│   ├── Swaps.tsx               ← tabs: pending / active / done
│   ├── SwapDetail.tsx          ← chat + complete + review
│   └── Profile.tsx
├── components/
│   ├── Map/MapView.tsx
│   ├── Map/BookPin.tsx
│   ├── Books/BookCard.tsx
│   ├── Books/BookForm.tsx
│   ├── Books/PhotoUploader.tsx
│   ├── Swap/SwapRequestModal.tsx
│   ├── Swap/ChatPanel.tsx
│   ├── Swap/CompleteSwapDialog.tsx
│   ├── Reviews/ReviewForm.tsx
│   ├── Reviews/ReviewList.tsx
│   ├── Common/StarRating.tsx
│   ├── Common/Navbar.tsx
│   └── Common/Toast.tsx
├── hooks/
│   ├── useAuth.ts
│   ├── useGeoLocation.ts
│   ├── useNearbyBooks.ts
│   ├── useSwap.ts
│   └── useSocket.ts
└── types/index.ts
```

### Routing guards
- No session → `/login`.
- Session but no `profiles` row → `/onboarding`.
- Otherwise → app.

---

## 7. Error Handling, Security, Testing

### Error handling
- Backend: all routes use an async wrapper that converts thrown errors into
  `{ ok:false, error:{ code, message } }` responses with proper HTTP status.
- Error codes: `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`,
  `CONFLICT`, `RATE_LIMITED`, `INTERNAL`.
- All POST/PATCH bodies validated with Zod.
- Frontend: Axios interceptor maps codes to toasts; on `AUTH_REQUIRED` forces
  re-login.
- Socket.IO: client auto-reconnects with backoff; unsent messages queued
  locally.
- Backend logs via pino (JSON). Tokens/emails masked. No secrets in logs.

### Security
- Supabase RLS on every table; backend never bypasses RLS except where it
  must (using the service role key for trusted operations).
- Backend uses the Supabase **service role** key only server-side. Frontend
  uses only the anon key.
- JWT verified via JWKS on every request.
- Photo upload: short-lived Firebase token; size ≤ 5 MB; MIME must start with
  `image/`.
- Rate limits (express-rate-limit):
  - 60 req/min per IP global
  - 10 swap requests/hour per user
  - 30 messages/min per swap
- CORS locked to the frontend origin.
- HTTPS only. Helmet headers on Express.
- Exact `home_point` never leaves the DB.

### Testing
- **Backend**
  - Unit (Vitest): validators, geo helpers, swap state machine.
  - Integration (Supertest) against a test Supabase schema (PostGIS enabled).
  - Cover: auth gate, RLS, nearby query, swap accept/decline/complete, review
    uniqueness, wishlist trigger.
- **Frontend**
  - Unit (Vitest + RTL): BookCard, SwapRequestModal, ChatPanel, ReviewForm.
  - E2E (Playwright): signup → add book → search → request swap → chat →
    complete → review.
- **CI**: GitHub Actions runs typecheck + lint + unit + integration on every
  PR. E2E runs on main branch.

### Observability (v1, light)
- `/healthz` endpoint on backend.
- Sentry on frontend and backend (free tier).

---

## 8. Out of Scope (v1)

- Shipping / lending / monetary payments.
- Native mobile apps.
- CRM, email, SMS, FCM push notifications.
- Admin console; moderation beyond a simple "Report" button (added in v1.1).
- Multi-language / i18n.
- Group / club features.

---

## 9. Open Questions

- What radius default for "nearby"? Proposed: 5 km, user-adjustable up to 25 km.
- Hard-cap of active listings per user? Proposed: 50.
- Should we allow a user to ask for a swap without offering one (i.e.
  "interested")? Proposed: no in v1; swap requires a concrete offer.
