-- 0041: scanner learning layer 2 (Dec 27, 2026). Travis approved
-- "Build the next learning layer": negative learning + confidence
-- calibration, on top of 0040.
--
-- NEGATIVE LEARNING: a correction (chosen != predicted top-1) or a
-- rejected_none with a prediction stores a negative exemplar: the scan
-- photo embedding tagged "NOT this rejected card" (card_id = rejected,
-- chosen_card_id = what it actually was, null for rejected_none).
-- match_cards penalizes a candidate whose card has an active negative
-- exemplar very similar to the query photo (cosine > 0.90): bounded
-- penalty up to 0.08, scaled by closeness. Never hard-deletes a
-- candidate. Worker OCR name+number boost (up to 0.12-0.14 in rerank)
-- outweighs the max penalty, so strong OCR support restores a demoted
-- card. Same anti-poisoning activation as positives (founder immediate;
-- OCR-disagree; corroboration by a different user; founder approval),
-- cap 20 active negatives per rejected card, reversible status flag.
--
-- CONFIDENCE CALIBRATION: labeled outcomes (one per session, correction/
-- rejection wins over save) -> per-category + global reliability buckets
-- and an auto-accept threshold targeting >=98% precision among labeled
-- outcomes at/above it. Min 30 labeled samples per category (else global
-- if it has 30, else default 0.85 unchanged). Floor 0.82 (never loosen
-- below), ceiling 0.95. Refreshed on feedback insert throttled to
-- 10 minutes, founder-triggerable, and once here. Worker reads
-- get_scan_calibration() (cached) and applies the category threshold in
-- decide_auto_accept; OCR-agree exception (0.78 + name+number) unchanged.
--
-- Additive. Worker RPCs claim_next_scan/complete_scan/fail_scan/
-- requeue_stale_scans untouched, never re-granted.

-- ---------- negative exemplars ----------
alter table public.scan_exemplars
  add column if not exists polarity text not null default 'positive'
    check (polarity in ('positive','negative')),
  add column if not exists chosen_card_id uuid references public.cards(id) on delete set null;

alter table public.scan_exemplars
  drop constraint if exists scan_exemplars_scan_session_id_card_id_key;
create unique index if not exists scan_exemplars_session_card_polarity_idx
  on public.scan_exemplars (scan_session_id, card_id, polarity);
drop index if exists public.scan_exemplars_hash_idx;
create unique index if not exists scan_exemplars_hash_idx
  on public.scan_exemplars (card_id, photo_hash, polarity) where photo_hash is not null;
create index if not exists scan_exemplars_negative_idx
  on public.scan_exemplars (card_id) where polarity='negative' and status='active';

-- Backfill predicted fields on pre-0040 feedback from its session so
-- calibration can use the earliest labeled outcomes too.
update public.scan_feedback f set
  predicted_card_id = coalesce(f.predicted_card_id, s.identified_card_id),
  predicted_confidence = coalesce(f.predicted_confidence, s.confidence),
  photo_url = coalesce(f.photo_url, s.photo_url),
  category = coalesce(f.category, (select c.category from public.cards c
                                   where c.id = coalesce(f.chosen_card_id, s.identified_card_id)))
from public.scan_sessions s
where s.id = f.scan_session_id
  and (f.predicted_card_id is null or f.predicted_confidence is null);

-- ---------- calibration table ----------
create table if not exists public.scan_calibration (
  category text primary key,
  samples integer not null default 0,
  correct integer not null default 0,
  threshold numeric,
  precision_at_threshold numeric,
  samples_at_threshold integer,
  buckets jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.scan_calibration enable row level security;
revoke all on public.scan_calibration from public, anon, authenticated;

create or replace function public.scan_calibration_refresh()
returns integer language plpgsql volatile security definer
set search_path = public, pg_temp as $$
declare
  v_cat text; v_samples integer; v_correct integer;
  v_t numeric; v_best_t numeric; v_best_prec numeric; v_best_n integer;
  v_n_above integer; v_corr_above integer; v_prec numeric;
  v_buckets jsonb; v_rows integer := 0;
begin
  -- One labeled outcome per session; correction/rejection beats save.
  drop table if exists _labeled;
  create temp table _labeled on commit drop as
  select distinct on (f.scan_session_id)
    coalesce(f.category, pc.category, 'unknown') as category,
    f.predicted_confidence::double precision as conf,
    (f.action <> 'rejected_none' and f.chosen_card_id = f.predicted_card_id) as correct
  from public.scan_feedback f
  left join public.cards pc on pc.id = f.predicted_card_id
  where f.action in ('confirmed_top1','picked_candidate','corrected_search',
                     'rejected_none','saved_to_collection')
    and f.predicted_card_id is not null and f.predicted_confidence is not null
  order by f.scan_session_id,
    case f.action when 'rejected_none' then 0 when 'corrected_search' then 1
                  when 'picked_candidate' then 2 when 'confirmed_top1' then 3
                  else 4 end, f.created_at;

  for v_cat in
    select distinct category from _labeled
    union select '__global__'
  loop
    select count(*), count(*) filter (where correct) into v_samples, v_correct
      from _labeled where v_cat='__global__' or category=v_cat;
    select coalesce(jsonb_agg(b order by b->>'lo'), '[]'::jsonb) into v_buckets from (
      select jsonb_build_object(
        'lo', lo, 'hi', hi,
        'n', count(l.*),
        'correct', count(l.*) filter (where l.correct),
        'accuracy', case when count(l.*)>0
          then round((count(l.*) filter (where l.correct))::numeric/count(l.*),4) end
      ) b
      from (values (0.0,0.70),(0.70,0.78),(0.78,0.85),(0.85,0.90),(0.90,0.95),(0.95,1.01)) as r(lo,hi)
      left join _labeled l on l.conf>=r.lo and l.conf<r.hi
        and (v_cat='__global__' or l.category=v_cat)
      group by r.lo, r.hi
    ) s;
    v_best_t := null; v_best_prec := null; v_best_n := null;
    if v_samples >= 30 then
      v_t := 0.82;
      while v_t <= 0.97 loop
        select count(*), count(*) filter (where correct)
          into v_n_above, v_corr_above
          from _labeled
         where conf >= v_t and (v_cat='__global__' or category=v_cat);
        if v_n_above >= 15 then
          v_prec := v_corr_above::numeric / v_n_above;
          if v_prec >= 0.98 then
            v_best_t := v_t; v_best_prec := round(v_prec,4); v_best_n := v_n_above;
            exit;
          end if;
        end if;
        v_t := v_t + 0.01;
      end loop;
      if v_best_t is null then
        -- No threshold up to 0.97 reaches 98% precision on enough data:
        -- tighten to the ceiling rather than auto-accepting wrong cards.
        v_best_t := 0.95;
        select count(*), count(*) filter (where correct)
          into v_best_n, v_corr_above
          from _labeled
         where conf >= 0.95 and (v_cat='__global__' or category=v_cat);
        v_best_prec := case when v_best_n>0
          then round(v_corr_above::numeric/v_best_n,4) end;
      end if;
    end if;
    insert into public.scan_calibration
      (category, samples, correct, threshold, precision_at_threshold,
       samples_at_threshold, buckets, updated_at)
    values (v_cat, v_samples, v_correct, v_best_t, v_best_prec, v_best_n,
            v_buckets, now())
    on conflict (category) do update set
      samples=excluded.samples, correct=excluded.correct,
      threshold=excluded.threshold,
      precision_at_threshold=excluded.precision_at_threshold,
      samples_at_threshold=excluded.samples_at_threshold,
      buckets=excluded.buckets, updated_at=now();
    v_rows := v_rows + 1;
  end loop;
  return v_rows;
end $$;
revoke all on function public.scan_calibration_refresh() from public, anon, authenticated;

create or replace function public.get_scan_calibration()
returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'default_threshold', 0.85, 'floor', 0.82, 'ceiling', 0.95,
    'min_samples', 30, 'target_precision', 0.98,
    'categories', coalesce((select jsonb_object_agg(category, jsonb_build_object(
        'samples', samples, 'correct', correct, 'threshold', threshold,
        'precision_at_threshold', precision_at_threshold,
        'samples_at_threshold', samples_at_threshold,
        'buckets', buckets, 'updated_at', updated_at))
      from public.scan_calibration), '{}'::jsonb));
$$;
revoke all on function public.get_scan_calibration() from public, anon;
grant execute on function public.get_scan_calibration() to authenticated;

create or replace function public.founder_scan_calibration_refresh()
returns integer language plpgsql volatile security definer
set search_path = public, pg_temp as $$
declare v_actor public.profiles%rowtype;
begin
  v_actor := public.founder_admin_actor();
  return public.scan_calibration_refresh();
end $$;
revoke all on function public.founder_scan_calibration_refresh() from public, anon;
grant execute on function public.founder_scan_calibration_refresh() to authenticated;

-- ---------- exemplar evaluation: polarity-aware ----------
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
  elsif v_ex.polarity = 'positive' and exists (
    select 1 from public.scan_sessions s
    join public.cards c on c.id = v_ex.card_id
    where s.id = v_ex.scan_session_id
      and coalesce(s.candidates->'ocr'->>'verdict','') = 'agree'
      and (s.identified_card_id = v_ex.card_id
           or coalesce(s.candidates->'ocr'->>'number','') = coalesce(c.card_number,''))
  ) then
    v_reason := 'ocr_agree';
  elsif v_ex.polarity = 'negative' and exists (
    select 1 from public.scan_sessions s
    where s.id = v_ex.scan_session_id
      and coalesce(s.candidates->'ocr'->>'verdict','') = 'disagree'
  ) then
    -- OCR read a different card number than the rejected prediction:
    -- independent evidence the prediction was wrong.
    v_reason := 'ocr_disagree';
  end if;
  select count(distinct e.user_id) into v_corr
    from public.scan_exemplars e
   where e.card_id = v_ex.card_id and e.polarity = v_ex.polarity
     and e.id <> p_id and e.user_id <> v_ex.user_id
     and e.embedding is not null and e.status in ('active','pending_review')
     and (1 - (e.embedding operator(extensions.<=>) v_ex.embedding)) >= 0.90;
  if v_reason is null and v_corr >= 1 then
    v_reason := 'corroborated';
    update public.scan_exemplars e set status='active',
      activation_reason='corroborated', updated_at=now()
     where e.card_id = v_ex.card_id and e.polarity = v_ex.polarity
       and e.id <> p_id and e.user_id <> v_ex.user_id
       and e.status='pending_review' and e.embedding is not null
       and (1 - (e.embedding operator(extensions.<=>) v_ex.embedding)) >= 0.90;
  end if;
  if v_reason is null then
    update public.scan_exemplars set status='pending_review',
      activation_reason=null, corroborations=v_corr, updated_at=now() where id=p_id;
    return 'pending_review';
  end if;
  select count(*) into v_active from public.scan_exemplars
   where card_id=v_ex.card_id and polarity=v_ex.polarity
     and status='active' and id <> p_id;
  if v_active >= 20 then
    update public.scan_exemplars set status='deactivated',
      activation_reason='cap_evicted', updated_at=now()
     where id = (select e.id from public.scan_exemplars e
                  join public.profiles p on p.id=e.user_id
                  where e.card_id=v_ex.card_id and e.polarity=v_ex.polarity
                    and e.status='active' and e.id <> p_id
                    and not coalesce(p.is_founder,false)
                  order by e.created_at asc limit 1);
  end if;
  update public.scan_exemplars set status='active', activation_reason=v_reason,
    corroborations=v_corr, updated_at=now() where id=p_id;
  return 'active';
end $$;
revoke all on function public.scan_exemplar_evaluate(uuid) from public, anon, authenticated;

-- complete_exemplar: dedupe within same polarity (a photo can be both a
-- positive for the chosen card and a negative for the rejected card).
create or replace function public.complete_exemplar(
  p_id uuid, p_embedding extensions.vector, p_photo_hash text)
returns text language plpgsql volatile security definer
set search_path = public, extensions, pg_temp as $$
declare v_card uuid; v_pol text; v_dup uuid;
begin
  perform public.assert_scan_worker();
  if p_embedding is null or extensions.vector_dims(p_embedding) <> 768 then
    raise exception 'exemplar embedding must be 768-dim' using errcode='22023';
  end if;
  select card_id, polarity into v_card, v_pol from public.scan_exemplars where id=p_id;
  if v_card is null then raise exception 'exemplar not found' using errcode='P0002'; end if;
  select e.id into v_dup from public.scan_exemplars e
   where e.card_id=v_card and e.polarity=v_pol and e.id<>p_id
     and p_photo_hash is not null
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
revoke all on function public.complete_exemplar(uuid,extensions.vector,text) from public, anon;
grant execute on function public.complete_exemplar(uuid,extensions.vector,text) to authenticated;
-- record_scan_feedback v3: + negative exemplar + calibration refresh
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
    on conflict (scan_session_id, card_id, polarity) do nothing;
  end if;

  -- 0041 negative learning: the prediction was wrong (correction to a
  -- different card, or rejected outright) -> negative exemplar for the
  -- predicted card, embedding the same photo via the same worker queue.
  if v_predicted is not null and v_sess.photo_url is not null
     and ((p_action in ('picked_candidate','corrected_search','saved_to_collection')
           and p_chosen_card_id is not null and p_chosen_card_id <> v_predicted)
          or p_action = 'rejected_none') then
    insert into public.scan_exemplars (
      feedback_id, scan_session_id, user_id, card_id, chosen_card_id,
      category, photo_url, polarity)
    values (v_id, p_scan_session_id, v_uid, v_predicted, p_chosen_card_id,
            v_category, v_sess.photo_url, 'negative')
    on conflict (scan_session_id, card_id, polarity) do nothing;
  end if;

  -- 0041 calibration refresh, throttled to once per 10 minutes.
  if not exists (select 1 from public.scan_calibration
                  where updated_at > now() - interval '10 minutes') then
    perform public.scan_calibration_refresh();
  end if;
  return v_id;
end $$;
revoke all on function public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text) from public, anon;
grant execute on function public.record_scan_feedback(uuid,text,uuid,uuid,integer,boolean,text) to authenticated;

-- ---------- founder stats: + negatives + calibration ----------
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
      (select status, count(*) n from public.scan_exemplars
        where polarity='positive' group by status) e), '{}'::jsonb),
    'negative_exemplars', coalesce((select jsonb_object_agg(status, n) from
      (select status, count(*) n from public.scan_exemplars
        where polarity='negative' group by status) e), '{}'::jsonb),
    'exemplars_active_cards', (select count(distinct card_id) from public.scan_exemplars
      where status='active' and polarity='positive'),
    'negative_active_cards', (select count(distinct card_id) from public.scan_exemplars
      where status='active' and polarity='negative'),
    'calibration', coalesce((select jsonb_agg(row_to_json(t)) from
      (select category, samples, correct, threshold,
              precision_at_threshold, samples_at_threshold, buckets, updated_at
         from public.scan_calibration
        order by (category='__global__') desc, samples desc) t), '[]'::jsonb)
  );
end $$;
revoke all on function public.founder_scanner_learning_stats() from public, anon;
grant execute on function public.founder_scanner_learning_stats() to authenticated;

create or replace function public.founder_exemplar_list(p_status text default 'pending_review', p_limit integer default 20)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare v_actor public.profiles%rowtype;
begin
  v_actor := public.founder_admin_actor();
  return coalesce((select jsonb_agg(row_to_json(t)) from
    (select e.id, e.status, e.activation_reason, e.created_at, e.category,
            e.polarity, c.subject_name, c.card_number, p.username,
            cc.subject_name as chosen_subject_name,
            cc.card_number as chosen_card_number
       from public.scan_exemplars e
       join public.cards c on c.id=e.card_id
       left join public.cards cc on cc.id=e.chosen_card_id
       left join public.profiles p on p.id=e.user_id
      where e.status = p_status
      order by e.created_at desc limit least(greatest(p_limit,1),100)) t), '[]'::jsonb);
end $$;
revoke all on function public.founder_exemplar_list(text,integer) from public, anon;
grant execute on function public.founder_exemplar_list(text,integer) to authenticated;

-- Initial calibration from existing labeled feedback.
select public.scan_calibration_refresh();
-- match_cards: 0040 body + positive-only exemplar union, bounded
-- negative-exemplar penalty (max 0.08, cosine>0.90), category returned
-- for calibration thresholds. Return type changes -> drop first.
drop function if exists public.match_cards(vector,uuid[]);
create or replace function public.match_cards(p_embedding vector, p_set_ids uuid[] default null)
returns table(card_id uuid,set_id uuid,card_number text,subject_name text,similarity double precision,margin double precision,category text)
language plpgsql stable set search_path to 'public','extensions','pg_temp'
as $function$
begin
  perform set_config('hnsw.ef_search','200',true);
  perform set_config('hnsw.iterative_scan','relaxed_order',true);
  perform set_config('hnsw.max_scan_tuples','50000',true);
  if p_set_ids is not null and cardinality(p_set_ids) <= 3 then
    return query
    with scoped as materialized (
      select c.id card_id,c.set_id,c.card_number,c.subject_name,c.category,
             (1-(ci.embedding operator(extensions.<=>) p_embedding))::double precision sim
      from public.cards c join public.card_images ci on ci.card_id=c.id
      where ci.embedding is not null and c.set_id = any(p_set_ids)
      union all
      select c.id,c.set_id,c.card_number,c.subject_name,c.category,
             (1-(e.embedding operator(extensions.<=>) p_embedding))::double precision
      from public.cards c join public.scan_exemplars e on e.card_id=c.id
      where e.status='active' and e.polarity='positive' and e.embedding is not null and c.set_id = any(p_set_ids)
    ), best as (
      select distinct on (scoped.card_id) scoped.card_id,scoped.set_id,scoped.card_number,scoped.subject_name,scoped.category,scoped.sim
      from scoped order by scoped.card_id,scoped.sim desc
    ), penalized as (
      select b.card_id,b.set_id,b.card_number,b.subject_name,b.category,
        b.sim - coalesce((select case when n.maxcos > 0.90
            then 0.08 * least(1.0, (n.maxcos - 0.90) / 0.10) else 0 end
          from (select max(1-(e.embedding operator(extensions.<=>) p_embedding)) maxcos
                  from public.scan_exemplars e
                 where e.card_id=b.card_id and e.polarity='negative'
                   and e.status='active' and e.embedding is not null) n), 0) sim
      from best b
    ), top3 as (select * from penalized order by sim desc limit 3),
    ranked as (select *,row_number() over(order by sim desc) rn from top3),
    top2 as (select max(sim) filter(where rn=1) s1,max(sim) filter(where rn=2) s2 from ranked)
    select r.card_id,r.set_id,r.card_number,r.subject_name,r.sim,
           case when t.s2 is null then null else t.s1-t.s2 end, r.category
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
      where e.status='active' and e.polarity='positive' and e.embedding is not null
      order by e.embedding operator(extensions.<=>) p_embedding
      limit 20
    ),
    candidates as (
      select * from hnsw_candidates
      union all select * from exact_small
      union all select * from exemplar_candidates
    ),
    joined as (
      select c.id card_id,c.set_id,c.card_number,c.subject_name,c.category,cand.sim
      from candidates cand join public.cards c on c.id=cand.card_id
    ),
    best as (
      select distinct on (joined.card_id) joined.card_id,joined.set_id,joined.card_number,joined.subject_name,joined.category,joined.sim
      from joined order by joined.card_id,joined.sim desc
    ),
    penalized as (
      select b.card_id,b.set_id,b.card_number,b.subject_name,b.category,
        b.sim - coalesce((select case when n.maxcos > 0.90
            then 0.08 * least(1.0, (n.maxcos - 0.90) / 0.10) else 0 end
          from (select max(1-(e.embedding operator(extensions.<=>) p_embedding)) maxcos
                  from public.scan_exemplars e
                 where e.card_id=b.card_id and e.polarity='negative'
                   and e.status='active' and e.embedding is not null) n), 0) sim
      from best b
    ), top3 as (select * from penalized order by sim desc limit 3),
    ranked as (select *,row_number() over(order by sim desc) rn from top3),
    top2 as (select max(sim) filter(where rn=1) s1,max(sim) filter(where rn=2) s2 from ranked)
    select r.card_id,r.set_id,r.card_number,r.subject_name,r.sim,
           case when t.s2 is null then null else t.s1-t.s2 end, r.category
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
    where e.status='active' and e.polarity='positive' and e.embedding is not null
    order by e.embedding operator(extensions.<=>) p_embedding
    limit 20
  ),
  candidates as (
    select * from hnsw_candidates
    union all select * from exact_small
    union all select * from exemplar_candidates
  ),
  joined as (
    select c.id card_id,c.set_id,c.card_number,c.subject_name,c.category,cand.sim
    from candidates cand join public.cards c on c.id=cand.card_id
    where c.set_id = any(p_set_ids)
  ),
  best as (
    select distinct on (joined.card_id) joined.card_id,joined.set_id,joined.card_number,joined.subject_name,joined.category,joined.sim
    from joined order by joined.card_id,joined.sim desc
  ),
  penalized as (
      select b.card_id,b.set_id,b.card_number,b.subject_name,b.category,
        b.sim - coalesce((select case when n.maxcos > 0.90
            then 0.08 * least(1.0, (n.maxcos - 0.90) / 0.10) else 0 end
          from (select max(1-(e.embedding operator(extensions.<=>) p_embedding)) maxcos
                  from public.scan_exemplars e
                 where e.card_id=b.card_id and e.polarity='negative'
                   and e.status='active' and e.embedding is not null) n), 0) sim
      from best b
    ), top3 as (select * from penalized order by sim desc limit 3),
  ranked as (select *,row_number() over(order by sim desc) rn from top3),
  top2 as (select max(sim) filter(where rn=1) s1,max(sim) filter(where rn=2) s2 from ranked)
  select r.card_id,r.set_id,r.card_number,r.subject_name,r.sim,
         case when t.s2 is null then null else t.s1-t.s2 end, r.category
  from ranked r cross join top2 t order by r.rn;
end;
$function$;
grant execute on function public.match_cards(vector,uuid[]) to anon,authenticated,service_role;


-- match_cards_scoped (worker set-picker path) previously bypassed
-- exemplars entirely; delegate to match_cards so positive exemplars,
-- negative penalty, and category apply there too.
drop function if exists public.match_cards_scoped(vector,uuid[]);
create function public.match_cards_scoped(p_embedding vector, p_set_ids uuid[])
returns table(card_id uuid,set_id uuid,card_number text,subject_name text,similarity double precision,margin double precision,category text)
language sql stable set search_path to 'public','extensions','pg_temp'
as $$ select * from public.match_cards(p_embedding, p_set_ids) $$;
grant execute on function public.match_cards_scoped(vector,uuid[]) to anon,authenticated,service_role;
