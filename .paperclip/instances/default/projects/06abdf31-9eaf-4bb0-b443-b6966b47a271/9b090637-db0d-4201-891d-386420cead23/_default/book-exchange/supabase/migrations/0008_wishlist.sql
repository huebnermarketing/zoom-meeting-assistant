-- wishlist: books a user is looking for
create table public.wishlist (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null references public.profiles(id) on delete cascade,
  title      text        not null,
  author     text        not null,
  created_at timestamptz not null default now()
);

create index wishlist_user_idx on public.wishlist (user_id);

alter table public.wishlist enable row level security;

create policy wishlist_own on public.wishlist
  for select using (user_id = auth.uid());

create policy wishlist_insert_own on public.wishlist
  for insert with check (user_id = auth.uid());

create policy wishlist_delete_own on public.wishlist
  for delete using (user_id = auth.uid());

-- trigger function: when a new book is listed, notify wishlist users whose
-- title or author matches and who are within 10 km of the book's location
create or replace function notify_wishlist_matches()
returns trigger language plpgsql security definer as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select
    w.user_id,
    'wishlist_match',
    jsonb_build_object(
      'book_id', NEW.id,
      'title',   NEW.title,
      'author',  NEW.author
    )
  from public.wishlist w
  where
    w.user_id != NEW.owner_id
    and (
      lower(w.title)  = lower(NEW.title)
      or lower(w.author) = lower(NEW.author)
    )
    and ST_DWithin(
      NEW.location_point::geography,
      (select approx_point from public.profiles where id = w.user_id),
      10000  -- 10 km radius in metres
    );
  return NEW;
end;
$$;

create trigger trg_wishlist_match
  after insert on public.books
  for each row execute function notify_wishlist_matches();
