-- messages: chat messages within an accepted swap request
create table public.messages (
  id         uuid        primary key default gen_random_uuid(),
  swap_id    uuid        not null references public.swap_requests(id) on delete cascade,
  sender_id  uuid        not null references public.profiles(id) on delete cascade,
  body       text        not null check (char_length(body) <= 2000),
  created_at timestamptz not null default now()  -- DB server time, never client time
);

create index messages_swap_created_idx on public.messages (swap_id, created_at);

alter table public.messages enable row level security;

-- only participants of an accepted swap can read its messages
create policy messages_read_participants on public.messages
  for select using (
    exists (
      select 1 from public.swap_requests sr
      where sr.id = swap_id
        and (sr.requester_id = auth.uid() or sr.owner_id = auth.uid())
        and sr.status = 'accepted'
    )
  );
