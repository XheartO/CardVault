-- 0040: scanner learning loop (Dec 27, 2026). Travis: "I want the scanner
-- to improve with each scan."
-- Builds on 0016 scan_feedback (capture already live, client hooks exist).
-- Adds: enriched feedback (predicted/top3/confidence/category/OCR/photo),
-- idempotent recording, scan_exemplars (confirmed/corrected scan photos
-- embedded by the scan worker with the home model/preprocess), anti-
-- poisoning activation, exemplar candidates inside match_cards, founder
-- accuracy stats + exemplar moderation.
-- Additive. Worker RPCs claim_next_scan/complete_scan/fail_scan/
-- requeue_stale_scans untouched, never re-granted. New worker RPCs are
-- assert_scan_worker()-gated exactly like the existing queue RPCs.
-- NOTE: match_cards is shared DB: once an exemplar activates it improves
-- production scans too (that is the point); capture UI ships Preview-first.

-- abandoned_result action (user rescans/walks away from an identified result)
alter table public.scan_feedback drop constraint if exists scan_feedback_action_check;
alter table public.scan_feedback add constraint scan_feedback_action_check
  check (action in ('confirmed_top1','picked_candidate','corrected_search',
                    'rejected_none','saved_to_collection','abandoned_result'));
alter table public.scan_feedback drop constraint if exists scan_feedback_card_required_except_rejected;
alter table public.scan_feedback add constraint scan_feedback_card_required_except_rejected
  check (action in ('rejected_none','abandoned_result') or chosen_card_id is not null);
alter table public.scan_feedback drop constraint if exists scan_feedback_no_card_when_rejected;
alter table public.scan_feedback add constraint scan_feedback_no_card_when_rejected
  check (action not in ('rejected_none','abandoned_result') or chosen_card_id is null);

-- ---------- enrich scan_feedback ----------
alter table public.scan_feedback
  add column if not exists predicted_card_id uuid references public.cards(id) on delete set null,
  add column if not exists predicted_confidence numeric,
  add column if not exists top3 jsonb,
  add column if not exists category text,
  add column if not exists ocr_text text,
  add column if not exists photo_url text;

-- Idempotency: one row per session+action+chosen card (double-tap/retry safe).
create unique index if not exists scan_feedback_idempotent_idx
  on public.scan_feedback (scan_session_id, action, coalesce(chosen_card_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ---------- exemplars ----------
create table if not exists public.scan_exemplars (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid references public.scan_feedback(id) on delete set null,
  scan_session_id uuid not null references public.scan_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  variant_id uuid references public.card_variants(id) on delete set null,
  category text,
  photo_url text,
  photo_hash text,
  embedding extensions.vector(768),
  status text not null default 'pending_embedding'
    check (status in ('pending_embedding','pending_review','active','deactivated','failed')),
  activation_reason text,
  corroborations integer not null default 0,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scan_session_id, card_id)
);
create index if not exists scan_exemplars_card_status_idx on public.scan_exemplars (card_id, status);
create index if not exists scan_exemplars_status_idx on public.scan_exemplars (status, created_at);
create unique index if not exists scan_exemplars_hash_idx
  on public.scan_exemplars (card_id, photo_hash) where photo_hash is not null;
create index if not exists scan_exemplars_embedding_hnsw_idx
  on public.scan_exemplars using hnsw (embedding extensions.vector_cosine_ops)
  where status = 'active' and embedding is not null;

alter table public.scan_exemplars enable row level security;
revoke all on public.scan_exemplars from public, anon, authenticated;
-- No client policies at all: RPC-only (worker queue + founder admin).

-- ---------- helpers ----------
create or replace function public.scan_learning_member(p_uid uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = p_uid
      and p.beta_admitted_at is not null
      and p.username is not null
      and coalesce(u.is_anonymous, false) = false
      and u.email_confirmed_at is not null
      and coalesce(p.moderation_status, 'active') = 'active'
  );
$$;
revoke all on function public.scan_learning_member(uuid) from public, anon, authenticated;

-- Activation evaluation, called after embedding lands (and on founder action).
-- Rules (anti-poisoning): founder's own exemplar, OR OCR agreed with the
-- chosen card, OR a similar exemplar (cosine >= 0.90) for the same card from
-- a different user. Otherwise pending_review. Cap 20 active per card:
-- oldest non-founder active exemplar is deactivated to make room.
create or replace function public.scan_exemplar_evaluate(p_id uuid)
returns text language plpgsql volatile security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_ex public.scan_exemplars%rowtype;
  v_reason text := null;
  v_corr integer := 0;
  v_active integer;
begin
  select * into v_ex from public.scan_exemplars where id = p_id for update;
  if not found or v_ex.embedding is null or v_ex.status in ('deactivated','failed') then
    return coalesce(v_ex.status, 'missing');
  end if;
  if not public.scan_learning_member(v_ex.user_id) then
    update public.scan_exemplars set status='pending_review',
      activation_reason='not_admitted_member', updated_at=now() where id=p_id;
    return 'pending_review';
  end if;
  if exists (select 1 from public.profiles p where p.id=v_ex.user_id
             and p.is_founder and lower(p.username) in ('starboytravi','xhearto')) then
    v_reason := 'founder';
  elsif exists (
    select 1 from public.scan_sessions s
    join public.cards c on c.id = v_ex.card_id
    where s.id = v_ex.scan_session_id
      and coalesce(s.candidates->'ocr'->>'verdict','') = 'agree'
      and (s.identified_card_id = v_ex.card_id
           or coalesce(s.candidates->'ocr'->>'number','') = coalesce(c.card_number,''))
  ) then
    v_reason := 'ocr_agree';
  end if;
  select count(distinct e.user_id) into v_corr
    from public.scan_exemplars e
   where e.card_id = v_ex.card_id and e.id <> p_id and e.user_id <> v_ex.user_id
     and e.embedding is not null and e.status in ('active','pending_review')
     and (1 - (e.embedding operator(extensions.<=>) v_ex.embedding)) >= 0.90;
  if v_reason is null and v_corr >= 1 then
    v_reason := 'corroborated';
    -- The corroborating pending exemplar(s) activate too.
    update public.scan_exemplars e set status='active',
      activation_reason='corroborated', updated_at=now()
     where e.card_id = v_ex.card_id and e.id <> p_id and e.user_id <> v_ex.user_id
       and e.status='pending_review' and e.embedding is not null
       and (1 - (e.embedding operator(extensions.<=>) v_ex.embedding)) >= 0.90;
  end if;
  if v_reason is null then
    update public.scan_exemplars set status='pending_review',
      activation_reason=null, corroborations=v_corr, updated_at=now() where id=p_id;
    return 'pending_review';
  end if;
  select count(*) into v_active from public.scan_exemplars
   where card_id=v_ex.card_id and status='active' and id <> p_id;
  if v_active >= 20 then
    update public.scan_exemplars set status='deactivated',
      activation_reason='cap_evicted', updated_at=now()
     where id = (select e.id from public.scan_exemplars e
                  join public.profiles p on p.id=e.user_id
                  where e.card_id=v_ex.card_id and e.status='active' and e.id <> p_id
                    and not coalesce(p.is_founder,false)
                  order by e.created_at asc limit 1);
  end if;
  update public.scan_exemplars set status='active', activation_reason=v_reason,
    corroborations=v_corr, updated_at=now() where id=p_id;
  return 'active';
end $$;
revoke all on function public.scan_exemplar_evaluate(uuid) from public, anon, authenticated;

-- ---------- record_scan_feedback v2 (same signature, enriched+idempotent) ----------
create or replace function public.record_scan_feedback(
  p_scan_session_id uuid, p_action text,
  p_chosen_card_id uuid default null, p_chosen_variant_id uuid default null,
  p_picked_rank integer default null, p_slabbed boolean default null,
  p_platform text default null)
returns uuid language plpgsql volatile security definer
set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_sess public.scan_sessions%rowtype;
  v_predicted uuid;
  v_category text;
begin
  if v_uid is null then raise exception 'not signed in' using errcode='28000'; end if;
  if p_action is null or p_action not in ('confirmed_top1','picked_candidate','corrected_search','rejected_none','saved_to_collection','abandoned_result') then
    raise exception 'invalid action: %', coalesce(p_action,'<null>') using errcode='22023';
  end if;
  select * into v_sess from public.scan_sessions s
   where s.id = p_scan_session_id and s.user_id = v_uid;
  if not found then raise exception 'scan session not found' using errcode='P0002'; end if;
  if p_action in ('rejected_none','abandoned_result') then
    if p_chosen_card_id is not null or p_chosen_variant_id is not null or p_picked_rank is not null then
      raise exception 'rejected_none takes no card, variant, or rank' using errcode='22023';
    end if;
  else
    if p_chosen_card_id is null then
      raise exception 'chosen card required for %', p_action using errcode='22023';
    end if;
    if not exists (select 1 from public.cards c where c.id=p_chosen_card_id) then
      raise exception 'chosen card not found' using errcode='P0002';
    end if;
    if p_chosen_variant_id is not null and not exists (
      select 1 from public.card_variants v where v.id=p_chosen_variant_id and v.card_id=p_chosen_card_id) then
      raise exception 'chosen variant not found for chosen card' using errcode='P0002';
    end if;
  end if;
  if p_action='picked_candidate' then
    if p_picked_rank is null or p_picked_rank not between 1 and 3 then
      raise exception 'picked_candidate requires rank 1-3' using errcode='22023';
    end if;
  elsif p_picked_rank is not null then
    raise exception 'rank only applies to picked_candidate' using errcode='22023';
  end if;

  begin v_predicted := nullif(v_sess.candidates->'top3'->0->>'card_id','')::uuid;
  exception when others then v_predicted := v_sess.identified_card_id; end;
  select c.category into v_category from public.cards c
   where c.id = coalesce(p_chosen_card_id, v_predicted);

  insert into public.scan_feedback (
    scan_session_id, user_id, action, chosen_card_id, chosen_variant_id,
    picked_rank, slabbed, platform, predicted_card_id, predicted_confidence,
    top3, category, ocr_text, photo_url)
  values (
    p_scan_session_id, v_uid, p_action, p_chosen_card_id, p_chosen_variant_id,
    p_picked_rank::smallint, p_slabbed,
    nullif(left(coalesce(p_platform,''),64),''),
    v_predicted, v_sess.confidence, v_sess.candidates->'top3',
    v_category, v_sess.ocr_text, v_sess.photo_url)
  on conflict (scan_session_id, action, coalesce(chosen_card_id,'00000000-0000-0000-0000-000000000000'::uuid))
  do nothing
  returning id into v_id;

  if v_id is null then
    select f.id into v_id from public.scan_feedback f
     where f.scan_session_id=p_scan_session_id and f.action=p_action
       and coalesce(f.chosen_card_id,'00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(p_chosen_card_id,'00000000-0000-0000-0000-000000000000'::uuid);
    return v_id;  -- idempotent replay
  end if;

  -- Confirmed/corrected outcome -> exemplar candidate for the worker to embed.
  if p_chosen_card_id is not null and v_sess.photo_url is not null
     and p_action in ('confirmed_top1','picked_candidate','corrected_search','saved_to_collection') then
    insert into public.scan_exemplars (
      feedback_id, scan_session_id, user_id, card_id, variant_id, category, photo_url)
    values (v_id, p_scan_session_id, v_uid, p_chosen_card_id,
            p_chosen_variant_id, v_category, v_sess.photo_url)
    on conflict (scan_session_id, card_id) do nothing;
  end if;
  return v_id;
end $$;
revoke all on function public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text) from public, anon;
grant execute on function public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text) to authenticated;

-- ---------- worker exemplar queue (assert_scan_worker gated) ----------
create or replace function public.claim_next_exemplar()
returns table(id uuid, photo_url text, card_id uuid, user_id uuid)
language plpgsql volatile security definer
set search_path = public, pg_temp as $$
begin
  perform public.assert_scan_worker();
  return query
  update public.scan_exemplars e set claimed_at=now(), updated_at=now()
   where e.id = (select x.id from public.scan_exemplars x
                  where x.status='pending_embedding'
                    and (x.claimed_at is null or x.claimed_at < now() - interval '10 minutes')
                  order by x.created_at asc limit 1 for update skip locked)
  returning e.id, e.photo_url, e.card_id, e.user_id;
end $$;

create or replace function public.complete_exemplar(
  p_id uuid, p_embedding extensions.vector, p_photo_hash text)
returns text language plpgsql volatile security definer
set search_path = public, extensions, pg_temp as $$
declare v_card uuid; v_dup uuid;
begin
  perform public.assert_scan_worker();
  if p_embedding is null or extensions.vector_dims(p_embedding) <> 768 then
    raise exception 'exemplar embedding must be 768-dim' using errcode='22023';
  end if;
  select card_id into v_card from public.scan_exemplars where id=p_id;
  if v_card is null then raise exception 'exemplar not found' using errcode='P0002'; end if;
  -- Exact-photo dedupe for the same card: keep the first, fail the copy.
  select e.id into v_dup from public.scan_exemplars e
   where e.card_id=v_card and e.id<>p_id and p_photo_hash is not null
     and e.photo_hash=p_photo_hash and e.status in ('active','pending_review')
   limit 1;
  if v_dup is not null then
    update public.scan_exemplars set status='failed', activation_reason='duplicate_photo',
      photo_hash=p_photo_hash, updated_at=now() where id=p_id;
    return 'duplicate';
  end if;
  update public.scan_exemplars set embedding=p_embedding, photo_hash=p_photo_hash,
    status='pending_review', updated_at=now() where id=p_id;
  return public.scan_exemplar_evaluate(p_id);
end $$;

create or replace function public.fail_exemplar(p_id uuid, p_error text)
returns text language plpgsql volatile security definer
set search_path = public, pg_temp as $$
begin
  perform public.assert_scan_worker();
  update public.scan_exemplars set status='failed',
    activation_reason=left(coalesce(p_error,'failed'),200), updated_at=now()
   where id=p_id and status='pending_embedding';
  return 'failed';
end $$;

revoke all on function public.claim_next_exemplar() from public, anon;
revoke all on function public.complete_exemplar(uuid,extensions.vector,text) from public, anon;
revoke all on function public.fail_exemplar(uuid,text) from public, anon;
grant execute on function public.claim_next_exemplar() to authenticated;
grant execute on function public.complete_exemplar(uuid,extensions.vector,text) to authenticated;
grant execute on function public.fail_exemplar(uuid,text) to authenticated;

-- ---------- founder stats + moderation ----------
create or replace function public.founder_scanner_learning_stats()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare v_actor public.profiles%rowtype;
begin
  v_actor := public.founder_admin_actor();
  return jsonb_build_object(
    'scans_done', (select count(*) from public.scan_sessions where status='done'),
    'feedback_total', (select count(*) from public.scan_feedback),
    'by_action', coalesce((select jsonb_object_agg(action, n) from
      (select action, count(*) n from public.scan_feedback group by action) a), '{}'::jsonb),
    'auto_accept_confirmed', (select count(*) from public.scan_feedback where action='confirmed_top1'),
    'corrections', (select count(*) from public.scan_feedback where action in ('picked_candidate','corrected_search')),
    'manual_after_fail', (select count(*) from public.scan_feedback where action='corrected_search'),
    'rejected_none', (select count(*) from public.scan_feedback where action='rejected_none'),
    'by_category', coalesce((select jsonb_agg(row_to_json(t)) from
      (select coalesce(category,'unknown') category, count(*) feedback,
              count(*) filter (where action='confirmed_top1') confirmed,
              count(*) filter (where action in ('picked_candidate','corrected_search')) corrected
         from public.scan_feedback group by 1 order by 2 desc) t), '[]'::jsonb),
    'exemplars', coalesce((select jsonb_object_agg(status, n) from
      (select status, count(*) n from public.scan_exemplars group by status) e), '{}'::jsonb),
    'exemplars_active_cards', (select count(distinct card_id) from public.scan_exemplars where status='active')
  );
end $$;

create or replace function public.founder_exemplar_set_status(p_id uuid, p_active boolean)
returns text language plpgsql volatile security definer
set search_path = public, pg_temp as $$
declare v_actor public.profiles%rowtype;
begin
  v_actor := public.founder_admin_actor();
  if p_active then
    update public.scan_exemplars set status='active', activation_reason='founder_approved',
      updated_at=now() where id=p_id and embedding is not null and status<>'active';
  else
    update public.scan_exemplars set status='deactivated', activation_reason='founder_deactivated',
      updated_at=now() where id=p_id;
  end if;
  return (select status from public.scan_exemplars where id=p_id);
end $$;

create or replace function public.founder_exemplar_list(p_status text default 'pending_review', p_limit integer default 20)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare v_actor public.profiles%rowtype;
begin
  v_actor := public.founder_admin_actor();
  return coalesce((select jsonb_agg(row_to_json(t)) from
    (select e.id, e.status, e.activation_reason, e.created_at, e.category,
            c.subject_name, c.card_number, p.username
       from public.scan_exemplars e
       join public.cards c on c.id=e.card_id
       left join public.profiles p on p.id=e.user_id
      where e.status = p_status
      order by e.created_at desc limit least(greatest(p_limit,1),100)) t), '[]'::jsonb);
end $$;

revoke all on function public.founder_scanner_learning_stats() from public, anon;
revoke all on function public.founder_exemplar_set_status(uuid,boolean) from public, anon;
revoke all on function public.founder_exemplar_list(text,integer) from public, anon;
grant execute on function public.founder_scanner_learning_stats() to authenticated;
grant execute on function public.founder_exemplar_set_status(uuid,boolean) to authenticated;
grant execute on function public.founder_exemplar_list(text,integer) to authenticated;

-- ---------- match_cards: add active exemplars (0036 body + exemplar union) ----------
create or replace function public.match_cards(p_embedding vector, p_set_ids uuid[] default null)
returns table(card_id uuid,set_id uuid,card_number text,subject_name text,similarity double precision,margin double precision)
language plpgsql stable set search_path to 'public','extensions','pg_temp'
as $function$
begin
  perform set_config('hnsw.ef_search','200',true);
  perform set_config('hnsw.iterative_scan','relaxed_order',true);
  perform set_config('hnsw.max_scan_tuples','50000',true);
  if p_set_ids is not null and cardinality(p_set_ids) <= 3 then
    return query
    with scoped as materialized (
      select c.id card_id,c.set_id,c.card_number,c.subject_name,
             (1-(ci.embedding operator(extensions.<=>) p_embedding))::double precision sim
      from public.cards c join public.card_images ci on ci.card_id=c.id
      where ci.embedding is not null and c.set_id = any(p_set_ids)
      union all
      select c.id,c.set_id,c.card_number,c.subject_name,
             (1-(e.embedding operator(extensions.<=>) p_embedding))::double precision
      from public.cards c join public.scan_exemplars e on e.card_id=c.id
      where e.status='active' and e.embedding is not null and c.set_id = any(p_set_ids)
    ), best as (
      select distinct on (scoped.card_id) scoped.card_id,scoped.set_id,scoped.card_number,scoped.subject_name,scoped.sim
      from scoped order by scoped.card_id,scoped.sim desc
    ), top3 as (select * from best order by sim desc limit 3),
    ranked as (select *,row_number() over(order by sim desc) rn from top3),
    top2 as (select max(sim) filter(where rn=1) s1,max(sim) filter(where rn=2) s2 from ranked)
    select r.card_id,r.set_id,r.card_number,r.subject_name,r.sim,
           case when t.s2 is null then null else t.s1-t.s2 end
    from ranked r cross join top2 t order by r.rn;
    return;
  end if;
  if p_set_ids is null or cardinality(p_set_ids) > 50 then
    return query
    with hnsw_candidates as materialized (
      select ci.card_id, (1-(ci.embedding operator(extensions.<=>) p_embedding))::double precision sim
      from public.card_images ci
      where ci.embedding is not null
      order by ci.embedding operator(extensions.<=>) p_embedding
      limit 20
    ),
    exact_small as materialized (
      select s.card_id, (1-s.dist)::double precision sim from (
        select ci.card_id, (ci.embedding operator(extensions.<=>) p_embedding) dist
        from public.cards c
        join public.card_images ci on ci.card_id=c.id
        where ci.embedding is not null
          and c.category in ('baseball','digimon','football','lorcana','soccer','yugioh')
        offset 0
      ) s order by s.dist limit 20
    ),
    exemplar_candidates as materialized (
      select e.card_id, (1-(e.embedding operator(extensions.<=>) p_embedding))::double precision sim
      from public.scan_exemplars e
      where e.status='active' and e.embedding is not null
      order by e.embedding operator(extensions.<=>) p_embedding
      limit 20
    ),
    candidates as (
      select * from hnsw_candidates
      union all select * from exact_small
      union all select * from exemplar_candidates
    ),
    joined as (
      select c.id card_id,c.set_id,c.card_number,c.subject_name,cand.sim
      from candidates cand join public.cards c on c.id=cand.card_id
    ),
    best as (
      select distinct on (joined.card_id) joined.card_id,joined.set_id,joined.card_number,joined.subject_name,joined.sim
      from joined order by joined.card_id,joined.sim desc
    ),
    top3 as (select * from best order by sim desc limit 3),
    ranked as (select *,row_number() over(order by sim desc) rn from top3),
    top2 as (select max(sim) filter(where rn=1) s1,max(sim) filter(where rn=2) s2 from ranked)
    select r.card_id,r.set_id,r.card_number,r.subject_name,r.sim,
           case when t.s2 is null then null else t.s1-t.s2 end
    from ranked r cross join top2 t order by r.rn;
    return;
  end if;
  return query
  with hnsw_candidates as materialized (
    select ci.card_id, (1-(ci.embedding operator(extensions.<=>) p_embedding))::double precision sim
    from public.card_images ci
    where ci.embedding is not null
    order by ci.embedding operator(extensions.<=>) p_embedding
    limit 20
  ),
  exact_small as materialized (
    select s.card_id, (1-s.dist)::double precision sim from (
      select ci.card_id, (ci.embedding operator(extensions.<=>) p_embedding) dist
      from public.cards c
      join public.card_images ci on ci.card_id=c.id
      where ci.embedding is not null
        and c.category in ('baseball','digimon','football','lorcana','soccer','yugioh')
        and c.set_id = any(p_set_ids)
      offset 0
    ) s order by s.dist limit 20
  ),
  exemplar_candidates as materialized (
    select e.card_id, (1-(e.embedding operator(extensions.<=>) p_embedding))::double precision sim
    from public.scan_exemplars e
    where e.status='active' and e.embedding is not null
    order by e.embedding operator(extensions.<=>) p_embedding
    limit 20
  ),
  candidates as (
    select * from hnsw_candidates
    union all select * from exact_small
    union all select * from exemplar_candidates
  ),
  joined as (
    select c.id card_id,c.set_id,c.card_number,c.subject_name,cand.sim
    from candidates cand join public.cards c on c.id=cand.card_id
    where c.set_id = any(p_set_ids)
  ),
  best as (
    select distinct on (joined.card_id) joined.card_id,joined.set_id,joined.card_number,joined.subject_name,joined.sim
    from joined order by joined.card_id,joined.sim desc
  ),
  top3 as (select * from best order by sim desc limit 3),
  ranked as (select *,row_number() over(order by sim desc) rn from top3),
  top2 as (select max(sim) filter(where rn=1) s1,max(sim) filter(where rn=2) s2 from ranked)
  select r.card_id,r.set_id,r.card_number,r.subject_name,r.sim,
         case when t.s2 is null then null else t.s1-t.s2 end
  from ranked r cross join top2 t order by r.rn;
end;
$function$;
grant execute on function public.match_cards(vector,uuid[]) to anon,authenticated,service_role;

-- Worker may read card-scans objects to embed exemplars after the client's
-- signed URL expires (mirrors card_scans_delete_worker from 0017).
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='storage'
    and tablename='objects' and policyname='card_scans_select_worker') then
    create policy card_scans_select_worker on storage.objects
      for select to authenticated
      using (bucket_id='card-scans'
        and (auth.jwt() ->> 'email') = 'cardvault-worker@example.invalid');
  end if;
end $$;
