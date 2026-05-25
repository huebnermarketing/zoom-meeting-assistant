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
