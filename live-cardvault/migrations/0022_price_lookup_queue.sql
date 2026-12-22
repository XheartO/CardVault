-- 0022_price_lookup_queue.sql — async scan-triggered price lookup (Dec 21, 2026)
--
-- After a scan identifies a card, the app enqueues a price lookup for the
-- exact card/variant and returns the identification immediately. A small
-- worker claims the job, queries structured no-key sources by exact
-- external ID (TCGdex / Scryfall / YGOPRODeck / Lorcast), and caches the
-- result as price_observations. Categories with no lawful structured
-- source yet (sports etc.) complete as 'no_source' — honest pending,
-- never an invented price, never Google/eBay scraping.
--
-- Security:
--   * request/get are authenticated-member RPCs; a member only ever sees
--     their own jobs (RLS + requested_by check).
--   * claim/complete are worker-only via assert_scan_worker(), the same
--     guard as the scan queue. NEVER grant them to anon.
--   * complete_price_lookup validates observation shape/source/price and
--     dedupes on (card_id, source, source_record_id), so a daily refresh
--     cannot double-cache the same source snapshot.
--   * Observations inserted here are is_verified=false, sale_type='market'
--     unless the adapter reports a sold observation explicitly.
--
-- Additive + idempotent. FULL HOLD/catalog untouched.

create table if not exists public.price_lookup_jobs (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards(id) on delete cascade,
  variant_id uuid references public.card_variants(id) on delete set null,
  scan_session_id uuid references public.scan_sessions(id) on delete set null,
  requested_by uuid not null,
  status text not null default 'queued'
    check (status in ('queued','running','done','no_source','failed')),
  attempts jsonb not null default '[]'::jsonb,
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create index if not exists price_lookup_jobs_queue_idx
  on public.price_lookup_jobs (status, created_at);
create index if not exists price_lookup_jobs_card_idx
  on public.price_lookup_jobs (card_id, variant_id, created_at desc);
create index if not exists price_lookup_jobs_owner_idx
  on public.price_lookup_jobs (requested_by, created_at desc);
-- At most one in-flight job per exact card/variant.
create unique index if not exists price_lookup_jobs_inflight_idx
  on public.price_lookup_jobs (card_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('queued','running');

alter table public.price_lookup_jobs enable row level security;

drop policy if exists price_lookup_jobs_select_own on public.price_lookup_jobs;
create policy price_lookup_jobs_select_own
  on public.price_lookup_jobs for select to authenticated
  using (requested_by = auth.uid());
-- No direct insert/update/delete policies: writes go through the RPCs.

create or replace function public.request_price_lookup(
  p_card_id uuid,
  p_variant_id uuid default null,
  p_scan_session_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.price_lookup_jobs%rowtype;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cards where id = p_card_id) then
    raise exception 'card not found' using errcode = 'P0002';
  end if;
  if p_variant_id is not null and not exists (
    select 1 from public.card_variants where id = p_variant_id and card_id = p_card_id
  ) then
    raise exception 'variant does not belong to card' using errcode = 'P0002';
  end if;

  -- In-flight job for this exact card/variant: join it, don't duplicate.
  select * into v_job from public.price_lookup_jobs
   where card_id = p_card_id
     and coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
       = coalesce(p_variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and status in ('queued','running')
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
      'cached', true, 'result', v_job.result);
  end if;

  -- Fresh completed lookup (<12h) is the cache: return it as-is.
  select * into v_job from public.price_lookup_jobs
   where card_id = p_card_id
     and coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
       = coalesce(p_variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and status in ('done','no_source')
     and completed_at > now() - interval '12 hours'
   order by completed_at desc limit 1;
  if found then
    return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
      'cached', true, 'result', v_job.result, 'attempts', v_job.attempts);
  end if;

  insert into public.price_lookup_jobs (card_id, variant_id, scan_session_id, requested_by)
  values (p_card_id, p_variant_id, p_scan_session_id, v_uid)
  returning * into v_job;
  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status, 'cached', false);
exception
  when unique_violation then
    select * into v_job from public.price_lookup_jobs
     where card_id = p_card_id
       and coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(p_variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
       and status in ('queued','running')
     order by created_at desc limit 1;
    return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
      'cached', true, 'result', v_job.result);
end $$;

create or replace function public.get_price_lookup(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.price_lookup_jobs%rowtype;
begin
  select * into v_job from public.price_lookup_jobs
   where id = p_job_id and requested_by = auth.uid();
  if not found then
    raise exception 'price lookup not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'job_id', v_job.id, 'status', v_job.status, 'card_id', v_job.card_id,
    'variant_id', v_job.variant_id, 'attempts', v_job.attempts,
    'result', v_job.result, 'error', v_job.error,
    'created_at', v_job.created_at, 'completed_at', v_job.completed_at);
end $$;

create or replace function public.claim_next_price_lookup()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.price_lookup_jobs%rowtype;
  v_card jsonb;
  v_variant jsonb;
begin
  perform public.assert_scan_worker();
  -- Requeue jobs whose worker died mid-flight.
  update public.price_lookup_jobs
     set status = 'queued', started_at = null
   where status = 'running' and started_at < now() - interval '5 minutes';

  select * into v_job from public.price_lookup_jobs
   where status = 'queued'
   order by created_at asc
   for update skip locked
   limit 1;
  if not found then return null; end if;

  update public.price_lookup_jobs
     set status = 'running', started_at = now()
   where id = v_job.id
  returning * into v_job;

  select to_jsonb(c) into v_card from (
    select id, category, name, subject_name, card_number, set_name, year,
           manufacturer, insert_name, metadata
      from public.cards where id = v_job.card_id
  ) c;
  select to_jsonb(v) into v_variant from (
    select id, card_id, variant_name, finish, parallel_color, rarity,
           language, is_default, metadata
      from public.card_variants where id = v_job.variant_id
  ) v;

  return jsonb_build_object(
    'job_id', v_job.id, 'card_id', v_job.card_id,
    'variant_id', v_job.variant_id, 'scan_session_id', v_job.scan_session_id,
    'card', v_card, 'variant', v_variant,
    'existing_median', (
      select percentile_cont(0.5) within group (order by sale_price)
        from public.price_observations
       where card_id = v_job.card_id and grade_company is null and grade is null
         and upper(coalesce(currency,'USD')) = 'USD'
         and observed_at > now() - interval '180 days'
    ),
    'existing_count', (
      select count(*) from public.price_observations
       where card_id = v_job.card_id and grade_company is null and grade is null
    ));
end $$;

create or replace function public.complete_price_lookup(
  p_job_id uuid,
  p_status text,
  p_observations jsonb default '[]'::jsonb,
  p_attempts jsonb default '[]'::jsonb,
  p_error text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.price_lookup_jobs%rowtype;
  v_obs jsonb;
  v_inserted int := 0;
  v_price numeric;
  v_source text;
begin
  perform public.assert_scan_worker();
  if p_status not in ('done','no_source','failed') then
    raise exception 'invalid completion status %', p_status;
  end if;
  select * into v_job from public.price_lookup_jobs where id = p_job_id for update;
  if not found then raise exception 'price lookup not found' using errcode = 'P0002'; end if;
  if v_job.status in ('done','no_source','failed') then
    return jsonb_build_object('job_id', v_job.id, 'status', v_job.status, 'already_completed', true);
  end if;

  for v_obs in select * from jsonb_array_elements(coalesce(p_observations, '[]'::jsonb))
  loop
    v_source := v_obs->>'source';
    v_price := nullif(v_obs->>'sale_price', '')::numeric;
    -- Source whitelist + sanity bounds: a compromised/buggy adapter can
    -- never cache an arbitrary source or an absurd price.
    if v_source not in ('tcgdex:tcgplayer','tcgdex:cardmarket','scryfall',
                        'ygoprodeck','lorcast:tcgplayer','cardsight')
       or v_price is null or v_price <= 0 or v_price > 1000000 then
      continue;
    end if;
    if exists (
      select 1 from public.price_observations
       where card_id = v_job.card_id and source = v_source
         and source_record_id is not distinct from (v_obs->>'source_record_id')
         and coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
           = coalesce(v_job.variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
    ) then
      continue;
    end if;
    insert into public.price_observations (
      card_id, variant_id, source, sale_price, currency, grade_company, grade,
      observed_at, source_record_id, source_url, sale_type, condition, is_verified
    ) values (
      v_job.card_id, v_job.variant_id, v_source, v_price,
      upper(coalesce(nullif(v_obs->>'currency',''), 'USD')),
      nullif(v_obs->>'grade_company',''), nullif(v_obs->>'grade',''),
      coalesce(nullif(v_obs->>'observed_at','')::timestamptz, now()),
      nullif(v_obs->>'source_record_id',''), nullif(v_obs->>'source_url',''),
      coalesce(nullif(v_obs->>'sale_type',''), 'market'),
      coalesce(nullif(v_obs->>'condition',''), 'raw'),
      false
    );
    v_inserted := v_inserted + 1;
  end loop;

  update public.price_lookup_jobs
     set status = p_status,
         attempts = coalesce(p_attempts, '[]'::jsonb),
         error = p_error,
         completed_at = now(),
         result = jsonb_build_object(
           'observations_inserted', v_inserted,
           'observations_offered', jsonb_array_length(coalesce(p_observations, '[]'::jsonb)))
   where id = v_job.id
  returning * into v_job;

  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
    'observations_inserted', v_inserted);
end $$;

revoke all on function public.request_price_lookup(uuid, uuid, uuid) from public, anon;
revoke all on function public.get_price_lookup(uuid) from public, anon;
revoke all on function public.claim_next_price_lookup() from public, anon;
revoke all on function public.complete_price_lookup(uuid, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.request_price_lookup(uuid, uuid, uuid) to authenticated;
grant execute on function public.get_price_lookup(uuid) to authenticated;
grant execute on function public.claim_next_price_lookup() to authenticated;
grant execute on function public.complete_price_lookup(uuid, text, jsonb, jsonb, text) to authenticated;

comment on table public.price_lookup_jobs is
  'Async scan-triggered price lookup queue (0022). Member requests, worker claims/completes.';
