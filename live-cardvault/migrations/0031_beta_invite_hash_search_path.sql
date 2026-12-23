-- 0031: pin beta_invite_hash search_path (security advisor mutable search_path).
-- Body uses only pg_catalog functions (encode/sha256/convert_to/lower/trim/coalesce).
alter function public.beta_invite_hash(text) set search_path = public, pg_temp;
