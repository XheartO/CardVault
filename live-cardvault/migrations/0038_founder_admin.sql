-- 0038_founder_admin.sql — Founder-only admin powers (Dec 25, 2026)
--
-- Preview UI, shared additive database infrastructure. Every admin RPC
-- re-checks server-side that the caller is one of Travis's two secured
-- Founder accounts (@starboytravi / @xhearto). Hiding the UI is never
-- the security boundary.
--
-- Includes:
--   * permanent Founder-comped premium entitlements, separate from any
--     future paid subscription;
--   * OG/Beta badge + beta-admission grant/revoke;
--   * account marketplace moderation and listing/report moderation;
--   * featured listings;
--   * beta member-limit / invite-only controls;
--   * an append-only-by-RPC audit log for every mutation.
--
-- Founder itself is deliberately NOT grantable/revocable here. The
-- 0035 constraint still permits Founder only on Travis's two accounts.
-- No payment, checkout, fee, catalog, scanner, or worker change.

-- ---------- profile moderation + listing featuring ----------
alter table public.profiles
  add column if not exists moderation_status text not null default 'active',
  add column if not exists moderation_reason text,
  add column if not exists moderated_at timestamptz,
  add column if not exists moderated_by uuid references public.profiles(id) on delete set null;

alter table public.profiles
  drop constraint if exists profiles_moderation_status_check;
alter table public.profiles
  add constraint profiles_moderation_status_check
  check (moderation_status in ('active', 'restricted', 'suspended'));

alter table public.listings
  add column if not exists featured_at timestamptz,
  add column if not exists featured_by uuid references public.profiles(id) on delete set null;

create index if not exists listings_featured_idx
  on public.listings (featured_at desc)
  where featured_at is not null and status = 'active';

comment on column public.profiles.moderation_status is
  'Founder-admin marketplace moderation state (0038). Client-guarded; active/restricted/suspended.';
comment on column public.listings.featured_at is
  'Founder-featured listing timestamp (0038); null means not featured.';

-- ---------- premium entitlements ----------
create table if not exists public.premium_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  tier text not null check (tier in ('pro', 'dealer')),
  source text not null check (source in ('founder_comp', 'paid')),
  status text not null default 'active'
    check (status in ('active', 'revoked', 'expired')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  granted_by uuid references public.profiles(id) on delete set null,
  grant_reason text,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source <> 'founder_comp' or expires_at is null),
  check (expires_at is null or expires_at > starts_at)
);

create unique index if not exists premium_entitlements_one_active_comp
  on public.premium_entitlements (user_id)
  where source = 'founder_comp' and status = 'active';
create unique index if not exists premium_entitlements_one_active_paid
  on public.premium_entitlements (user_id)
  where source = 'paid' and status = 'active';
create index if not exists premium_entitlements_user_idx
  on public.premium_entitlements (user_id, status, tier);

alter table public.premium_entitlements enable row level security;
revoke all on table public.premium_entitlements from public, anon, authenticated;

comment on table public.premium_entitlements is
  'Premium access grants (0038). founder_comp is permanent (expires_at null) and separate from future paid subscriptions. RPC-only.';

-- ---------- audit log ----------
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_username text,
  action text not null,
  target_type text not null,
  target_id text,
  target_username text,
  before_state jsonb,
  after_state jsonb,
  reason text not null check (char_length(btrim(reason)) >= 3),
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_target_idx
  on public.admin_audit_log (target_type, target_id, created_at desc);

alter table public.admin_audit_log enable row level security;
revoke all on table public.admin_audit_log from public, anon, authenticated;

comment on table public.admin_audit_log is
  'Founder-admin mutation audit trail (0038). RPC-only; no client insert/update/delete.';

-- ---------- guards: clients still cannot self-grant ----------
-- Same behavior as 0021/0026, plus moderation fields and a narrow
-- transaction-local founder-admin allowance. Only the RPCs below set
-- app.founder_admin, and only after founder_admin_actor() succeeds.
create or replace function public.guard_founding_og()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.founding_config%rowtype;
  v_is_client boolean := coalesce(auth.role(), '') in ('anon', 'authenticated')
    and coalesce(current_setting('app.founder_admin', true), '') <> '1';
begin
  if tg_op = 'INSERT' then
    select * into v_cfg from public.founding_config where id = 1;
    if coalesce(v_cfg.season_zero_open, false)
       and (v_cfg.season_zero_cutoff is null or now() < v_cfg.season_zero_cutoff) then
      new.is_og := true;
      new.og_since := case when v_is_client then now() else coalesce(new.og_since, now()) end;
    elsif v_is_client then
      new.is_og := false;
      new.og_since := null;
    end if;
    if coalesce(v_cfg.beta_open, false)
       and (v_cfg.beta_cutoff is null or now() < v_cfg.beta_cutoff) then
      new.is_beta_tester := true;
      new.beta_joined_at := case when v_is_client then now() else coalesce(new.beta_joined_at, now()) end;
    elsif v_is_client then
      new.is_beta_tester := false;
      new.beta_joined_at := null;
    end if;
    if v_is_client then
      new.is_founder := false;
      new.founder_since := null;
      new.moderation_status := 'active';
      new.moderation_reason := null;
      new.moderated_at := null;
      new.moderated_by := null;
    elsif new.is_founder then
      new.founder_since := now();
    else
      new.founder_since := null;
    end if;
    if new.is_og then new.og_since := coalesce(new.og_since, now()); end if;
    if new.is_beta_tester then
      new.beta_joined_at := coalesce(new.beta_joined_at, now());
    end if;
    return new;
  end if;

  if v_is_client then
    new.is_og := old.is_og;
    new.og_since := old.og_since;
    new.is_beta_tester := old.is_beta_tester;
    new.beta_joined_at := old.beta_joined_at;
    new.is_founder := old.is_founder;
    new.founder_since := old.founder_since;
    new.moderation_status := old.moderation_status;
    new.moderation_reason := old.moderation_reason;
    new.moderated_at := old.moderated_at;
    new.moderated_by := old.moderated_by;
  else
    if new.is_og and not old.is_og then
      new.og_since := coalesce(new.og_since, now());
    end if;
    if new.is_beta_tester and not old.is_beta_tester then
      new.beta_joined_at := coalesce(new.beta_joined_at, now());
    end if;
    if new.is_founder and not old.is_founder then
      new.founder_since := now();
    elsif not new.is_founder then
      new.founder_since := null;
    elsif old.founder_since is not null then
      new.founder_since := old.founder_since;
    else
      new.founder_since := coalesce(new.founder_since, now());
    end if;
  end if;
  return new;
end $$;

create or replace function public.guard_beta_admission()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.founding_config%rowtype;
  v_is_client boolean := coalesce(auth.role(), '') in ('anon', 'authenticated')
    and coalesce(current_setting('app.founder_admin', true), '') <> '1';
  v_count integer;
  v_existing public.profiles%rowtype;
  v_was_claimed boolean := false;
begin
  if tg_op = 'INSERT' then
    select * into v_existing from public.profiles where id = new.id;
    if found then
      v_was_claimed := v_existing.username is not null;
      if v_is_client
         and coalesce(current_setting('app.beta_redeem', true), '') <> '1' then
        new.beta_admitted_at := v_existing.beta_admitted_at;
      end if;
    elsif v_is_client
         and coalesce(current_setting('app.beta_redeem', true), '') <> '1' then
      new.beta_admitted_at := null;
    end if;
  elsif v_is_client
     and coalesce(current_setting('app.beta_redeem', true), '') <> '1' then
    new.beta_admitted_at := old.beta_admitted_at;
    v_was_claimed := old.username is not null;
  end if;

  if v_is_client
     and new.username is not null
     and not v_was_claimed then
    select * into v_cfg from public.founding_config where id = 1;
    if coalesce(v_cfg.invite_only, false) then
      if new.beta_admitted_at is null then
        raise exception 'invite_required' using errcode = '42501';
      end if;
      select count(*) into v_count from public.profiles
       where beta_admitted_at is not null and username is not null
         and id <> new.id;
      if v_count >= coalesce(v_cfg.beta_member_limit, 15) then
        raise exception 'beta_full' using errcode = '22023';
      end if;
    end if;
  end if;
  return new;
end $$;

-- ---------- internal helpers ----------
create or replace function public.founder_admin_actor()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_actor public.profiles%rowtype;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'founder_admin_required' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles where id = v_uid;
  if not found
     or lower(coalesce(v_actor.username, '')) not in ('starboytravi', 'xhearto')
     or not coalesce(v_actor.is_founder, false)
     or not exists (
       select 1 from auth.users u
        where u.id = v_uid
          and coalesce(u.is_anonymous, false) = false
          and u.email_confirmed_at is not null
     ) then
    raise exception 'founder_admin_required' using errcode = '42501';
  end if;
  return v_actor;
end $$;

create or replace function public.founder_admin_reason(p_reason text)
returns text
language plpgsql
immutable
as $$
declare v_reason text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'give an admin reason (3-500 characters)' using errcode = '22023';
  end if;
  return v_reason;
end $$;

create or replace function public.founder_admin_audit(
  p_actor public.profiles,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_target_username text,
  p_before jsonb,
  p_after jsonb,
  p_reason text
) returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  insert into public.admin_audit_log
    (actor_id, actor_username, action, target_type, target_id,
     target_username, before_state, after_state, reason)
  values
    (p_actor.id, p_actor.username, p_action, p_target_type, p_target_id,
     p_target_username, p_before, p_after, p_reason)
$$;

create or replace function public.effective_premium_entitlement(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select jsonb_build_object(
      'tier', e.tier,
      'source', e.source,
      'permanent', e.expires_at is null,
      'starts_at', e.starts_at,
      'expires_at', e.expires_at)
    from public.premium_entitlements e
    where e.user_id = p_user_id
      and e.status = 'active'
      and e.starts_at <= now()
      and (e.expires_at is null or e.expires_at > now())
    order by case e.tier when 'dealer' then 2 else 1 end desc,
             case e.source when 'founder_comp' then 1 else 0 end desc,
             e.created_at desc
    limit 1
  ), jsonb_build_object(
    'tier', 'free', 'source', null, 'permanent', false,
    'starts_at', null, 'expires_at', null))
$$;

create or replace function public.founder_admin_user_json(p_profile public.profiles)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p_profile.id,
    'username', p_profile.username,
    'display_name', p_profile.display_name,
    'avatar_url', p_profile.avatar_url,
    'created_at', p_profile.created_at,
    'is_founder', p_profile.is_founder,
    'is_og', p_profile.is_og,
    'is_beta_tester', p_profile.is_beta_tester,
    'beta_admitted', p_profile.beta_admitted_at is not null,
    'beta_admitted_at', p_profile.beta_admitted_at,
    'moderation_status', p_profile.moderation_status,
    'moderation_reason', p_profile.moderation_reason,
    'entitlement', public.effective_premium_entitlement(p_profile.id),
    'comp_tier', (
      select e.tier from public.premium_entitlements e
       where e.user_id = p_profile.id
         and e.source = 'founder_comp' and e.status = 'active'
       limit 1))
$$;

create or replace function public.founder_admin_target(p_username text)
returns public.profiles
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_target public.profiles%rowtype;
begin
  select * into v_target from public.profiles
   where lower(username) = lower(btrim(regexp_replace(coalesce(p_username, ''), '^@', '')));
  if not found then
    raise exception 'account not found' using errcode = 'P0002';
  end if;
  return v_target;
end $$;

-- ---------- member entitlement ----------
create or replace function public.get_my_entitlement()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  return public.effective_premium_entitlement(auth.uid());
end $$;

-- ---------- admin reads ----------
create or replace function public.founder_admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_actor public.profiles%rowtype;
begin
  v_actor := public.founder_admin_actor();
  return jsonb_build_object(
    'actor', public.founder_admin_user_json(v_actor),
    'counts', jsonb_build_object(
      'claimed_profiles', (select count(*) from public.profiles where username is not null),
      'beta_admitted', (select count(*) from public.profiles where beta_admitted_at is not null),
      'founders', (select count(*) from public.profiles where is_founder),
      'comped_premium', (select count(*) from public.premium_entitlements where source = 'founder_comp' and status = 'active'),
      'open_reports', (select count(*) from public.marketplace_reports where status = 'open'),
      'active_listings', (select count(*) from public.listings where status = 'active'),
      'featured_listings', (select count(*) from public.listings where status = 'active' and featured_at is not null),
      'restricted_accounts', (select count(*) from public.profiles where moderation_status <> 'active')),
    'config', (select jsonb_build_object(
      'invite_only', c.invite_only,
      'beta_member_limit', c.beta_member_limit,
      'beta_open', c.beta_open,
      'season_zero_open', c.season_zero_open)
      from public.founding_config c where c.id = 1),
    'comped', coalesce((
      select jsonb_agg(public.founder_admin_user_json(p) order by p.username)
        from public.profiles p
        join public.premium_entitlements e
          on e.user_id = p.id and e.source = 'founder_comp' and e.status = 'active'), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'reason', r.reason, 'status', r.status,
        'created_at', r.created_at, 'listing_id', r.listing_id,
        'listing_title', l.title, 'listing_status', l.status,
        'reporter_username', rp.username, 'seller_username', sp.username)
        order by r.created_at desc)
        from (select * from public.marketplace_reports
               where status in ('open', 'reviewed')
               order by created_at desc limit 50) r
        join public.listings l on l.id = r.listing_id
        left join public.profiles rp on rp.id = r.reporter_id
        left join public.profiles sp on sp.id = r.seller_id), '[]'::jsonb),
    'listings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'title', l.title, 'status', l.status,
        'price', l.price, 'created_at', l.created_at,
        'featured_at', l.featured_at, 'seller_username', p.username)
        order by (l.featured_at is not null) desc, l.created_at desc)
        from (select * from public.listings
               where status in ('active', 'ended')
               order by (featured_at is not null) desc, created_at desc
               limit 50) l
        left join public.profiles p on p.id = l.seller_id), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
        from (select id, actor_username, action, target_type, target_id,
                     target_username, before_state, after_state, reason, created_at
                from public.admin_audit_log
               order by created_at desc limit 50) a), '[]'::jsonb));
end $$;

create or replace function public.founder_admin_search_users(p_query text default '')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype;
  v_query text := lower(btrim(regexp_replace(coalesce(p_query, ''), '^@', '')));
  v_pattern text;
begin
  v_actor := public.founder_admin_actor();
  v_pattern := '%' || replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return jsonb_build_object('users', coalesce((
    select jsonb_agg(public.founder_admin_user_json(p)
             order by (lower(p.username) = v_query) desc, p.created_at desc)
      from (select * from public.profiles
             where username is not null
               and (v_query = ''
                    or lower(username) like v_pattern escape '\'
                    or lower(coalesce(display_name, '')) like v_pattern escape '\')
             order by (lower(username) = v_query) desc, created_at desc
             limit 25) p), '[]'::jsonb));
end $$;

-- ---------- badge / admission / premium / moderation ----------
create or replace function public.founder_admin_set_badge(
  p_username text, p_badge text, p_enabled boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_target public.profiles%rowtype := public.founder_admin_target(p_username);
  v_reason text := public.founder_admin_reason(p_reason);
  v_before jsonb := public.founder_admin_user_json(v_target);
begin
  if p_badge not in ('og', 'beta') then
    raise exception 'badge must be og or beta; Founder is locked to Travis' using errcode = '22023';
  end if;
  if lower(v_target.username) in ('starboytravi', 'xhearto') and not p_enabled then
    raise exception 'Travis Founder accounts keep OG and Beta' using errcode = '42501';
  end if;
  perform set_config('app.founder_admin', '1', true);
  if p_badge = 'og' then
    update public.profiles set is_og = p_enabled where id = v_target.id returning * into v_target;
  else
    update public.profiles set is_beta_tester = p_enabled where id = v_target.id returning * into v_target;
  end if;
  perform set_config('app.founder_admin', '', true);
  perform public.founder_admin_audit(v_actor,
    case when p_enabled then 'badge_grant' else 'badge_revoke' end,
    'profile', v_target.id::text, v_target.username, v_before,
    public.founder_admin_user_json(v_target) || jsonb_build_object('badge', p_badge),
    v_reason);
  return public.founder_admin_user_json(v_target);
end $$;

create or replace function public.founder_admin_set_beta_admission(
  p_username text, p_admitted boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_target public.profiles%rowtype := public.founder_admin_target(p_username);
  v_reason text := public.founder_admin_reason(p_reason);
  v_before jsonb := public.founder_admin_user_json(v_target);
begin
  if lower(v_target.username) in ('starboytravi', 'xhearto') and not p_admitted then
    raise exception 'Travis Founder accounts keep beta admission' using errcode = '42501';
  end if;
  perform set_config('app.founder_admin', '1', true);
  update public.profiles
     set beta_admitted_at = case when p_admitted
           then coalesce(beta_admitted_at, now()) else null end,
         is_beta_tester = case when p_admitted then true else is_beta_tester end
   where id = v_target.id
   returning * into v_target;
  perform set_config('app.founder_admin', '', true);
  perform public.founder_admin_audit(v_actor,
    case when p_admitted then 'beta_admission_grant' else 'beta_admission_revoke' end,
    'profile', v_target.id::text, v_target.username, v_before,
    public.founder_admin_user_json(v_target), v_reason);
  return public.founder_admin_user_json(v_target);
end $$;

create or replace function public.founder_admin_set_premium(
  p_username text, p_tier text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_target public.profiles%rowtype := public.founder_admin_target(p_username);
  v_reason text := public.founder_admin_reason(p_reason);
  v_before jsonb := public.founder_admin_user_json(v_target);
  v_tier text := nullif(lower(btrim(coalesce(p_tier, ''))), '');
begin
  if v_tier is not null and v_tier not in ('pro', 'dealer') then
    raise exception 'premium tier must be pro, dealer, or null to revoke' using errcode = '22023';
  end if;
  if lower(v_target.username) in ('starboytravi', 'xhearto')
     and coalesce(v_tier, '') <> 'dealer' then
    raise exception 'Travis Founder accounts keep permanent Dealer' using errcode = '42501';
  end if;

  update public.premium_entitlements
     set status = 'revoked', revoked_by = v_actor.id, revoked_at = now(),
         revoke_reason = v_reason, updated_at = now()
   where user_id = v_target.id
     and source = 'founder_comp' and status = 'active'
     and (v_tier is null or tier <> v_tier);

  if v_tier is not null then
    insert into public.premium_entitlements
      (user_id, tier, source, status, starts_at, expires_at, granted_by, grant_reason)
    values (v_target.id, v_tier, 'founder_comp', 'active', now(), null, v_actor.id, v_reason)
    on conflict (user_id) where source = 'founder_comp' and status = 'active'
    do nothing;
  end if;

  perform public.founder_admin_audit(v_actor,
    case when v_tier is null then 'premium_comp_revoke' else 'premium_comp_grant' end,
    'profile', v_target.id::text, v_target.username, v_before,
    public.founder_admin_user_json(v_target), v_reason);
  return public.founder_admin_user_json(v_target);
end $$;

create or replace function public.founder_admin_set_moderation(
  p_username text, p_status text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_target public.profiles%rowtype := public.founder_admin_target(p_username);
  v_reason text := public.founder_admin_reason(p_reason);
  v_before jsonb := public.founder_admin_user_json(v_target);
  v_status text := lower(btrim(coalesce(p_status, '')));
begin
  if v_status not in ('active', 'restricted', 'suspended') then
    raise exception 'moderation status must be active, restricted, or suspended' using errcode = '22023';
  end if;
  if lower(v_target.username) in ('starboytravi', 'xhearto') and v_status <> 'active' then
    raise exception 'Travis Founder accounts cannot be moderated' using errcode = '42501';
  end if;
  perform set_config('app.founder_admin', '1', true);
  update public.profiles
     set moderation_status = v_status,
         moderation_reason = case when v_status = 'active' then null else v_reason end,
         moderated_at = now(),
         moderated_by = v_actor.id
   where id = v_target.id
   returning * into v_target;
  perform set_config('app.founder_admin', '', true);
  perform public.founder_admin_audit(v_actor, 'account_moderation',
    'profile', v_target.id::text, v_target.username, v_before,
    public.founder_admin_user_json(v_target), v_reason);
  return public.founder_admin_user_json(v_target);
end $$;

-- ---------- limits ----------
create or replace function public.founder_admin_set_limits(
  p_beta_member_limit integer, p_invite_only boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_before public.founding_config%rowtype;
  v_after public.founding_config%rowtype;
  v_admitted integer;
begin
  select * into v_before from public.founding_config where id = 1 for update;
  if p_beta_member_limit is not null
     and (p_beta_member_limit < 1 or p_beta_member_limit > 1000) then
    raise exception 'beta member limit must be 1-1000' using errcode = '22023';
  end if;
  select count(*) into v_admitted from public.profiles where beta_admitted_at is not null;
  if p_beta_member_limit is not null and p_beta_member_limit < v_admitted then
    raise exception 'beta member limit cannot be below admitted members (%)', v_admitted
      using errcode = '22023';
  end if;
  update public.founding_config
     set beta_member_limit = coalesce(p_beta_member_limit, beta_member_limit),
         invite_only = coalesce(p_invite_only, invite_only)
   where id = 1
   returning * into v_after;
  perform public.founder_admin_audit(v_actor, 'limits_update',
    'founding_config', '1', null,
    jsonb_build_object('beta_member_limit', v_before.beta_member_limit,
                       'invite_only', v_before.invite_only, 'admitted', v_admitted),
    jsonb_build_object('beta_member_limit', v_after.beta_member_limit,
                       'invite_only', v_after.invite_only, 'admitted', v_admitted),
    v_reason);
  return jsonb_build_object(
    'beta_member_limit', v_after.beta_member_limit,
    'invite_only', v_after.invite_only,
    'admitted', v_admitted);
end $$;

-- ---------- listing / report moderation + featuring ----------
create or replace function public.founder_admin_moderate_listing(
  p_listing_id uuid, p_action text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_listing public.listings%rowtype;
  v_before jsonb;
  v_action text := lower(btrim(coalesce(p_action, '')));
begin
  if v_action not in ('feature', 'unfeature', 'end', 'restore') then
    raise exception 'listing action must be feature, unfeature, end, or restore' using errcode = '22023';
  end if;
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  v_before := jsonb_build_object('status', v_listing.status,
                                 'featured_at', v_listing.featured_at,
                                 'title', v_listing.title);

  if v_action = 'feature' then
    if v_listing.status <> 'active' then
      raise exception 'only an active listing can be featured' using errcode = '22023';
    end if;
    update public.listings set featured_at = coalesce(featured_at, now()),
      featured_by = v_actor.id, updated_at = now()
     where id = v_listing.id returning * into v_listing;
  elsif v_action = 'unfeature' then
    update public.listings set featured_at = null, featured_by = null, updated_at = now()
     where id = v_listing.id returning * into v_listing;
  elsif v_action = 'end' then
    if v_listing.status <> 'active' then
      raise exception 'only an active listing can be ended by admin' using errcode = '22023';
    end if;
    update public.listings set status = 'ended', ended_at = now(),
      featured_at = null, featured_by = null, updated_at = now()
     where id = v_listing.id returning * into v_listing;
  else
    if v_listing.status <> 'ended' then
      raise exception 'only an ended listing can be restored' using errcode = '22023';
    end if;
    if v_listing.collection_item_id is not null and exists (
      select 1 from public.listings l
       where l.id <> v_listing.id
         and l.collection_item_id = v_listing.collection_item_id
         and l.status in ('active', 'reserved')) then
      raise exception 'another live listing already uses that collection item' using errcode = '22023';
    end if;
    if v_listing.certification_number is not null and exists (
      select 1 from public.listings l
       where l.id <> v_listing.id
         and lower(l.certification_number) = lower(v_listing.certification_number)
         and l.status in ('active', 'reserved')) then
      raise exception 'another live listing already uses that certification number' using errcode = '22023';
    end if;
    update public.listings set status = 'active', ended_at = null, updated_at = now()
     where id = v_listing.id returning * into v_listing;
  end if;

  perform public.founder_admin_audit(v_actor, 'listing_' || v_action,
    'listing', v_listing.id::text,
    (select username from public.profiles where id = v_listing.seller_id),
    v_before,
    jsonb_build_object('status', v_listing.status,
                       'featured_at', v_listing.featured_at,
                       'title', v_listing.title),
    v_reason);
  return jsonb_build_object('id', v_listing.id, 'status', v_listing.status,
                            'featured_at', v_listing.featured_at, 'title', v_listing.title);
end $$;

create or replace function public.founder_admin_resolve_report(
  p_report_id uuid, p_status text, p_end_listing boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_report public.marketplace_reports%rowtype;
  v_before jsonb;
  v_status text := lower(btrim(coalesce(p_status, '')));
begin
  if v_status not in ('reviewed', 'closed') then
    raise exception 'report status must be reviewed or closed' using errcode = '22023';
  end if;
  select * into v_report from public.marketplace_reports where id = p_report_id for update;
  if not found then raise exception 'report not found' using errcode = 'P0002'; end if;
  v_before := to_jsonb(v_report);
  update public.marketplace_reports set status = v_status
   where id = v_report.id returning * into v_report;
  if coalesce(p_end_listing, false) then
    update public.listings
       set status = 'ended', ended_at = now(), featured_at = null,
           featured_by = null, updated_at = now()
     where id = v_report.listing_id and status = 'active';
  end if;
  perform public.founder_admin_audit(v_actor, 'report_resolve',
    'marketplace_report', v_report.id::text,
    (select username from public.profiles where id = v_report.seller_id),
    v_before,
    to_jsonb(v_report) || jsonb_build_object('ended_listing', coalesce(p_end_listing, false)),
    v_reason);
  return to_jsonb(v_report);
end $$;

-- ---------- marketplace enforcement + featured surfacing ----------
create or replace function public.marketplace_require_member()
returns uuid
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid(); v_profile public.profiles%rowtype;
begin
  if v_uid is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if v_profile.username is null then
    raise exception 'claim a username before using the marketplace' using errcode = '42501';
  end if;
  if v_profile.beta_admitted_at is null then
    raise exception 'marketplace is invite-beta only for now' using errcode = '42501';
  end if;
  if coalesce(v_profile.moderation_status, 'active') <> 'active' then
    raise exception 'marketplace access is restricted for this account' using errcode = '42501';
  end if;
  if exists (select 1 from auth.users u where u.id = v_uid and coalesce(u.is_anonymous, false)) then
    raise exception 'secure your account before using the marketplace' using errcode = '42501';
  end if;
  return v_uid;
end $$;

create or replace function public.marketplace_listing_json(p_listing_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', l.id, 'seller_id', l.seller_id, 'collection_item_id', l.collection_item_id,
    'card_id', l.card_id, 'variant_id', l.variant_id, 'title', l.title,
    'description', l.description, 'price', l.price, 'currency', l.currency,
    'shipping_price', l.shipping_price, 'shipping_method', l.shipping_method,
    'accepts_offers', l.accepts_offers, 'status', l.status, 'source', l.source,
    'grade_company', l.grade_company, 'grade', l.grade,
    'certification_number', l.certification_number, 'condition', l.condition,
    'featured', l.featured_at is not null, 'featured_at', l.featured_at,
    'created_at', l.created_at, 'updated_at', l.updated_at,
    'card', (select jsonb_build_object('id', c.id, 'name', c.name,
              'subject_name', c.subject_name, 'card_number', c.card_number,
              'set_name', c.set_name, 'category', c.category, 'year', c.year,
              'is_rookie', c.is_rookie)
             from public.cards c where c.id = l.card_id),
    'variant', (select jsonb_build_object('id', v.id, 'variant_name', v.variant_name,
              'finish', v.finish, 'rarity', v.rarity, 'language', v.language,
              'parallel_color', v.parallel_color, 'print_run', v.print_run,
              'is_default', v.is_default)
             from public.card_variants v where v.id = l.variant_id),
    'seller', (select jsonb_build_object('id', p.id, 'username', p.username,
              'display_name', p.display_name, 'avatar_url', p.avatar_url,
              'is_founder', p.is_founder, 'is_og', p.is_og,
              'is_beta_tester', p.is_beta_tester, 'created_at', p.created_at)
             from public.profiles p where p.id = l.seller_id),
    'seller_ratings', public.get_user_ratings(l.seller_id),
    'photos', coalesce((select jsonb_agg(ph.storage_path order by ph.sort_order, ph.created_at)
             from public.listing_photos ph where ph.listing_id = l.id), '[]'::jsonb),
    'catalog_photo', (select ci.storage_path from public.card_images ci
             where ci.card_id = l.card_id and ci.side = 'front'
               and (ci.variant_id is not distinct from l.variant_id or ci.variant_id is null)
             order by (ci.variant_id is not distinct from l.variant_id) desc, ci.created_at
             limit 1))
  from public.listings l where l.id = p_listing_id
$$;

create or replace function public.get_marketplace_listings(
  p_search text default null, p_category text default null,
  p_seller_id uuid default null, p_card_id uuid default null,
  p_sort text default 'newest', p_limit integer default 48, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member(); v_out jsonb;
begin
  select coalesce(jsonb_agg(public.marketplace_listing_json(id) order by ord), '[]'::jsonb)
    into v_out
  from (
    select l.id,
           row_number() over (
             order by case when p_sort = 'featured' and l.featured_at is not null then 0 else 1 end,
                      case when p_sort = 'featured' then l.featured_at end desc nulls last,
                      case when p_sort = 'price_low' then l.price end asc nulls last,
                      case when p_sort = 'price_high' then l.price end desc nulls last,
                      l.created_at desc) as ord
      from public.listings l
      join public.cards c on c.id = l.card_id
     where l.status = 'active'
       and not public.marketplace_blocked(v_uid, l.seller_id)
       and (p_seller_id is null or l.seller_id = p_seller_id)
       and (p_card_id is null or l.card_id = p_card_id)
       and (p_category is null or c.category = p_category)
       and (nullif(btrim(coalesce(p_search, '')), '') is null
            or l.title ilike '%' || btrim(p_search) || '%'
            or c.subject_name ilike '%' || btrim(p_search) || '%'
            or c.set_name ilike '%' || btrim(p_search) || '%')
     order by ord
     limit least(greatest(coalesce(p_limit, 48), 1), 100)
     offset greatest(coalesce(p_offset, 0), 0)
  ) s;
  return jsonb_build_object('listings', v_out);
end $$;

-- ---------- seed Travis permanent Dealer ----------
insert into public.premium_entitlements
  (user_id, tier, source, status, starts_at, expires_at, granted_by, grant_reason)
select p.id, 'dealer', 'founder_comp', 'active', now(), null, p.id,
       'Founder permanent Dealer (0038)'
  from public.profiles p
 where lower(p.username) in ('starboytravi', 'xhearto')
   and p.is_founder
on conflict (user_id) where source = 'founder_comp' and status = 'active'
do update set tier = 'dealer', expires_at = null, updated_at = now();

insert into public.admin_audit_log
  (actor_id, actor_username, action, target_type, target_id,
   target_username, before_state, after_state, reason)
select p.id, p.username, 'premium_comp_seed', 'profile', p.id::text,
       p.username, null,
       jsonb_build_object('tier', 'dealer', 'source', 'founder_comp', 'permanent', true),
       'Founder permanent Dealer (0038)'
  from public.profiles p
 where lower(p.username) in ('starboytravi', 'xhearto')
   and p.is_founder
   and not exists (
     select 1 from public.admin_audit_log a
      where a.action = 'premium_comp_seed' and a.target_id = p.id::text);

-- ---------- grants ----------
revoke all on function public.founder_admin_actor() from public, anon, authenticated;
revoke all on function public.founder_admin_reason(text) from public, anon, authenticated;
revoke all on function public.founder_admin_audit(public.profiles, text, text, text, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.effective_premium_entitlement(uuid) from public, anon, authenticated;
revoke all on function public.founder_admin_user_json(public.profiles) from public, anon, authenticated;
revoke all on function public.founder_admin_target(text) from public, anon, authenticated;
revoke all on function public.marketplace_require_member() from public, anon, authenticated;
revoke all on function public.marketplace_listing_json(uuid) from public, anon, authenticated;

revoke all on function public.get_my_entitlement() from public, anon;
revoke all on function public.founder_admin_overview() from public, anon;
revoke all on function public.founder_admin_search_users(text) from public, anon;
revoke all on function public.founder_admin_set_badge(text, text, boolean, text) from public, anon;
revoke all on function public.founder_admin_set_beta_admission(text, boolean, text) from public, anon;
revoke all on function public.founder_admin_set_premium(text, text, text) from public, anon;
revoke all on function public.founder_admin_set_moderation(text, text, text) from public, anon;
revoke all on function public.founder_admin_set_limits(integer, boolean, text) from public, anon;
revoke all on function public.founder_admin_moderate_listing(uuid, text, text) from public, anon;
revoke all on function public.founder_admin_resolve_report(uuid, text, boolean, text) from public, anon;
revoke all on function public.get_marketplace_listings(text, text, uuid, uuid, text, integer, integer) from public, anon;

grant execute on function public.get_my_entitlement() to authenticated;
grant execute on function public.founder_admin_overview() to authenticated;
grant execute on function public.founder_admin_search_users(text) to authenticated;
grant execute on function public.founder_admin_set_badge(text, text, boolean, text) to authenticated;
grant execute on function public.founder_admin_set_beta_admission(text, boolean, text) to authenticated;
grant execute on function public.founder_admin_set_premium(text, text, text) to authenticated;
grant execute on function public.founder_admin_set_moderation(text, text, text) to authenticated;
grant execute on function public.founder_admin_set_limits(integer, boolean, text) to authenticated;
grant execute on function public.founder_admin_moderate_listing(uuid, text, text) to authenticated;
grant execute on function public.founder_admin_resolve_report(uuid, text, boolean, text) to authenticated;
grant execute on function public.get_marketplace_listings(text, text, uuid, uuid, text, integer, integer) to authenticated;

-- Fail closed if the intended Founder state was not reached.
do $$
declare
  v_founders integer;
  v_travis_dealer integer;
begin
  select count(*) into v_founders from public.profiles where is_founder;
  select count(*) into v_travis_dealer
    from public.profiles p
    join public.premium_entitlements e on e.user_id = p.id
   where lower(p.username) in ('starboytravi', 'xhearto')
     and p.is_founder
     and e.source = 'founder_comp'
     and e.status = 'active'
     and e.tier = 'dealer'
     and e.expires_at is null;
  if v_founders <> 2 or v_travis_dealer <> 2 then
    raise exception 'founder_admin verification failed: founders=%, travis_dealer=%',
      v_founders, v_travis_dealer;
  end if;
end $$;
