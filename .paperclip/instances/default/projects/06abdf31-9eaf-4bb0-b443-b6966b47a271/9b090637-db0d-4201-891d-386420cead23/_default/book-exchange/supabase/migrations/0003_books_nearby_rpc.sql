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
