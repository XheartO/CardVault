-- 0030_cardsight_usage.sql — CardSight monthly call counter + pause guard (Dec 22, 2026)
-- CardSight free tier = 750 calls/month. The cardsight-price-lookup Edge
-- Function reserves calls here BEFORE each API call and stops at 90%
-- (p_pause_at, default 675) so one busy beta day cannot burn the month.
-- Only the service role can bump; only founders can read the meter.
-- Additive + idempotent. No grants to anon.

create table if not exists public.cardsight_usage (
  month date primary key,                       -- first day of the UTC month
  calls int not null default 0 check (calls >= 0),
  updated_at timestamptz not null default now()
);
alter table public.cardsight_usage enable row level security;   -- no policies: RPC-only
revoke all on table public.cardsight_usage from anon, authenticated;

create or replace function public.bump_cardsight_usage(
  p_calls int default 1,
  p_pause_at int default 675
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_calls int;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role only' using errcode = '42501';
  end if;
  if p_calls is null or p_calls < 1 or p_calls > 10 then
    raise exception 'p_calls must be 1-10';
  end if;
  insert into public.cardsight_usage (month, calls) values (v_month, 0)
    on conflict (month) do nothing;
  update public.cardsight_usage
     set calls = calls + p_calls, updated_at = now()
   where month = v_month and calls + p_calls <= p_pause_at
  returning calls into v_calls;
  if not found then
    select calls into v_calls from public.cardsight_usage where month = v_month;
    return jsonb_build_object('allowed', false, 'calls', v_calls, 'pause_at', p_pause_at);
  end if;
  return jsonb_build_object('allowed', true, 'calls', v_calls, 'pause_at', p_pause_at);
end $$;

create or replace function public.get_cardsight_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and is_founder is true
  ) then
    raise exception 'founder only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'month', v_month,
    'calls', coalesce((select calls from public.cardsight_usage where month = v_month), 0));
end $$;

revoke all on function public.bump_cardsight_usage(int, int) from public, anon, authenticated;
grant execute on function public.bump_cardsight_usage(int, int) to service_role;
revoke all on function public.get_cardsight_usage() from public, anon;
grant execute on function public.get_cardsight_usage() to authenticated;

comment on table public.cardsight_usage is
  'Monthly CardSight API call counter (0030). Edge Function reserves calls; pauses at 90% of the free tier.';
