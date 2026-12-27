-- Rollback 0040 scanner learning. Re-apply migrations/0036_match_cards_unscoped_fastpath.sql
-- FIRST to restore match_cards without exemplars, then run this.
drop function if exists public.founder_exemplar_list(text,integer);
drop function if exists public.founder_exemplar_set_status(uuid,boolean);
drop function if exists public.founder_scanner_learning_stats();
drop function if exists public.fail_exemplar(uuid,text);
drop function if exists public.complete_exemplar(uuid,extensions.vector,text);
drop function if exists public.claim_next_exemplar();
drop function if exists public.scan_exemplar_evaluate(uuid);
drop function if exists public.scan_learning_member(uuid);
drop table if exists public.scan_exemplars;
drop index if exists public.scan_feedback_idempotent_idx;
alter table public.scan_feedback
  drop column if exists predicted_card_id,
  drop column if exists predicted_confidence,
  drop column if exists top3,
  drop column if exists category,
  drop column if exists ocr_text,
  drop column if exists photo_url;
-- record_scan_feedback: re-apply the 0016 definition to restore v1.
-- Emergency kill-switch without rollback: deactivate all exemplars:
--   update public.scan_exemplars set status='deactivated' where status='active';
