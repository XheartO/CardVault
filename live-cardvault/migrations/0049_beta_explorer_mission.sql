-- 0049: Beta Explorer Challenge (Travis Dec 30 2026; ChatGPT handoff Dec 29).
-- Identify 20 distinct server-verified cards in 7 days, at least 5 of them
-- hard-to-identify. Reward: permanent Beta Explorer badge + 250 XP.
-- Anti-farm: distinct card_id primary key per user, server-verified scans
-- only (OCR-verified, auto-accepted, or user-confirmed via save), scans
-- counted only inside the mission window, explicit start so the 7-day
-- clock never starts by accident. Client never sends counts or XP.
-- Worker RPC grants untouched; nothing granted to anon.

create table if not exists public.beta_explorer_missions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  completed_at timestamptz,
  xp_awarded_at timestamptz
);
create table if not exists public.beta_explorer_cards (
  user_id uuid not null references public.beta_explorer_missions(user_id) on delete cascade,
  card_id uuid not null references public.cards(id),
  scan_session_id uuid references public.scan_sessions(id) on delete set null,
  is_hard boolean not null default false,
  counted_at timestamptz not null default now(),
  primary key (user_id, card_id)
);
alter table public.beta_explorer_missions enable row level security;
alter table public.beta_explorer_cards enable row level security;
revoke all on public.beta_explorer_missions, public.beta_explorer_cards from public, anon, authenticated;

alter table public.progression_achievements drop constraint if exists progression_achievements_kind_check;
alter table public.progression_achievements add constraint progression_achievements_kind_check
  check (kind = any (array['cards_collected','cards_identified','check_in_days','streak_days','total_xp','beta_explorer']));

insert into public.progression_achievements (code, name, description, kind, threshold, bonus_xp, track, flair, sort)
values ('beta_explorer', 'Beta Explorer', 'Identified 20 distinct cards (5 hard) in the 7-day Beta Explorer Challenge', 'beta_explorer', 1, 0, 'daily', '🧭', 25)
on conflict (code) do update set name=excluded.name, description=excluded.description,
  kind=excluded.kind, threshold=excluded.threshold, flair=excluded.flair, sort=excluded.sort;

-- Teach progression stats the mission kind so progress_sync can unlock the
-- badge (threshold 1 = mission completed) and show it in the badge list.
create or replace function public._progress_stats(p_uid uuid, p_today date)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  with L as (select coalesce(public._progress_launch(), 'infinity'::timestamptz) as t)
  select jsonb_build_object(
    'cards_collected',  (select count(*) from (
                           select ci.card_id from public.collection_items ci
                           join public.cards c on c.id = ci.card_id and c.set_id is not null and c.card_number is not null
                           where ci.user_id = p_uid group by ci.card_id
                           having min(ci.created_at) >= (select t from L)) x),
    'cards_identified', (select count(distinct s.identified_card_id) from public.scan_sessions s
                           join public.cards c on c.id = s.identified_card_id and c.set_id is not null and c.card_number is not null
                           where s.user_id = p_uid and s.status = 'done' and s.identified_card_id is not null
                             and (s.ocr_verified or coalesce(s.candidates->>'auto_accept','') = 'true')
                             and coalesce(s.completed_at, s.created_at) >= (select t from L)),
    'check_in_days',    (select count(*) from public.progression_days where user_id = p_uid),
    'streak_days',      (select longest_streak from public._progress_streak(p_uid, p_today)),
    'total_xp',         (select coalesce(sum(xp), 0) from public.progression_events where user_id = p_uid),
    'beta_explorer',    (select count(*) from public.beta_explorer_missions
                           where user_id = p_uid and completed_at is not null)
  )
$$;

create or replace function public._beta_explorer_summary(p_uid uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_m public.beta_explorer_missions%rowtype; v_n int; v_h int; v_eligible boolean;
begin
  select coalesce(p.beta_admitted_at is not null or p.is_beta_tester or p.is_founder, false)
    into v_eligible from public.profiles p where p.id = p_uid;
  select * into v_m from public.beta_explorer_missions where user_id = p_uid;
  if not found then
    return jsonb_build_object('status','not_started','eligible',coalesce(v_eligible,false),
      'distinct_count',0,'hard_count',0,'target_distinct',20,'target_hard',5,
      'xp_reward',250,'started_at',null,'ends_at',null,'completed_at',null);
  end if;
  select count(*), count(*) filter (where is_hard) into v_n, v_h
    from public.beta_explorer_cards where user_id = p_uid;
  return jsonb_build_object(
    'status', case when v_m.completed_at is not null then 'completed'
                   when now() > v_m.ends_at then 'expired' else 'active' end,
    'eligible', coalesce(v_eligible,false),
    'distinct_count', v_n, 'hard_count', v_h,
    'target_distinct', 20, 'target_hard', 5, 'xp_reward', 250,
    'started_at', v_m.started_at, 'ends_at', v_m.ends_at,
    'completed_at', v_m.completed_at);
end $$;
revoke all on function public._beta_explorer_summary(uuid) from public, anon, authenticated;

create or replace function public._beta_explorer_sync(p_uid uuid)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_m public.beta_explorer_missions%rowtype; v_n int; v_h int;
begin
  perform pg_advisory_xact_lock(hashtextextended('beta-explorer:' || p_uid::text, 0));
  select * into v_m from public.beta_explorer_missions where user_id = p_uid for update;
  if not found or v_m.completed_at is not null then
    return public._beta_explorer_summary(p_uid);
  end if;
  -- Count distinct server-verified identifications inside the window.
  -- Hard = picker needed (not auto-accepted), low confidence, or thin margin.
  insert into public.beta_explorer_cards (user_id, card_id, scan_session_id, is_hard)
  select p_uid, s.identified_card_id,
         (array_agg(s.id order by coalesce(s.completed_at, s.created_at)))[1],
         bool_or(coalesce(s.candidates->>'auto_accept','') <> 'true'
                 or coalesce(s.confidence, 1) < 0.90
                 or (s.match_margin is not null and s.match_margin < 0.05))
    from public.scan_sessions s
    join public.cards c on c.id = s.identified_card_id
     and c.set_id is not null and c.card_number is not null
   where s.user_id = p_uid and s.status = 'done' and s.identified_card_id is not null
     and coalesce(s.completed_at, s.created_at) >= v_m.started_at
     and coalesce(s.completed_at, s.created_at) <= least(v_m.ends_at, now())
     and (s.ocr_verified
          or coalesce(s.candidates->>'auto_accept','') = 'true'
          or exists (select 1 from public.scan_feedback f
                      where f.scan_session_id = s.id and f.user_id = p_uid
                        and f.action = 'saved_to_collection'
                        and f.chosen_card_id = s.identified_card_id))
   group by s.identified_card_id
  on conflict (user_id, card_id) do update
     set is_hard = public.beta_explorer_cards.is_hard or excluded.is_hard;
  select count(*), count(*) filter (where is_hard) into v_n, v_h
    from public.beta_explorer_cards where user_id = p_uid;
  if v_n >= 20 and v_h >= 5 and now() <= v_m.ends_at then
    update public.beta_explorer_missions
       set completed_at = now(), xp_awarded_at = now() where user_id = p_uid;
    insert into public.user_achievements (user_id, code)
    values (p_uid, 'beta_explorer') on conflict do nothing;
    insert into public.progression_events (user_id, event_key, event_type, track, xp, occurred_on)
    values (p_uid, 'mission:beta_explorer', 'beta_explorer_mission', 'daily', 250,
            public._progress_day(public._progress_now(), public._progress_tz(p_uid)))
    on conflict (user_id, event_key) do nothing;
  end if;
  return public._beta_explorer_summary(p_uid);
end $$;
revoke all on function public._beta_explorer_sync(uuid) from public, anon, authenticated;

create or replace function public.get_beta_explorer_mission()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  return public._beta_explorer_summary(auth.uid());
end $$;

create or replace function public.start_beta_explorer_mission()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_eligible boolean;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  select coalesce(p.beta_admitted_at is not null or p.is_beta_tester or p.is_founder, false)
    into v_eligible from public.profiles p where p.id = v_uid;
  if not coalesce(v_eligible, false) then
    raise exception 'Beta Explorer is for admitted beta members' using errcode = '42501';
  end if;
  insert into public.beta_explorer_missions (user_id, started_at, ends_at)
  values (v_uid, now(), now() + interval '7 days')
  on conflict (user_id) do nothing;
  return public._beta_explorer_sync(v_uid);
end $$;

create or replace function public.sync_beta_explorer_mission()
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  return public._beta_explorer_sync(auth.uid());
end $$;

revoke all on function public.get_beta_explorer_mission() from public, anon;
revoke all on function public.start_beta_explorer_mission() from public, anon;
revoke all on function public.sync_beta_explorer_mission() from public, anon;
grant execute on function public.get_beta_explorer_mission() to authenticated;
grant execute on function public.start_beta_explorer_mission() to authenticated;
grant execute on function public.sync_beta_explorer_mission() to authenticated;
