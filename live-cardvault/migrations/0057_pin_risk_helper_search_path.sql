-- 0057: pin search_path on internal risk-scoring helpers.
-- These helpers are not executable by anon/authenticated; this is defense-in-depth.

alter function public.risk_signal_weight(text) set search_path = public, pg_temp;
alter function public.risk_normalize_email(text) set search_path = public, pg_temp;
alter function public.risk_shadow_score(text[], boolean) set search_path = public, pg_temp;
