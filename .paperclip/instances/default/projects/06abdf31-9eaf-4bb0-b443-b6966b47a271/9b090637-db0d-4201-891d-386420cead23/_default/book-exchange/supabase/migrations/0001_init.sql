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
