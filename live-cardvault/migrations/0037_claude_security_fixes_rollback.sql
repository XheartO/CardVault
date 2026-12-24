-- Rollback for 0037 (manual, only if a fix breaks production).
-- Restores: 0029 submit/complete, 0022 request, 0032 guard.
-- Drops listing-photo trigger + member helper. Reaped stale jobs stay
-- failed (they were stuck; re-request creates a fresh job).
-- To roll back: run 0022_price_lookup_queue.sql request section,
-- 0029_price_sale_type_fix.sql, 0032 guard section, then:
begin;
drop trigger if exists listing_photos_require_storage_object on public.listing_photos;
drop function if exists public.listing_photos_require_storage_object();
drop function if exists public.require_price_lookup_member();
commit;
