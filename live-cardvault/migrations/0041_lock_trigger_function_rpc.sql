-- 0041_lock_trigger_function_rpc.sql
-- Trigger-only helper: it must not be callable as a public PostgREST RPC.
-- Trigger firing remains intact; only direct client EXECUTE is revoked.
revoke all on function public.listing_photos_require_storage_object() from public, anon, authenticated;
