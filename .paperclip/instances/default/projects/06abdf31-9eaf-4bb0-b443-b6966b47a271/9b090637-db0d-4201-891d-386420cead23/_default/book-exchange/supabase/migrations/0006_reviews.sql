-- reviews: post-swap ratings left by one participant for the other
create table public.reviews (
  id           uuid      primary key default gen_random_uuid(),
  swap_id      uuid      not null references public.swap_requests(id) on delete cascade,
  reviewer_id  uuid      not null references public.profiles(id) on delete cascade,
  reviewee_id  uuid      not null references public.profiles(id) on delete cascade,
  stars        smallint  not null check (stars >= 1 and stars <= 5),
  comment      text,
  created_at   timestamptz not null default now(),
  unique (swap_id, reviewer_id)
);

alter table public.reviews enable row level security;

-- reviews are publicly readable
create policy reviews_read_all on public.reviews
  for select using (true);

-- trigger: recompute rating_avg and rating_count on profiles after each new review
create or replace function update_rating_on_review()
returns trigger language plpgsql security definer as $$
begin
  update public.profiles
  set
    rating_count = (
      select count(*)
      from public.reviews
      where reviewee_id = NEW.reviewee_id
    ),
    rating_avg = (
      select round(avg(stars)::numeric, 1)
      from public.reviews
      where reviewee_id = NEW.reviewee_id
    )
  where id = NEW.reviewee_id;
  return NEW;
end;
$$;

create trigger trg_rating_on_review
  after insert on public.reviews
  for each row execute function update_rating_on_review();
