-- Revoke column-level SELECT on precise and approximate geolocation columns from
-- the anon and authenticated Postgres roles. The profiles_read_all RLS policy
-- grants full row access but column-level privileges take precedence, so direct
-- Supabase client queries (anon/authenticated key) will receive a permission
-- error when requesting these columns. The service_role key bypasses CLS and
-- continues to work for the API server (supabaseAdmin).
REVOKE SELECT (home_point, approx_point) ON public.profiles FROM anon, authenticated;
