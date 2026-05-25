-- notifications: in-app alerts for swap updates and wishlist matches
create table public.notifications (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  kind       text        not null check (kind in ('swap_update','wishlist_match')),
  payload    jsonb       not null default '{}',
  read       bool        not null default false,
  created_at timestamptz not null default now()
);

create index notifications_user_read_created_idx
  on public.notifications (user_id, read, created_at);

alter table public.notifications enable row level security;

-- users can only read their own notifications
create policy notifications_own on public.notifications
  for select using (user_id = auth.uid());
