-- 0042_profiles_column_privileges.sql
-- Public profile reads intentionally expose collector-facing fields only.
-- Keep moderation/admission internals available to server-side admin RPCs,
-- but remove direct client SELECT/INSERT/UPDATE access to those columns.

revoke all on table public.profiles from public, anon, authenticated;

grant select (
  id,
  username,
  display_name,
  avatar_url,
  cover_url,
  created_at,
  collection_public,
  is_founder,
  founder_since,
  is_og,
  og_since,
  is_beta_tester,
  beta_joined_at
) on table public.profiles to authenticated;

grant insert (
  id,
  username,
  display_name,
  avatar_url,
  cover_url,
  collection_public
) on table public.profiles to authenticated;

grant update (
  username,
  display_name,
  avatar_url,
  cover_url,
  collection_public
) on table public.profiles to authenticated;

grant delete on table public.profiles to authenticated;
