-- swap_requests: tracks book exchange requests between users
create table public.swap_requests (
  id               uuid        primary key default gen_random_uuid(),
  requester_id     uuid        not null references public.profiles(id) on delete cascade,
  owner_id         uuid        not null references public.profiles(id) on delete cascade,
  offered_book_id  uuid        not null references public.books(id) on delete cascade,
  wanted_book_id   uuid        not null references public.books(id) on delete cascade,
  status           text        not null default 'pending'
    check (status in ('pending','accepted','declined','cancelled','completed')),
  requester_confirmed bool     not null default false,
  owner_confirmed     bool     not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index swap_requests_requester_status_idx on public.swap_requests (requester_id, status);
create index swap_requests_owner_status_idx     on public.swap_requests (owner_id, status);

alter table public.swap_requests enable row level security;

-- allow participants to read their own swaps (service role bypasses this for mutations)
create policy swap_requests_read_own on public.swap_requests
  for select using (requester_id = auth.uid() or owner_id = auth.uid());
