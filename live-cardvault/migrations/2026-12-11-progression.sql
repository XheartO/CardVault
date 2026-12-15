-- CardVault — Dec 11, 2026: dual-track progression (XP, 2 tracks, 10 ranks,
-- streaks, achievements, flair).  NOT DEPLOYED — review and apply via Cortana.
-- (Revised in place on Dec 11 for the final configuration; it had not been
-- applied anywhere, so there is no delta to carry.)
--
-- ORDER: 1) this file  2) 2026-12-11-progression-seed.sql
--        3) when Travis says go: select public.activate_progression();
--
-- DESIGN
--  * One XP balance = sum of the user's ledger (progression_events). Two tracks
--    ('daily', 'collection') are labels on ledger rows; rank comes from the
--    total. XP is never deducted, so ranks never decrease.
--  * Server-authoritative: clients have SELECT only on their own rows. Every
--    write goes through SECURITY DEFINER functions that derive awards from
--    rows the user cannot forge (see "Verification sources" below).
--  * Idempotent: UNIQUE (user_id, event_key) + INSERT .. ON CONFLICT DO
--    NOTHING, serialized per user with an advisory lock.
--  * LAUNCH: nothing earns, records or counts until activate_progression() has
--    been run once. It stores the server's own now() as launched_at (it cannot
--    be set to another value or moved). Scans, collection adds, check-ins and
--    streak days before that moment never qualify: no retroactive XP, badges or
--    streak bonuses.
--  * TIME ZONES: the "day" for check-ins, caps and streaks is the user's local
--    day. The zone is an IANA identifier (never a fixed offset), supplied by the
--    app, validated against pg_timezone_names, and defaults to America/Phoenix.
--    To stop day-shopping, a stored zone can change at most once per 7 days.
--  * Guests: anonymous users are ordinary `authenticated` users with a
--    user_id; linking keeps the same user_id, so progress carries over.
--  * No triggers on scan_sessions, collection_items or anything existing.
--
-- VERIFICATION SOURCES
--  daily_check_in   : server clock + the user's local day. One per local day.
--  scan_identified  : scan_sessions row owned by the user, status='done',
--                     identified_card_id set, (ocr_verified OR worker
--                     auto_accept), completed after launch. Clients cannot
--                     write these columns (no UPDATE grant; insert policy
--                     forces status='pending'). One award per distinct card per
--                     local day; one award per session ever.
--  card_added_new   : first collection_items row per distinct catalog card per
--                     user, created after launch, ONCE EVER (the ledger
--                     remembers it: delete + re-add never re-awards). The card
--                     must have a set and a card number (the catalog has no
--                     "verified" flag; this is the only completeness check).
--  streak_milestone : the user's own check-in days, once per milestone per run.
--  Badges           : counted from post-launch qualifying activity only.
--  NOT IMPLEMENTED (deferred by decision): rare-card, set-completion and
--  rarity/complete-set badge rewards.
--
-- Idempotent: safe to re-run.

-- ---------------------------------------------------------------- config ---
create table if not exists public.progression_settings (
  id               boolean primary key default true check (id),   -- single row
  launched_at      timestamptz,                                  -- NULL until activate_progression()
  default_timezone text not null default 'America/Phoenix'
);
insert into public.progression_settings (id) values (true) on conflict do nothing;

create table if not exists public.progression_ranks (
  rank_no int primary key check (rank_no between 1 and 10),
  name    text not null,
  min_xp  int  not null check (min_xp >= 0),
  flair   text
);
create unique index if not exists progression_ranks_min_xp_key on public.progression_ranks (min_xp);

create table if not exists public.progression_rules (
  event_type text primary key check (event_type in ('daily_check_in','scan_identified','card_added_new')),
  track      text not null check (track in ('daily','collection')),
  xp         int  not null check (xp >= 0),
  daily_cap  int  check (daily_cap is null or daily_cap > 0),    -- max awards of this type per local day
  enabled    boolean not null default true
);

create table if not exists public.progression_streak_milestones (
  days int primary key check (days > 1),
  xp   int not null check (xp >= 0)
);

create table if not exists public.progression_achievements (
  code        text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name        text not null,
  description text,
  kind        text not null check (kind in ('cards_collected','cards_identified','check_in_days','streak_days','total_xp')),
  threshold   int  not null check (threshold > 0),
  bonus_xp    int  not null default 0 check (bonus_xp >= 0),
  track       text not null default 'collection' check (track in ('daily','collection')),
  flair       text,
  sort        int  not null default 0
);

-- ------------------------------------------------------------ user state ---
create table if not exists public.progression_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  event_key   text not null,
  event_type  text not null check (event_type in ('daily_check_in','scan_identified','card_added_new','streak_milestone','achievement')),
  track       text not null check (track in ('daily','collection')),
  xp          int  not null check (xp >= 0),
  occurred_on date not null,                       -- the user's local day when it was earned
  source_id   uuid,
  created_at  timestamptz not null default now(),
  unique (user_id, event_key)
);
create index if not exists progression_events_user_day on public.progression_events (user_id, occurred_on);
create index if not exists progression_events_source on public.progression_events (user_id, event_type, source_id);

create table if not exists public.progression_days (
  user_id    uuid not null references auth.users(id) on delete cascade,
  day        date not null,                        -- local day
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table if not exists public.user_achievements (
  user_id     uuid not null references auth.users(id) on delete cascade,
  code        text not null references public.progression_achievements(code) on delete cascade,
  unlocked_at timestamptz not null default now(),
  seen_at     timestamptz,                         -- NULL until the app has shown the unlock notification
  primary key (user_id, code)
);

create table if not exists public.user_flair (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  flair_code text not null,          -- 'rank:<n>' or 'ach:<code>'; validated on write AND on read
  updated_at timestamptz not null default now()
);

create table if not exists public.user_timezones (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  tz         text not null,          -- IANA identifier, e.g. 'America/Phoenix'
  changed_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ RLS ---
alter table public.progression_settings          enable row level security;
alter table public.progression_ranks             enable row level security;
alter table public.progression_rules             enable row level security;
alter table public.progression_streak_milestones enable row level security;
alter table public.progression_achievements      enable row level security;
alter table public.progression_events            enable row level security;
alter table public.progression_days              enable row level security;
alter table public.user_achievements             enable row level security;
alter table public.user_flair                    enable row level security;
alter table public.user_timezones                enable row level security;

-- Supabase's default privileges grant everything; take it all back, then give
-- back read-only. There are deliberately NO insert/update/delete policies.
revoke all on public.progression_settings, public.progression_ranks, public.progression_rules,
  public.progression_streak_milestones, public.progression_achievements, public.progression_events,
  public.progression_days, public.user_achievements, public.user_flair, public.user_timezones
  from public, anon, authenticated;
grant select on public.progression_settings, public.progression_ranks, public.progression_rules,
  public.progression_streak_milestones, public.progression_achievements, public.progression_events,
  public.progression_days, public.user_achievements, public.user_flair, public.user_timezones
  to authenticated;

do $$ begin
  -- config tables: readable by any signed-in user (ladder, badge list and launch time are not secret)
  if not exists (select 1 from pg_policies where tablename='progression_settings' and policyname='progression_settings_read') then
    create policy progression_settings_read on public.progression_settings for select to authenticated using (true); end if;
  if not exists (select 1 from pg_policies where tablename='progression_ranks' and policyname='progression_ranks_read') then
    create policy progression_ranks_read on public.progression_ranks for select to authenticated using (true); end if;
  if not exists (select 1 from pg_policies where tablename='progression_rules' and policyname='progression_rules_read') then
    create policy progression_rules_read on public.progression_rules for select to authenticated using (true); end if;
  if not exists (select 1 from pg_policies where tablename='progression_streak_milestones' and policyname='progression_streak_milestones_read') then
    create policy progression_streak_milestones_read on public.progression_streak_milestones for select to authenticated using (true); end if;
  if not exists (select 1 from pg_policies where tablename='progression_achievements' and policyname='progression_achievements_read') then
    create policy progression_achievements_read on public.progression_achievements for select to authenticated using (true); end if;
  -- user tables: own rows only
  if not exists (select 1 from pg_policies where tablename='progression_events' and policyname='progression_events_select_own') then
    create policy progression_events_select_own on public.progression_events for select to authenticated using ((select auth.uid()) = user_id); end if;
  if not exists (select 1 from pg_policies where tablename='progression_days' and policyname='progression_days_select_own') then
    create policy progression_days_select_own on public.progression_days for select to authenticated using ((select auth.uid()) = user_id); end if;
  if not exists (select 1 from pg_policies where tablename='user_achievements' and policyname='user_achievements_select_own') then
    create policy user_achievements_select_own on public.user_achievements for select to authenticated using ((select auth.uid()) = user_id); end if;
  if not exists (select 1 from pg_policies where tablename='user_flair' and policyname='user_flair_select_own') then
    create policy user_flair_select_own on public.user_flair for select to authenticated using ((select auth.uid()) = user_id); end if;
  if not exists (select 1 from pg_policies where tablename='user_timezones' and policyname='user_timezones_select_own') then
    create policy user_timezones_select_own on public.user_timezones for select to authenticated using ((select auth.uid()) = user_id); end if;
end $$;

-- -------------------------------------------------------------- helpers ---
-- Internal. Not callable by clients (revoked below).
create or replace function public._progress_now() returns timestamptz
  language sql stable set search_path = public, pg_temp as $$ select now() $$;

create or replace function public._progress_launch() returns timestamptz
  language sql stable set search_path = public, pg_temp as $$ select launched_at from public.progression_settings limit 1 $$;

create or replace function public._progress_tz(p_uid uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select tz from public.user_timezones where user_id = p_uid),
                  (select default_timezone from public.progression_settings limit 1),
                  'America/Phoenix')
$$;

create or replace function public._progress_day(p_ts timestamptz, p_tz text) returns date
  language sql stable set search_path = public, pg_temp as
$$ select (p_ts at time zone p_tz)::date $$;

-- Current and longest run of consecutive check-in days. A run is "current"
-- while its last day is today or yesterday (local days).
create or replace function public._progress_streak(p_uid uuid, p_today date)
  returns table(current_streak int, longest_streak int, current_start date)
  language sql stable set search_path = public, pg_temp as $$
  with d as (
    select day, day - (row_number() over (order by day))::int as grp
    from public.progression_days where user_id = p_uid
  ), isl as (
    select min(day) as s, max(day) as e, count(*)::int as n from d group by grp
  )
  select coalesce((select n from isl where e >= p_today - 1 order by e desc limit 1), 0),
         coalesce((select max(n) from isl), 0),
         (select s from isl where e >= p_today - 1 order by e desc limit 1)
$$;

-- Counters behind the badges. Everything is post-launch activity only; before
-- launch (p_launch NULL) nothing counts.
create or replace function public._progress_stats(p_uid uuid, p_today date) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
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
    'total_xp',         (select coalesce(sum(xp), 0) from public.progression_events where user_id = p_uid)
  )
$$;

create or replace function public._progress_summary(p_uid uuid) returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_tz text := public._progress_tz(p_uid);
  v_today date := public._progress_day(public._progress_now(), public._progress_tz(p_uid));
  v_total int; v_daily int; v_coll int; v_rank jsonb; v_next jsonb; v_stats jsonb;
  v_cur int; v_long int; v_flair_code text; v_flair text; v_rank_no int; v_launch timestamptz;
begin
  v_launch := public._progress_launch();
  select coalesce(sum(xp),0), coalesce(sum(xp) filter (where track='daily'),0), coalesce(sum(xp) filter (where track='collection'),0)
    into v_total, v_daily, v_coll from public.progression_events where user_id = p_uid;
  select to_jsonb(r) into v_rank from (select rank_no, name, min_xp, flair from public.progression_ranks
    where min_xp <= v_total order by min_xp desc limit 1) r;
  select to_jsonb(r) into v_next from (select rank_no, name, min_xp from public.progression_ranks
    where min_xp > v_total order by min_xp asc limit 1) r;
  v_rank_no := (v_rank->>'rank_no')::int;
  select current_streak, longest_streak into v_cur, v_long from public._progress_streak(p_uid, v_today);
  v_stats := public._progress_stats(p_uid, v_today);

  select flair_code into v_flair_code from public.user_flair where user_id = p_uid;
  if v_flair_code like 'rank:%' then
    select flair into v_flair from public.progression_ranks
      where rank_no = nullif(substr(v_flair_code, 6), '')::int and rank_no <= coalesce(v_rank_no, 0);
  elsif v_flair_code like 'ach:%' then
    select a.flair into v_flair from public.progression_achievements a
      join public.user_achievements u on u.code = a.code and u.user_id = p_uid
      where a.code = substr(v_flair_code, 5);
  end if;

  return jsonb_build_object(
    'ready',        v_launch is not null and exists (select 1 from public.progression_rules where enabled),
    'launched_at',  v_launch,
    'timezone',     v_tz,
    'total_xp',     v_total, 'daily_xp', v_daily, 'collection_xp', v_coll,
    'rank',         v_rank,  'next_rank', v_next,
    'ladder',       coalesce((select jsonb_agg(to_jsonb(r) order by r.rank_no) from
                      (select rank_no, name, min_xp, flair from public.progression_ranks) r), '[]'::jsonb),
    'streak',       jsonb_build_object('current', v_cur, 'longest', v_long),
    'today',        jsonb_build_object(
                      'date', v_today,
                      'checked_in', exists (select 1 from public.progression_days where user_id = p_uid and day = v_today),
                      'xp',            coalesce((select sum(xp) from public.progression_events where user_id = p_uid and occurred_on = v_today), 0),
                      'daily_xp',      coalesce((select sum(xp) from public.progression_events where user_id = p_uid and occurred_on = v_today and track = 'daily'), 0),
                      'collection_xp', coalesce((select sum(xp) from public.progression_events where user_id = p_uid and occurred_on = v_today and track = 'collection'), 0)),
    'stats',        v_stats,
    'badges',       coalesce((select jsonb_agg(jsonb_build_object(
                        'code', a.code, 'name', a.name, 'description', a.description, 'kind', a.kind,
                        'threshold', a.threshold, 'flair', a.flair,
                        'progress', least(coalesce((v_stats ->> a.kind)::int, 0), a.threshold),
                        'unlocked', u.code is not null, 'unlocked_at', u.unlocked_at, 'seen', u.seen_at is not null)
                        order by a.sort, a.code)
                      from public.progression_achievements a
                      left join public.user_achievements u on u.code = a.code and u.user_id = p_uid), '[]'::jsonb),
    'flair_code',   v_flair_code,
    'flair',        v_flair
  );
end $$;

-- Unlocked badges the app has not yet shown a notification for.
create or replace function public._progress_unseen(p_uid uuid) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'description', a.description,
                                               'flair', a.flair, 'bonus_xp', a.bonus_xp) order by u.unlocked_at, a.code), '[]'::jsonb)
  from public.user_achievements u join public.progression_achievements a on a.code = u.code
  where u.user_id = p_uid and u.seen_at is null
$$;

-- ------------------------------------------------------------ the awards ---
create or replace function public.progress_sync(p_timezone text default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_launch timestamptz;
  v_tz text; v_today date;
  v_before int; v_after int;
  v_inserted int;
  v_cur int; v_start date;
  v_cur_tz record;
  a record; v_val int; v_stats jsonb;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  v_launch := public._progress_launch();
  -- Before activation nothing is recorded or earned.
  if v_launch is null then
    return public._progress_summary(v_uid) || jsonb_build_object('xp_awarded', 0, 'new_achievements', '[]'::jsonb);
  end if;

  -- One sync per user at a time: caps are counted and enforced inside this lock.
  perform pg_advisory_xact_lock(hashtextextended('progress:' || v_uid::text, 0));

  -- Time zone: first valid value is stored; later changes at most once per 7 days.
  if p_timezone is not null and exists (select 1 from pg_timezone_names where name = p_timezone) then
    select * into v_cur_tz from public.user_timezones where user_id = v_uid;
    if not found then
      insert into public.user_timezones (user_id, tz, changed_at) values (v_uid, p_timezone, public._progress_now());
    elsif v_cur_tz.tz <> p_timezone and v_cur_tz.changed_at <= public._progress_now() - interval '7 days' then
      update public.user_timezones set tz = p_timezone, changed_at = public._progress_now() where user_id = v_uid;
    end if;
  end if;
  v_tz := public._progress_tz(v_uid);
  v_today := public._progress_day(public._progress_now(), v_tz);
  select coalesce(sum(xp), 0) into v_before from public.progression_events where user_id = v_uid;

  -- 1. Daily check-in (server clock + the user's local day).
  insert into public.progression_days (user_id, day) values (v_uid, v_today) on conflict do nothing;
  insert into public.progression_events (user_id, event_key, event_type, track, xp, occurred_on)
    select v_uid, 'checkin:' || v_today, r.event_type, r.track, r.xp, v_today
    from public.progression_rules r where r.event_type = 'daily_check_in' and r.enabled
    on conflict (user_id, event_key) do nothing;

  -- 2. Verified scans after launch: one award per distinct card per local day
  --    and one per session ever, capped per local day.
  with r as (select * from public.progression_rules where event_type = 'scan_identified' and enabled),
  cand as (
    select distinct on (s.identified_card_id, public._progress_day(coalesce(s.completed_at, s.created_at), v_tz))
           'scan:' || s.identified_card_id || ':' || public._progress_day(coalesce(s.completed_at, s.created_at), v_tz) as event_key,
           public._progress_day(coalesce(s.completed_at, s.created_at), v_tz) as day,
           s.id as src, coalesce(s.completed_at, s.created_at) as ts
    from public.scan_sessions s cross join r
    join public.cards c on c.id = s.identified_card_id
    where s.user_id = v_uid and s.status = 'done'
      and (s.ocr_verified or coalesce(s.candidates->>'auto_accept', '') = 'true')
      and c.set_id is not null and c.card_number is not null
      and coalesce(s.completed_at, s.created_at) >= v_launch
      and not exists (select 1 from public.progression_events e
                      where e.user_id = v_uid and e.event_type = 'scan_identified' and e.source_id = s.id)
    order by s.identified_card_id, public._progress_day(coalesce(s.completed_at, s.created_at), v_tz), coalesce(s.completed_at, s.created_at)
  ), fresh as (
    select c.* from cand c where not exists (
      select 1 from public.progression_events e where e.user_id = v_uid and e.event_key = c.event_key)
  ), numbered as (
    select f.*, row_number() over (partition by f.day order by f.ts, f.src) as rn from fresh f
  ), used as (
    select occurred_on as day, count(*)::int as n from public.progression_events
    where user_id = v_uid and event_type = 'scan_identified' group by 1
  )
  insert into public.progression_events (user_id, event_key, event_type, track, xp, occurred_on, source_id)
  select v_uid, n.event_key, r.event_type, r.track, r.xp, n.day, n.src
  from numbered n cross join r left join used u on u.day = n.day
  where r.daily_cap is null or n.rn + coalesce(u.n, 0) <= r.daily_cap
  on conflict (user_id, event_key) do nothing;

  -- 3. New catalog cards added after launch: once ever per card, capped per local day.
  with r as (select * from public.progression_rules where event_type = 'card_added_new' and enabled),
  cand as (
    select distinct on (ci.card_id)
           'card:' || ci.card_id as event_key,
           public._progress_day(ci.created_at, v_tz) as day, ci.id as src, ci.created_at as ts
    from public.collection_items ci cross join r
    join public.cards c on c.id = ci.card_id
    where ci.user_id = v_uid and c.set_id is not null and c.card_number is not null
      and ci.created_at >= v_launch
    order by ci.card_id, ci.created_at, ci.id
  ), fresh as (
    select c.* from cand c where not exists (
      select 1 from public.progression_events e where e.user_id = v_uid and e.event_key = c.event_key)
  ), numbered as (
    select f.*, row_number() over (partition by f.day order by f.ts, f.src) as rn from fresh f
  ), used as (
    select occurred_on as day, count(*)::int as n from public.progression_events
    where user_id = v_uid and event_type = 'card_added_new' group by 1
  )
  insert into public.progression_events (user_id, event_key, event_type, track, xp, occurred_on, source_id)
  select v_uid, n.event_key, r.event_type, r.track, r.xp, n.day, n.src
  from numbered n cross join r left join used u on u.day = n.day
  where r.daily_cap is null or n.rn + coalesce(u.n, 0) <= r.daily_cap
  on conflict (user_id, event_key) do nothing;

  -- 4. Streak milestones: once per milestone per streak run (a new run can earn them again).
  select current_streak, current_start into v_cur, v_start from public._progress_streak(v_uid, v_today);
  if v_cur > 0 then
    insert into public.progression_events (user_id, event_key, event_type, track, xp, occurred_on)
      select v_uid, 'streak:' || m.days || ':' || v_start, 'streak_milestone', 'daily', m.xp, v_today
      from public.progression_streak_milestones m where m.days <= v_cur
      on conflict (user_id, event_key) do nothing;
  end if;

  -- 5. Achievements (badges). Bonus XP, when set, is a ledger row, so it is idempotent too.
  for a in select * from public.progression_achievements order by sort, code loop
    v_stats := public._progress_stats(v_uid, v_today);   -- total_xp can move as bonuses land
    v_val := (v_stats ->> a.kind)::int;
    if v_val >= a.threshold then
      insert into public.user_achievements (user_id, code) values (v_uid, a.code) on conflict do nothing;
      get diagnostics v_inserted = row_count;
      if v_inserted = 1 and a.bonus_xp > 0 then
        insert into public.progression_events (user_id, event_key, event_type, track, xp, occurred_on)
          values (v_uid, 'ach:' || a.code, 'achievement', a.track, a.bonus_xp, v_today)
          on conflict (user_id, event_key) do nothing;
      end if;
    end if;
  end loop;

  select coalesce(sum(xp), 0) into v_after from public.progression_events where user_id = v_uid;
  return public._progress_summary(v_uid)
      || jsonb_build_object('xp_awarded', v_after - v_before, 'new_achievements', public._progress_unseen(v_uid));
end $$;

-- The app calls this after it has shown the unlock notification.
create or replace function public.ack_achievements() returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  update public.user_achievements set seen_at = now() where user_id = auth.uid() and seen_at is null;
  return public._progress_summary(auth.uid());
end $$;

-- Read-only view of my progress (no awarding).
create or replace function public.get_my_progress() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  return public._progress_summary(auth.uid()) || jsonb_build_object('new_achievements', public._progress_unseen(auth.uid()));
end $$;

-- Equip flair: 'rank:<n>' (n <= my rank), 'ach:<code>' (unlocked), or NULL to clear.
create or replace function public.set_flair(p_code text) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_rank int; v_ok boolean := false;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('progress:' || v_uid::text, 0));
  if p_code is null or p_code = '' then
    delete from public.user_flair where user_id = v_uid;
    return public._progress_summary(v_uid);
  end if;
  select (public._progress_summary(v_uid)->'rank'->>'rank_no')::int into v_rank;
  if p_code ~ '^rank:[0-9]{1,2}$' then
    v_ok := exists (select 1 from public.progression_ranks
                    where rank_no = substr(p_code, 6)::int and rank_no <= coalesce(v_rank, 0) and flair is not null);
  elsif p_code ~ '^ach:[a-z0-9_]{2,40}$' then
    v_ok := exists (select 1 from public.user_achievements u join public.progression_achievements a on a.code = u.code
                    where u.user_id = v_uid and u.code = substr(p_code, 5) and a.flair is not null);
  end if;
  if not v_ok then raise exception 'that flair is not unlocked' using errcode = '42501'; end if;
  insert into public.user_flair (user_id, flair_code) values (v_uid, p_code)
    on conflict (user_id) do update set flair_code = excluded.flair_code, updated_at = now();
  return public._progress_summary(v_uid);
end $$;

-- What other signed-in users may see on someone's profile: rank, flair, badges.
create or replace function public.get_public_progress(p_user_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  s := public._progress_summary(p_user_id);
  return jsonb_build_object(
    'rank', s->'rank', 'flair', s->'flair',
    'badges', coalesce((select jsonb_agg(b) from jsonb_array_elements(s->'badges') b where (b->>'unlocked')::boolean), '[]'::jsonb));
end $$;

-- ACTIVATION. Run once, by an admin (SQL editor / service role), when Travis
-- approves going live. Records the server's own clock as the launch moment;
-- calling it again returns the original moment and changes nothing.
create or replace function public.activate_progression() returns timestamptz
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v timestamptz;
begin
  update public.progression_settings set launched_at = coalesce(launched_at, public._progress_now()) returning launched_at into v;
  return v;
end $$;

-- ---------------------------------------------------------------- grants ---
revoke all on function public._progress_now(), public._progress_launch(), public._progress_tz(uuid),
  public._progress_day(timestamptz, text), public._progress_streak(uuid, date), public._progress_stats(uuid, date),
  public._progress_summary(uuid), public._progress_unseen(uuid), public.activate_progression()
  from public, anon, authenticated;
revoke all on function public.progress_sync(text), public.ack_achievements(), public.get_my_progress(),
  public.set_flair(text), public.get_public_progress(uuid) from public, anon;
grant execute on function public.progress_sync(text), public.ack_achievements(), public.get_my_progress(),
  public.set_flair(text), public.get_public_progress(uuid) to authenticated;

-- ---------------------------------------------------------------- VERIFY ---
--  a) anon cannot call: select has_function_privilege('anon','public.progress_sync(text)','execute');  -- false
--  b) clients cannot activate: select has_function_privilege('authenticated','public.activate_progression()','execute'); -- false
--  c) clients cannot write: select has_table_privilege('authenticated','public.progression_events','insert'); -- false
--  d) the existing scanner/collection tables are untouched: no triggers were added.
--  e) before activation: select launched_at from progression_settings;  -- NULL, and progress_sync() earns nothing
--  f) rollback: drop the 10 tables and the functions named above (nothing else depends on them).
