-- Rollback 0041. Emergency kill-switches without rollback:
--   update public.scan_exemplars set status='deactivated'
--     where status='active' and polarity='negative';
--   delete from public.scan_calibration; -- worker falls back to 0.85
-- Full rollback: re-apply the match_cards section of
-- 0040_scanner_learning.sql (drop function first; return type differs),
-- re-apply 0040's record_scan_feedback / scan_exemplar_evaluate /
-- complete_exemplar / founder stats+list, then:
drop function if exists public.founder_scan_calibration_refresh();
drop function if exists public.get_scan_calibration();
drop function if exists public.scan_calibration_refresh();
drop table if exists public.scan_calibration;
delete from public.scan_exemplars where polarity='negative';
drop index if exists public.scan_exemplars_negative_idx;
drop index if exists public.scan_exemplars_session_card_polarity_idx;
create unique index if not exists scan_exemplars_session_card_idx
  on public.scan_exemplars (scan_session_id, card_id);
alter table public.scan_exemplars
  drop column if exists chosen_card_id,
  drop column if exists polarity;
