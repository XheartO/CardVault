-- 0037_claude_security_fixes.sql — Claude Dec 24, 2026 review, adapted.
-- Claude's draft was numbered 0033; that number is taken by the server
-- subscription waitlist (0033), 0034 profile cover, 0035 founder second
-- account, 0036 scanner fast-path. This is the next migration.
--
-- SHARED DB: Preview and production use one Supabase project, so these
-- server rules apply to both clients immediately. Production impact:
--   * Old production client browser-submitted prices stop saving
--     (submit_price_lookup inserts 0 rows). Stored prices, CardSight
--     Edge pricing, and the server price worker are unaffected. The
--     Preview client polls the worker instead of submitting.
--   * Non-invited/anonymous accounts can no longer enqueue price jobs
--     while invite_only is on (they could burn CardSight quota).
--   * Collection variant is immutable; graded edits need a cert.
--   * Listing photos must exist in storage. Manual listings KEPT
--     (Travis decision pending) — only fake photo paths are blocked.
-- Rollback: migrations/0037_claude_security_fixes_rollback.sql

begin;

-- ---------- helper: invite-beta gate for price jobs ----------
create or replace function public.require_price_lookup_member()
returns uuid
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_invite_only boolean;
  v_admitted timestamptz;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if exists (select 1 from auth.users u
              where u.id = v_uid and coalesce(u.is_anonymous, false)) then
    raise exception 'invite_required' using errcode = '42501';
  end if;
  select invite_only into v_invite_only from public.founding_config where id = 1;
  if coalesce(v_invite_only, false) then
    select beta_admitted_at into v_admitted from public.profiles where id = v_uid;
    if v_admitted is null then
      raise exception 'invite_required' using errcode = '42501';
    end if;
  end if;
  return v_uid;
end $$;
revoke all on function public.require_price_lookup_member() from public, anon;
grant execute on function public.require_price_lookup_member() to authenticated;

-- ---------- B1: browser can no longer write prices everyone sees ----------
-- Any signed-in account could submit forged price/date/URL rows. Now
-- submit_price_lookup inserts NOTHING: nonempty observation payloads
-- fail the job (queued) or are ignored (worker already running it).
-- Empty payloads still close the job honestly as no_source/failed so
-- old clients do not hang. Server writes: worker complete_price_lookup
-- and the CardSight Edge Function only.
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
  v_offered int := jsonb_array_length(coalesce(p_observations, '[]'::jsonb));
begin
  perform public.require_price_lookup_member();
  if p_status not in ('done','no_source','failed') then
    raise exception 'invalid completion status %', p_status;
  end if;
  select * into v_job from public.price_lookup_jobs
   where id = p_job_id and requested_by = auth.uid() for update;
  if not found then raise exception 'price lookup not found' using errcode = 'P0002'; end if;
  if v_job.status in ('done','no_source','failed') then
    return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
      'already_completed', true, 'observations_inserted', 0);
  end if;
  if v_job.status = 'running' then
    -- Server worker owns this job; a client submit must not kill it.
    return jsonb_build_object('job_id', v_job.id, 'status', 'running',
      'observations_inserted', 0, 'observations_dropped', v_offered);
  end if;
  update public.price_lookup_jobs
     set status = case when v_offered > 0 then 'failed'
                       when p_status = 'done' then 'no_source'
                       else p_status end,
         attempts = coalesce(p_attempts, '[]'::jsonb),
         error = case when v_offered > 0
                      then 'client price submissions are disabled (0037)'
                      else error end,
         completed_at = now(),
         result = jsonb_build_object(
           'observations_inserted', 0,
           'observations_dropped', v_offered,
           'via', 'client_submit_rejected')
   where id = v_job.id
  returning * into v_job;
  return jsonb_build_object('job_id', v_job.id, 'status', v_job.status,
    'observations_inserted', 0, 'observations_dropped', v_offered);
end $$;
revoke all on function public.submit_price_lookup(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.submit_price_lookup(uuid, text, jsonb, jsonb) to authenticated;

-- ---------- M7/M8: invite-only price jobs + stale job reaping ----------
-- request_price_lookup (0022) with: member gate, stale queued/running
-- jobs (>10 min) failed before the in-flight check so one stuck job
-- cannot block a card/variant forever, per-user hourly cap.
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
  v_uid uuid := public.require_price_lookup_member();
  v_job public.price_lookup_jobs%rowtype;
begin
  if not exists (select 1 from public.cards where id = p_card_id) then
    raise exception 'card not found' using errcode = 'P0002';
  end if;
  if p_variant_id is not null and not exists (
    select 1 from public.card_variants where id = p_variant_id and card_id = p_card_id
  ) then
    raise exception 'variant does not belong to card' using errcode = 'P0002';
  end if;

  -- Reap stale in-flight jobs for this exact card/variant (M8).
  update public.price_lookup_jobs
     set status = 'failed', completed_at = now(),
         error = 'stale job reaped (0037)'
   where card_id = p_card_id
     and coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
       = coalesce(p_variant_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and status in ('queued','running')
     and created_at < now() - interval '10 minutes';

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

  if (select count(*) from public.price_lookup_jobs
       where requested_by = v_uid
         and created_at > now() - interval '1 hour') >= 120 then
    raise exception 'price lookup limit reached for this hour' using errcode = '42501';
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
revoke all on function public.request_price_lookup(uuid, uuid, uuid) from public, anon;
grant execute on function public.request_price_lookup(uuid, uuid, uuid) to authenticated;

-- One-time reap of already-stale jobs (one queued since Dec 22).
update public.price_lookup_jobs
   set status = 'failed', completed_at = now(),
       error = 'stale job reaped (0037)'
 where status in ('queued','running')
   and created_at < now() - interval '10 minutes';

-- ---------- worker completion: no future-dated / id-less rows ----------
-- complete_price_lookup (0029) with observed_at sanity: rows dated
-- >1 day in the future are dropped (they would win "latest" forever),
-- source_record_id is required for dedupe/audit.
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
  v_observed timestamptz;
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
    v_observed := coalesce(nullif(v_obs->>'observed_at','')::timestamptz, now());
    if v_source not in ('tcgdex:tcgplayer','tcgdex:cardmarket','scryfall',
                        'ygoprodeck','lorcast:tcgplayer','cardsight')
       or v_price is null or v_price <= 0 or v_price > 1000000
       or nullif(btrim(coalesce(v_obs->>'source_record_id','')), '') is null
       or v_observed > now() + interval '1 day' then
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
      least(v_observed, now()),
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
revoke all on function public.complete_price_lookup(uuid, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.complete_price_lookup(uuid, text, jsonb, jsonb, text) to authenticated;

-- ---------- M2/M3: collection edit guard ----------
-- Variant immutable (was: switch to another card's variant). Graded
-- state must carry company + grade + cert together (was: raw -> PSA 10
-- with no cert). Scan-session FK SET NULL on scan/account deletion is
-- allowed only when the scan row is actually gone (was: guard tripped
-- the FK action and deletion failed). Grades stay self-reported.
create or replace function public.collection_items_guard_update()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  if new.user_id <> old.user_id or new.card_id <> old.card_id then
    raise exception 'collection item identity cannot be changed';
  end if;
  if new.variant_id is distinct from old.variant_id then
    raise exception 'collection item variant cannot be changed — scan the exact card';
  end if;
  if new.scan_session_id is distinct from old.scan_session_id then
    if not (new.scan_session_id is null
            and old.scan_session_id is not null
            and not exists (select 1 from public.scan_sessions
                             where id = old.scan_session_id)) then
      raise exception 'collection item identity cannot be changed';
    end if;
  end if;
  if new.quantity > old.quantity then
    raise exception 'scan each copy to add it — quantity cannot be increased by editing';
  end if;
  -- Only when grade fields change, so a legacy graded-no-cert row can
  -- still edit notes/condition; any grade edit must complete the trio.
  if (new.grade_company is distinct from old.grade_company
      or new.grade is distinct from old.grade
      or new.certification_number is distinct from old.certification_number)
     and (nullif(btrim(coalesce(new.grade_company, '')), '') is not null
          or nullif(btrim(coalesce(new.grade, '')), '') is not null) then
    if nullif(btrim(coalesce(new.grade_company, '')), '') is null
       or nullif(btrim(coalesce(new.grade, '')), '') is null
       or nullif(btrim(coalesce(new.certification_number, '')), '') is null then
      raise exception 'graded cards need a grade company, grade, and certification number';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists collection_items_guard_update on public.collection_items;
create trigger collection_items_guard_update
  before update on public.collection_items
  for each row execute function public.collection_items_guard_update();

-- ---------- M5: listing photos must be real uploaded files ----------
create or replace function public.listing_photos_require_storage_object()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from storage.objects
                  where bucket_id = 'listing-photos'
                    and name = new.storage_path) then
    raise exception 'listing photo was not uploaded: %', new.storage_path;
  end if;
  return new;
end $$;

drop trigger if exists listing_photos_require_storage_object on public.listing_photos;
create trigger listing_photos_require_storage_object
  before insert or update of storage_path on public.listing_photos
  for each row execute function public.listing_photos_require_storage_object();

-- ---------- minor: invite hash + dangerous table grants ----------
revoke all on function public.beta_invite_hash(text) from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke truncate, trigger, references on public.%I from anon, authenticated', r.tablename);
  end loop;
end $$;

commit;
