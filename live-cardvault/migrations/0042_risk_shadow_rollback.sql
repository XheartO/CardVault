-- Rollback 0042 (risk shadow mode). Emergency kill-switch without
-- rollback: revoke execute on record_risk_signals from authenticated
-- (client reports fail silently; app unaffected).
-- Full rollback drops all shadow tables including the pepper, so
-- previously hashed signals become unmatchable by design.
drop function if exists public.founder_risk_shadow_overview(integer);
drop function if exists public.record_risk_signals(text, text, text);
drop function if exists public.risk_normalize_email(text);
drop function if exists public.risk_shadow_score(text[], boolean);
drop function if exists public.risk_signal_weight(text);
drop function if exists public.risk_hash(text, text);
drop table if exists public.risk_allowlist;
drop table if exists public.risk_observations;
drop table if exists public.account_risk_signals;
drop table if exists public.risk_signals;
drop table if exists public.risk_config;
