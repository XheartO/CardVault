-- 0015_price_history.sql — daily price-history snapshots (applied Dec 16, 2026 after uuid verification)
--
-- Purpose: one honest price point per card/variant per day (raw and graded),
-- feeding price alerts (feature 1) and the collection value graph (feature 6).
-- Snapshots compound in value the earlier they start, so this is additive and
-- safe to land before the UI that reads it.
--
-- Coordinator decisions before applying:
--   1. Verify id types: this assumes cards.id and card_variants.id are bigint
--      (the client joins ids unquoted in PostgREST in-lists). Adjust if not.
--   2. Verify price_observations.variant_id exists (migration 0014 era). If
--      it does not, drop variant_id from the snapshot SELECT below.
--   3. Decide the scheduler: pg_cron (sketch at the bottom) vs an external
--      worker calling snapshot_price_history() with the service role.
--   4. Retention: keep forever (one row/card/day is small) vs prune > 2 years.
--
-- Security posture mirrors the scan-worker lockdown: clients can READ price
-- history (it is public market data, like price_observations) but can never
-- write it. The snapshot function is SECURITY DEFINER with EXECUTE revoked
-- from public/anon/authenticated — only the service role / scheduler runs it.
-- NEVER grant INSERT/UPDATE/DELETE on price_history to anon or authenticated.

begin;

create table if not exists public.price_history (
  id            bigint generated always as identity primary key,
  card_id       uuid not null references public.cards (id) on delete cascade,
  -- Null = default/pre-0014 variant (headline price for the card identity).
  variant_id    uuid references public.card_variants (id) on delete cascade,
  condition_kind text not null check (condition_kind in ('raw', 'graded')),
  grade_company text,
  grade         text,
  price         numeric(12, 2) not null check (price >= 0),
  currency      text not null default 'USD',
  -- Where the point came from, e.g. 'price_observations:latest'.
  source        text not null default 'price_observations:latest',
  -- How many observations backed this point (1 = a single sale; be honest).
  sample_count  integer not null default 1 check (sample_count >= 0),
  captured_on   date not null default ((now() at time zone 'utc')::date),
  captured_at   timestamptz not null default now(),
  check (
    (condition_kind = 'raw'    and grade_company is null and grade is null)
    or
    (condition_kind = 'graded' and grade_company is not null and grade is not null)
  )
);

comment on table public.price_history is
  'Daily price snapshots per card/variant, raw + graded. Written only by snapshot_price_history() (service role). Public read.';

-- One point per card/variant/grade/day: re-running a day is a no-op.
create unique index if not exists price_history_daily_uniq
  on public.price_history (
    card_id,
    coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    condition_kind,
    coalesce(grade_company, ''),
    coalesce(grade, ''),
    captured_on
  );

create index if not exists price_history_card_time_idx
  on public.price_history (card_id, captured_at desc);
create index if not exists price_history_variant_time_idx
  on public.price_history (variant_id, captured_at desc)
  where variant_id is not null;

-- RLS: public read, no client writes (no write policies at all).
alter table public.price_history enable row level security;

drop policy if exists price_history_public_read on public.price_history;
create policy price_history_public_read
  on public.price_history
  for select
  to anon, authenticated
  using (true);

revoke insert, update, delete on public.price_history from anon, authenticated;
grant select on public.price_history to anon, authenticated;

-- Snapshot writer -----------------------------------------------------------
-- For each card/variant/grade, takes the latest recorded sale at or before
-- the end of p_captured_on (UTC) and stores it as that day's point. Cards
-- with no sale on record get NO row — history is never invented or zero-filled.
-- Idempotent per day via the unique index + ON CONFLICT DO NOTHING.
create or replace function public.snapshot_price_history(
  p_captured_on date default ((now() at time zone 'utc')::date)
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer;
begin
  with latest as (
    select distinct on (
             po.card_id,
             coalesce(po.variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
             coalesce(po.grade_company, ''),
             coalesce(po.grade, '')
           )
      po.card_id,
      po.variant_id,
      po.grade_company,
      po.grade,
      po.sale_price,
      coalesce(po.currency, 'USD') as currency
    from public.price_observations po
    where po.sale_price is not null
      and po.sale_price >= 0
      and po.observed_at < (p_captured_on + 1)::timestamp at time zone 'utc'
    order by
      po.card_id,
      coalesce(po.variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
      coalesce(po.grade_company, ''),
      coalesce(po.grade, ''),
      po.observed_at desc
  )
  insert into public.price_history (
    card_id, variant_id, condition_kind, grade_company, grade,
    price, currency, source, sample_count, captured_on, captured_at
  )
  select
    card_id,
    variant_id,
    case when grade_company is not null and grade is not null then 'graded' else 'raw' end,
    case when grade_company is not null and grade is not null then grade_company end,
    case when grade_company is not null and grade is not null then grade end,
    sale_price,
    currency,
    'price_observations:latest',
    1,
    p_captured_on,
    now()
  from latest
  on conflict do nothing;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

-- Locked down like the scan-queue RPCs: service role / scheduler only.
revoke all on function public.snapshot_price_history(date) from public, anon, authenticated;
grant execute on function public.snapshot_price_history(date) to service_role;

commit;

-- Scheduler sketch (coordinator enables ONE of these; not run by this file):
--
--   -- pg_cron, daily 06:10 UTC:
--   select cron.schedule(
--     'price-history-daily',
--     '10 6 * * *',
--     $$select public.snapshot_price_history()$$
--   );
--
--   -- or external worker / edge function with the service-role key:
--   --   POST /rest/v1/rpc/snapshot_price_history  { "p_captured_on": "2026-12-17" }
--
-- Backfill note: past days can be reconstructed from price_observations by
-- calling snapshot_price_history(<that date>) per day — those points are real
-- (latest sale as of that day), but captured_at will show the backfill time.
-- Decide whether that is acceptable before backfilling; never backfill days
-- before the first recorded sale for a card (the function already won't).
--
-- Verify after applying (read-only):
--   select count(*), min(captured_on), max(captured_on) from public.price_history;
--   select condition_kind, count(*) from public.price_history group by 1;
--   -- as anon: select works, insert must fail with 42501.
