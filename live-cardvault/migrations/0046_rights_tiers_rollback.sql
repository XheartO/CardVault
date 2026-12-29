-- 0046_rights_tiers_rollback.sql — undo 0046_rights_tiers.sql
-- Drops rights columns/tables/functions added by 0046. Catalog rows,
-- embeddings, storage objects, and worker RPC grants are untouched.
-- Audit-log rows written by founder_rights_set_kill_switch remain.

select cron.unschedule('rights-backfill-0046')
 where exists (select 1 from cron.job where jobname = 'rights-backfill-0046');
drop function if exists public.rights_backfill_batch(integer);
drop function if exists public.founder_rights_set_kill_switch(text,text,boolean,text);
drop function if exists public.founder_rights_overview();
drop function if exists public.rights_display_allowed(text,text,text,text,text);
drop function if exists public.rights_classify(text,text,text,text);
drop table if exists public.rights_kill_switches;
drop table if exists public.rights_monetization_policy;

drop index if exists public.card_images_source_name_idx;
drop index if exists public.card_images_rights_tier_idx;

alter table public.card_images
  drop constraint if exists card_images_max_display_px_check,
  drop constraint if exists card_images_takedown_status_check,
  drop constraint if exists card_images_display_scope_check,
  drop constraint if exists card_images_rights_tier_check;

alter table public.card_images
  drop column if exists checksum,
  drop column if exists rights_reviewed_by,
  drop column if exists rights_reviewed_at,
  drop column if exists takedown_status,
  drop column if exists max_display_px,
  drop column if exists display_scope,
  drop column if exists attribution_text,
  drop column if exists source_url,
  drop column if exists source_name,
  drop column if exists rights_basis,
  drop column if exists rights_tier;
