-- 0042: device-ban / ban-evasion Phase 0 — SHADOW MODE ONLY
-- (Dec 27, 2026). Travis approved "Build Phase 0 shadow mode on
-- Preview". Design: iridesmint-device-ban-system-design.md.
--
-- SHADOW ONLY: this migration collects hashed risk signals, computes
-- a would-be score/action against signals linked to restricted or
-- suspended accounts, and LOGS the observation. It enforces NOTHING:
-- no moderation_status changes, no signup blocks, no selling
-- restrictions, no user-facing warnings. Phase 1+ (step-up,
-- enforcement, cases/actions/appeals tables) is NOT approved yet, so
-- enforcement_cases / enforcement_actions / appeals are deliberately
-- deferred; risk_observations is the shadow log.
--
-- Privacy: raw email / IP / install id / fingerprint are never
-- stored. Signals are HMAC-SHA256 hashed with a pepper generated
-- into public.risk_config (deny-all RLS, no client policies, read
-- only inside security-definer functions). Email is derived
-- server-side from auth.users; IP from PostgREST request headers —
-- the client only reports its install id + light fingerprint.
--
-- Hard rules encoded in scoring:
--   * Mom rule: address + IP (weak context signals) alone can never
--     reach restrict — weak-only matches are capped at 'allow'.
--   * Founder accounts (@starboytravi/@xhearto) and allowlisted
--     profiles are exempt from any would-be action; still logged.
--   * The client never learns its score or matched signals;
--     record_risk_signals returns only {ok:true}.
--
-- Worker RPCs untouched, never re-granted to anon.

create extension if not exists pgcrypto;

-- ---------- pepper config (deny-all) ----------
create table if not exists public.risk_config (
  id boolean primary key default true check (id),
  pepper text not null,
  created_at timestamptz not null default now()
);
insert into public.risk_config (id, pepper)
values (true, encode(gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

-- ---------- signals + account links ----------
create table if not exists public.risk_signals (
  id uuid primary key default gen_random_uuid(),
  signal_type text not null check (signal_type in (
    'payout', 'phone', 'device_token', 'device_id', 'email',
    'photo_hash', 'cert', 'install_id', 'fingerprint', 'address', 'ip'
  )),
  signal_hash text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (signal_type, signal_hash)
);

create table if not exists public.account_risk_signals (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  signal_id uuid not null references public.risk_signals(id) on delete cascade,
  context text not null default 'session'
    check (context in ('session', 'signup', 'login', 'listing', 'payout')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  seen_count integer not null default 1,
  primary key (profile_id, signal_id)
);
create index if not exists account_risk_signals_signal_idx
  on public.account_risk_signals (signal_id);

-- ---------- shadow observation log ----------
create table if not exists public.risk_observations (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  context text not null default 'session'
    check (context in ('session', 'signup', 'login', 'listing', 'payout')),
  score integer not null default 0 check (score >= 0),
  would_be_action text not null default 'allow'
    check (would_be_action in ('allow', 'watch', 'verify', 'restrict', 'block')),
  matched_signal_types text[] not null default '{}',
  shared_signal_types text[] not null default '{}',
  exempt boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists risk_observations_profile_time_idx
  on public.risk_observations (profile_id, created_at desc);
create index if not exists risk_observations_time_idx
  on public.risk_observations (created_at desc);

-- ---------- allowlist (verified household / founder links) ----------
create table if not exists public.risk_allowlist (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  reason text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Deny-all: RLS on, no client policies, no direct grants.
alter table public.risk_config enable row level security;
alter table public.risk_signals enable row level security;
alter table public.account_risk_signals enable row level security;
alter table public.risk_observations enable row level security;
alter table public.risk_allowlist enable row level security;
revoke all on table public.risk_config from public, anon, authenticated;
revoke all on table public.risk_signals from public, anon, authenticated;
revoke all on table public.account_risk_signals from public, anon, authenticated;
revoke all on table public.risk_observations from public, anon, authenticated;
revoke all on table public.risk_allowlist from public, anon, authenticated;

comment on table public.risk_observations is
  'Phase 0 shadow log (0042): would-be risk actions only, zero enforcement.';

-- ---------- internal helpers (never client-callable) ----------
create or replace function public.risk_hash(p_type text, p_value text)
returns text
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select encode(
    hmac(p_type || ':' || p_value, (select pepper from public.risk_config where id), 'sha256'),
    'hex'
  )
$$;

create or replace function public.risk_signal_weight(p_type text)
returns integer
language sql
immutable
as $$
  select case p_type
    when 'payout' then 100
    when 'phone' then 70
    when 'device_token' then 60
    when 'device_id' then 45
    when 'email' then 40
    when 'photo_hash' then 40
    when 'cert' then 40
    when 'install_id' then 30
    when 'fingerprint' then 15
    when 'address' then 15
    when 'ip' then 10
    else 0
  end
$$;

-- Pure scoring: matched signal types -> (score, would_be_action).
-- Mom rule: weak-only matches (address/ip/fingerprint) cap at allow.
create or replace function public.risk_shadow_score(p_matched text[], p_exempt boolean)
returns table (score integer, would_be_action text)
language plpgsql
immutable
as $$
declare
  v_score integer := 0;
  v_strong boolean := false;
  t text;
begin
  foreach t in array coalesce(p_matched, '{}') loop
    v_score := v_score + public.risk_signal_weight(t);
    if t not in ('address', 'ip', 'fingerprint') then
      v_strong := true;
    end if;
  end loop;
  if not v_strong then
    v_score := least(v_score, 29); -- mom rule: weak signals alone never restrict
  end if;
  score := v_score;
  would_be_action := case
    when p_exempt then 'allow'
    when v_score >= 90 then 'block'
    when v_score >= 75 then 'restrict'
    when v_score >= 60 then 'verify'
    when v_score >= 30 then 'watch'
    else 'allow'
  end;
  return next;
end $$;

create or replace function public.risk_normalize_email(p_email text)
returns text
language plpgsql
immutable
as $$
declare
  v text := lower(trim(coalesce(p_email, '')));
  v_local text;
  v_domain text;
begin
  if v = '' or position('@' in v) = 0 then return null; end if;
  v_local := split_part(v, '@', 1);
  v_domain := split_part(v, '@', 2);
  v_local := split_part(v_local, '+', 1);
  if v_domain in ('gmail.com', 'googlemail.com') then
    v_local := replace(v_local, '.', '');
    v_domain := 'gmail.com';
  end if;
  return v_local || '@' || v_domain;
end $$;

-- ---------- record signals + log shadow observation ----------
create or replace function public.record_risk_signals(
  p_install_id text default null,
  p_fingerprint text default null,
  p_context text default 'session'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_context text := coalesce(nullif(trim(p_context), ''), 'session');
  v_email text;
  v_ip text;
  v_signal_ids uuid[] := '{}';
  v_id uuid;
  v_matched text[] := '{}';
  v_shared text[] := '{}';
  v_exempt boolean := false;
  v_score integer;
  v_action text;
  r record;
begin
  -- Shadow mode must never break the app: bad input is a silent no-op.
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    return jsonb_build_object('ok', true);
  end if;
  if v_context not in ('session', 'signup', 'login', 'listing', 'payout') then
    v_context := 'session';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    return jsonb_build_object('ok', true);
  end if;

  -- Collect (type, raw value) pairs; raw values are hashed below and
  -- never stored. Client-reported: install id + light fingerprint.
  -- Server-derived: normalized email (auth.users), IP (headers).
  select public.risk_normalize_email(u.email) into v_email
    from auth.users u where u.id = v_uid;
  begin
    v_ip := split_part(
      coalesce(
        current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for',
        ''
      ), ',', 1);
    v_ip := nullif(trim(v_ip), '');
  exception when others then
    v_ip := null;
  end;

  for r in
    select * from (values
      ('install_id', case when length(coalesce(p_install_id, '')) between 8 and 128
                          then trim(p_install_id) end),
      ('fingerprint', case when length(coalesce(p_fingerprint, '')) between 1 and 512
                           then trim(p_fingerprint) end),
      ('email', v_email),
      ('ip', case when length(coalesce(v_ip, '')) between 3 and 64 then v_ip end)
    ) as s(signal_type, raw_value)
    where s.raw_value is not null
  loop
    insert into public.risk_signals (signal_type, signal_hash)
    values (r.signal_type, public.risk_hash(r.signal_type, r.raw_value))
    on conflict (signal_type, signal_hash)
      do update set last_seen_at = now()
    returning id into v_id;
    v_signal_ids := v_signal_ids || v_id;
    insert into public.account_risk_signals (profile_id, signal_id, context)
    values (v_uid, v_id, v_context)
    on conflict (profile_id, signal_id)
      do update set last_seen_at = now(),
                    seen_count = public.account_risk_signals.seen_count + 1,
                    context = excluded.context;
  end loop;

  if coalesce(array_length(v_signal_ids, 1), 0) = 0 then
    return jsonb_build_object('ok', true);
  end if;

  -- Matched = signals also linked to a restricted/suspended account.
  select coalesce(array_agg(distinct s.signal_type), '{}') into v_matched
    from public.risk_signals s
    join public.account_risk_signals a on a.signal_id = s.id
    join public.profiles p on p.id = a.profile_id
   where s.id = any (v_signal_ids)
     and a.profile_id <> v_uid
     and p.moderation_status in ('restricted', 'suspended');

  -- Shared = signals also linked to any other account (baseline data
  -- for tuning; sharing alone is not suspicion).
  select coalesce(array_agg(distinct s.signal_type), '{}') into v_shared
    from public.risk_signals s
    join public.account_risk_signals a on a.signal_id = s.id
   where s.id = any (v_signal_ids)
     and a.profile_id <> v_uid;

  v_exempt := (
      coalesce(v_profile.is_founder, false)
      and lower(coalesce(v_profile.username, '')) in ('starboytravi', 'xhearto')
    )
    or exists (select 1 from public.risk_allowlist al where al.profile_id = v_uid);

  select sc.score, sc.would_be_action into v_score, v_action
    from public.risk_shadow_score(v_matched, v_exempt) sc;

  -- Dedupe: at most one observation per profile per 10 minutes.
  if not exists (
    select 1 from public.risk_observations o
     where o.profile_id = v_uid
       and o.created_at > now() - interval '10 minutes'
  ) then
    insert into public.risk_observations
      (profile_id, context, score, would_be_action,
       matched_signal_types, shared_signal_types, exempt)
    values
      (v_uid, v_context, v_score, v_action, v_matched, v_shared, v_exempt);
  end if;

  return jsonb_build_object('ok', true);
end $$;

-- ---------- founder-only shadow overview ----------
create or replace function public.founder_risk_shadow_overview(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  v_actor := public.founder_admin_actor();
  return jsonb_build_object(
    'shadow', true,
    'total_observations', (select count(*) from public.risk_observations),
    'observations_7d', (
      select count(*) from public.risk_observations
       where created_at > now() - interval '7 days'),
    'distinct_profiles', (
      select count(distinct profile_id) from public.risk_observations),
    'distinct_installs', (
      select count(*) from public.risk_signals where signal_type = 'install_id'),
    'by_action_7d', coalesce((
      select jsonb_object_agg(would_be_action, n) from (
        select would_be_action, count(*) as n
          from public.risk_observations
         where created_at > now() - interval '7 days'
         group by would_be_action
      ) x), '{}'::jsonb),
    'recent', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
        select p.username, o.context, o.score, o.would_be_action,
               o.matched_signal_types, o.shared_signal_types, o.exempt,
               o.created_at
          from public.risk_observations o
          join public.profiles p on p.id = o.profile_id
         order by o.created_at desc
         limit v_limit
      ) x), '[]'::jsonb)
  );
end $$;

-- ---------- grants ----------
revoke all on function public.risk_hash(text, text) from public, anon, authenticated;
revoke all on function public.risk_signal_weight(text) from public, anon, authenticated;
revoke all on function public.risk_shadow_score(text[], boolean) from public, anon, authenticated;
revoke all on function public.risk_normalize_email(text) from public, anon, authenticated;
revoke all on function public.record_risk_signals(text, text, text) from public, anon;
revoke all on function public.founder_risk_shadow_overview(integer) from public, anon;
grant execute on function public.record_risk_signals(text, text, text) to authenticated;
grant execute on function public.founder_risk_shadow_overview(integer) to authenticated;
