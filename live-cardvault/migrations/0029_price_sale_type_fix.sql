-- 0029_price_sale_type_fix.sql — canonical price_observations.sale_type values.
-- The table check allows auction/fixed_price/offer_accepted/estimate/unknown.
-- Earlier lookup writers used 'market', so any fixed-ask/market-snapshot batch
-- failed the check (found live Dec 22, 2026 during graded CardSight caching).
-- Market snapshots are estimates; fixed asks are fixed_price. Auction sales
-- remain auction. This preserves raw/graded and sale/ask separation.

create or replace function public.submit_price_lookup(
  p_job_id uuid,
  p_status text,
  p_observations jsonb default '[]'::jsonb,
  p_attempts jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.price_lookup_jobs%rowtype;
  v_obs jsonb;
  v_inserted int := 0;
  v_dropped int := 0;
  v_price numeric;
  v_source text;
  v_median numeric;
  v_count int;
begin
  if auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_status not in ('done','no_source','failed') then
    raise exception 'invalid completion status %', p_status;
  end if;
  if jsonb_array_length(coalesce(p_observations, '[]'::jsonb)) > 4 then
    raise exception 'too many observations';
  end if;
  select * into v_job from public.price_lookup_jobs
   where id = p_job_id and requested_by = auth.uid() for update;
  if not found then raise exception 'price lookup not found' using errcode = 'P0002'; end if;
  if v_job.status in ('done','no_source','failed') then
    return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
      'already_completed', true);
  end if;

  select percentile_cont(0.5) within group (order by sale_price), count(*)
    into v_median, v_count
    from public.price_observations
   where card_id = v_job.card_id and grade_company is null and grade is null
     and upper(coalesce(currency,'USD')) = 'USD'
     and observed_at > now() - interval '180 days';

  for v_obs in select * from jsonb_array_elements(coalesce(p_observations, '[]'::jsonb))
  loop
    v_source := v_obs->>'source';
    v_price := nullif(v_obs->>'sale_price', '')::numeric;
    if v_source not in ('tcgdex:tcgplayer','tcgdex:cardmarket','scryfall',
                        'ygoprodeck','lorcast:tcgplayer')
       or v_price is null or v_price <= 0 or v_price > 1000000 then
      v_dropped := v_dropped + 1;
      continue;
    end if;
    if upper(coalesce(nullif(v_obs->>'currency',''), 'USD')) = 'USD'
       and v_median is not null and v_count >= 3
       and (v_price > v_median * 20 or v_price < v_median / 20) then
      v_dropped := v_dropped + 1;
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
      null, null,
      coalesce(nullif(v_obs->>'observed_at','')::timestamptz, now()),
      nullif(v_obs->>'source_record_id',''), nullif(v_obs->>'source_url',''),
      'estimate', 'raw', false
    );
    v_inserted := v_inserted + 1;
  end loop;

  update public.price_lookup_jobs
     set status = case when p_status = 'done' and v_inserted = 0
                        and jsonb_array_length(coalesce(p_observations,'[]'::jsonb)) > 0
                       then 'failed' else p_status end,
         attempts = coalesce(p_attempts, '[]'::jsonb),
         completed_at = now(),
         result = jsonb_build_object(
           'observations_inserted', v_inserted,
           'observations_dropped', v_dropped,
           'via', 'client_fetch')
   where id = v_job.id
  returning * into v_job;

  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
    'observations_inserted', v_inserted, 'observations_dropped', v_dropped);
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
      case lower(coalesce(nullif(v_obs->>'sale_type',''), 'estimate')) when 'market' then 'estimate' when 'fixed' then 'fixed_price' when 'ask' then 'fixed_price' when 'asking' then 'fixed_price' when 'listing' then 'fixed_price' when 'sold' then 'auction' when 'sale' then 'auction' when 'completed' then 'auction' else lower(coalesce(nullif(v_obs->>'sale_type',''), 'estimate')) end,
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


revoke all on function public.submit_price_lookup(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.submit_price_lookup(uuid, text, jsonb, jsonb) to authenticated;
revoke all on function public.complete_price_lookup(uuid, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.complete_price_lookup(uuid, text, jsonb, jsonb, text) to authenticated;
