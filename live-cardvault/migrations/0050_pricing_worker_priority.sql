-- 0050: permanent pricing worker priority lanes + stale refresh (Jan 1 2027)
-- Priority: listed(10) > collection(20) > scanned(30) > manual(40) > catalog(50)
-- Exact card/variant only; never borrow across variants. Honest pending stays.
alter table public.price_lookup_jobs
  add column if not exists priority int not null default 40,
  add column if not exists reason text not null default 'manual';
create index if not exists price_lookup_jobs_priority_idx
  on public.price_lookup_jobs (status, priority, created_at);

-- Worker-only: enqueue stale (>12h since last completed lookup) exact
-- card/variants, most valuable surfaces first. Bounded batch protects
-- CardSight free tier (750/mo) / PokeWallet free tier; dedupe via inflight idx.
create or replace function public.enqueue_stale_price_refreshes(p_limit int default 25)
returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare v_n int := 0; r record;
begin
  perform public.assert_scan_worker();
  for r in
    with cand as (
      select card_id, variant_id, 10 priority, 'listed' reason, seller_id requested_by
        from public.listings where status in ('active','reserved')
      union all
      select card_id, null::uuid, 20, 'collection', user_id from public.collection_items
      union all
      select identified_card_id, null::uuid, 30, 'scanned', user_id
        from public.scan_sessions
       where identified_card_id is not null and user_id is not null
         and created_at > now() - interval '30 days'
    ), dedup as (
      select distinct on (card_id, coalesce(variant_id,'00000000-0000-0000-0000-000000000000'::uuid))
             card_id, variant_id, priority, reason, requested_by
        from cand where card_id is not null and requested_by is not null
       order by card_id, coalesce(variant_id,'00000000-0000-0000-0000-000000000000'::uuid), priority
    )
    select * from dedup d
     where not exists (select 1 from public.price_lookup_jobs j
        where j.card_id=d.card_id
          and coalesce(j.variant_id,'00000000-0000-0000-0000-000000000000'::uuid)
            = coalesce(d.variant_id,'00000000-0000-0000-0000-000000000000'::uuid)
          and (j.status in ('queued','running')
               or (j.status in ('done','no_source') and j.completed_at > now()-interval '12 hours')))
     order by priority limit greatest(1, least(coalesce(p_limit,25), 100))
  loop
    insert into public.price_lookup_jobs(card_id,variant_id,requested_by,priority,reason)
    values(r.card_id,r.variant_id,r.requested_by,r.priority,r.reason)
    on conflict do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.enqueue_stale_price_refreshes(int) from public, anon;
grant execute on function public.enqueue_stale_price_refreshes(int) to authenticated;

-- Claim highest priority first (replaces FIFO body ordering only; same guard/shape).
-- Full claim function is redefined in 0022; patch ordering via wrapper is not
-- possible, so redefine by copying 0022 with priority order.
create or replace function public.claim_next_price_lookup()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_job public.price_lookup_jobs%rowtype; v_card jsonb; v_variant jsonb;
begin
  perform public.assert_scan_worker();
  update public.price_lookup_jobs set status='queued', started_at=null
   where status='running' and started_at < now()-interval '5 minutes';
  select * into v_job from public.price_lookup_jobs where status='queued'
   order by priority asc, created_at asc for update skip locked limit 1;
  if not found then return null; end if;
  update public.price_lookup_jobs set status='running', started_at=now()
   where id=v_job.id returning * into v_job;
  select to_jsonb(c) into v_card from (select id,category,name,subject_name,card_number,set_name,year,manufacturer,insert_name,metadata from public.cards where id=v_job.card_id) c;
  select to_jsonb(v) into v_variant from (select id,card_id,variant_name,finish,parallel_color,rarity,language,is_default,metadata from public.card_variants where id=v_job.variant_id) v;
  return jsonb_build_object('job_id',v_job.id,'card_id',v_job.card_id,'variant_id',v_job.variant_id,
    'scan_session_id',v_job.scan_session_id,'priority',v_job.priority,'reason',v_job.reason,
    'card',v_card,'variant',v_variant,
    'existing_median',(select percentile_cont(0.5) within group (order by sale_price) from public.price_observations where card_id=v_job.card_id and grade_company is null and grade is null and upper(coalesce(currency,'USD'))='USD' and observed_at>now()-interval '180 days'),
    'existing_count',(select count(*) from public.price_observations where card_id=v_job.card_id and grade_company is null and grade is null));
end $$;
revoke all on function public.claim_next_price_lookup() from public, anon;
grant execute on function public.claim_next_price_lookup() to authenticated;
comment on column public.price_lookup_jobs.priority is '0050 lane: listed10 collection20 scanned30 manual40 catalog50';
