-- 0040_launch_query_hardening.sql
-- Safe query-planner improvements from the 2026-12-25/26 launch audit.
-- No access semantics change: auth.uid() is evaluated once per statement
-- instead of repeatedly per candidate row. Remove one exact duplicate index.

alter policy listing_photos_select on public.listing_photos
  using (
    exists (
      select 1
      from public.listings l
      where l.id = listing_photos.listing_id
        and (
          l.status = any (array['active'::text, 'reserved'::text, 'sold'::text])
          or l.seller_id = (select auth.uid())
        )
    )
  );

alter policy listings_select on public.listings
  using (
    status = any (array['active'::text, 'reserved'::text, 'sold'::text])
    or seller_id = (select auth.uid())
  );

alter policy marketplace_notifications_select_own on public.marketplace_notifications
  using (user_id = (select auth.uid()));

alter policy offers_select_participant on public.marketplace_offers
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

alter policy marketplace_reports_select_own on public.marketplace_reports
  using (reporter_id = (select auth.uid()));

alter policy marketplace_tx_select_participant on public.marketplace_transactions
  using (buyer_id = (select auth.uid()) or seller_id = (select auth.uid()));

alter policy price_lookup_jobs_select_own on public.price_lookup_jobs
  using (requested_by = (select auth.uid()));

alter policy user_follows_select_participant on public.user_follows
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));

alter function public.founder_admin_reason(text) set search_path = '';

drop index if exists public.idx_cards_subject_name_trgm;
