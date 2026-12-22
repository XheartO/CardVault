-- 0026_invite_only_beta.sql — invite-only beta capability (Dec 22, 2026)
--
-- CAPABILITY ONLY: founding_config.invite_only defaults to FALSE, so
-- applying this changes nothing for Travis, Trevor, or anyone else.
-- Activation is a separate explicit Travis decision:
--   update public.founding_config set invite_only = true where id = 1;
-- Do NOT activate until Trevor has an invite code (or a manual grant)
-- and the 15-member limit definition is confirmed (see below).
--
-- Design:
--   * Invite codes are stored only as SHA-256 hashes. The plaintext is
--     returned once by create_beta_invite() (server/service only).
--   * redeem_beta_invite() is the only client path to admission. It
--     requires a secured (non-anonymous) account, rejects invalid /
--     expired / revoked / exhausted codes, and enforces the member
--     limit under a row lock on founding_config (no race past the cap).
--   * beta_member_limit (default 15) counts TOTAL admitted members,
--     including grandfathered Travis. Change the config value before
--     activation if 15 was meant as 15 invitees besides Travis.
--   * Existing claimed profiles are grandfathered (beta_admitted_at
--     backfilled), so Travis can never be locked out by activation.
--   * A trigger backstop blocks username claims while invite_only is
--     on unless the profile is admitted, and clients cannot set
--     beta_admitted_at themselves. Existing claimed usernames are
--     untouched (only null -> claimed transitions are gated), so an
--     already-claimed member is never locked out.
--   * Signup itself is not blocked: an uninvited account can exist and
--     redeem later; it just cannot claim a username / enter while
--     invite_only is on. That keeps Trevor's path recoverable.
--
-- Additive + idempotent. Catalog/worker/Founder untouched.

alter table public.founding_config
  add column if not exists invite_only boolean not null default false,
  add column if not exists beta_member_limit integer not null default 15
    check (beta_member_limit between 1 and 1000);

alter table public.profiles
  add column if not exists beta_admitted_at timestamptz;

comment on column public.founding_config.invite_only is
  'Invite-only beta gate (0026). Default false = capability installed, not activated. Activation needs explicit Travis decision.';
comment on column public.founding_config.beta_member_limit is
  'Max total admitted beta members incl. grandfathered profiles (0026). Default 15.';
comment on column public.profiles.beta_admitted_at is
  'When this profile was admitted to the beta (0026). Server/RPC-granted only; grandfathered for pre-0026 claimed profiles.';

-- Grandfather everyone already claimed (Travis). Idempotent.
update public.profiles
   set beta_admitted_at = coalesce(beta_admitted_at, created_at, now())
 where username is not null;

create table if not exists public.beta_invites (
  id          uuid primary key default gen_random_uuid(),
  code_hash   text not null unique,
  label       text,
  max_uses    integer not null default 1 check (max_uses between 1 and 100),
  uses        integer not null default 0 check (uses >= 0),
  expires_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.beta_invite_redemptions (
  invite_id   uuid not null references public.beta_invites(id),
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (invite_id, user_id)
);

alter table public.beta_invites enable row level security;
alter table public.beta_invite_redemptions enable row level security;
revoke all on public.beta_invites from public, anon, authenticated;
revoke all on public.beta_invite_redemptions from public, anon, authenticated;
-- No policies on purpose: clients only reach these via the RPCs below.

create or replace function public.beta_invite_hash(p_code text)
returns text
language sql
immutable
as $$ select encode(sha256(convert_to(lower(trim(coalesce(p_code, ''))), 'UTF8')), 'hex') $$;

-- Server-only: mint an invite. Returns the plaintext code ONCE.
create or replace function public.create_beta_invite(
  p_label text default null,
  p_max_uses integer default 1,
  p_expires_at timestamptz default null
)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'invite_create_forbidden' using errcode = '42501';
  end if;
  v_code := 'im-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20)
                 || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  insert into public.beta_invites (code_hash, label, max_uses, expires_at)
  values (public.beta_invite_hash(v_code), p_label,
          least(greatest(coalesce(p_max_uses, 1), 1), 100), p_expires_at);
  return v_code;
end $$;

revoke all on function public.create_beta_invite(text, integer, timestamptz)
  from public, anon, authenticated;

-- Client path: redeem a code for the signed-in, secured account.
create or replace function public.redeem_beta_invite(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cfg public.founding_config%rowtype;
  v_invite public.beta_invites%rowtype;
  v_admitted timestamptz;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'invite_sign_in_required' using errcode = '42501';
  end if;
  if exists (select 1 from auth.users u
              where u.id = v_uid and coalesce(u.is_anonymous, false)) then
    raise exception 'invite_secured_account_required' using errcode = '42501';
  end if;

  -- Serialize admission so the limit cannot be raced.
  select * into v_cfg from public.founding_config where id = 1 for update;

  select beta_admitted_at into v_admitted
    from public.profiles where id = v_uid;
  if v_admitted is not null then
    return jsonb_build_object('ok', true, 'already_admitted', true);
  end if;

  select * into v_invite from public.beta_invites
   where code_hash = public.beta_invite_hash(p_code)
   for update;
  if not found then
    raise exception 'invite_invalid' using errcode = '22023';
  end if;
  if v_invite.revoked_at is not null then
    raise exception 'invite_revoked' using errcode = '22023';
  end if;
  if v_invite.expires_at is not null and now() >= v_invite.expires_at then
    raise exception 'invite_expired' using errcode = '22023';
  end if;
  if v_invite.uses >= v_invite.max_uses then
    raise exception 'invite_exhausted' using errcode = '22023';
  end if;

  select count(*) into v_count from public.profiles
   where beta_admitted_at is not null;
  if v_count >= coalesce(v_cfg.beta_member_limit, 15) then
    raise exception 'beta_full' using errcode = '22023';
  end if;

  insert into public.beta_invite_redemptions (invite_id, user_id)
  values (v_invite.id, v_uid)
  on conflict (user_id) do nothing;
  update public.beta_invites set uses = uses + 1 where id = v_invite.id;

  perform set_config('app.beta_redeem', '1', true);
  insert into public.profiles (id, beta_admitted_at)
  values (v_uid, now())
  on conflict (id) do update set beta_admitted_at = now();
  perform set_config('app.beta_redeem', '', true);

  return jsonb_build_object('ok', true, 'already_admitted', false);
end $$;

revoke all on function public.redeem_beta_invite(text) from public, anon;
grant execute on function public.redeem_beta_invite(text) to authenticated;

-- Client path: does this account need an invite right now?
create or replace function public.beta_admission_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.founding_config%rowtype;
  v_admitted timestamptz;
begin
  select * into v_cfg from public.founding_config where id = 1;
  if auth.uid() is not null then
    select beta_admitted_at into v_admitted
      from public.profiles where id = auth.uid();
  end if;
  return jsonb_build_object(
    'invite_only', coalesce(v_cfg.invite_only, false),
    'admitted', v_admitted is not null,
    'beta_member_limit', coalesce(v_cfg.beta_member_limit, 15)
  );
end $$;

revoke all on function public.beta_admission_status() from public, anon;
grant execute on function public.beta_admission_status() to authenticated;

-- Backstop: while invite_only is on, a client cannot claim a username
-- without admission, and can never self-grant admission.
create or replace function public.guard_beta_admission()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.founding_config%rowtype;
  v_is_client boolean := coalesce(auth.role(), '') in ('anon', 'authenticated');
  v_count integer;
  v_existing public.profiles%rowtype;
  v_was_claimed boolean := false;
begin
  -- claimUsername() upserts: a BEFORE INSERT trigger fires on the
  -- proposed row even when ON CONFLICT will update an existing
  -- (signup-trigger-created, possibly admitted) profile. Resolve
  -- against the existing row so admitted members are not blocked
  -- and self-grants via the proposed row are ignored.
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

drop trigger if exists profiles_beta_admission_guard on public.profiles;
create trigger profiles_beta_admission_guard
  before insert or update on public.profiles
  for each row execute function public.guard_beta_admission();

-- Verify (read-only):
--   select invite_only, beta_member_limit, beta_open, season_zero_open
--     from public.founding_config where id = 1;  -- invite_only must be false
--   select username, beta_admitted_at is not null as admitted, is_founder
--     from public.profiles;                      -- Travis admitted+founder
-- Activation (Travis decision only, after Trevor has a code):
--   select public.create_beta_invite('Trevor', 1, now() + interval '30 days');
--   update public.founding_config set invite_only = true where id = 1;
-- Deactivation / rollback:
--   update public.founding_config set invite_only = false where id = 1;
--   drop trigger if exists profiles_beta_admission_guard on public.profiles;
--   drop function if exists public.guard_beta_admission();
--   drop function if exists public.beta_admission_status();
--   drop function if exists public.redeem_beta_invite(text);
--   drop function if exists public.create_beta_invite(text, integer, timestamptz);
--   drop function if exists public.beta_invite_hash(text);
--   drop table if exists public.beta_invite_redemptions;
--   drop table if exists public.beta_invites;
--   alter table public.profiles drop column if exists beta_admitted_at;
--   alter table public.founding_config
--     drop column if exists invite_only,
--     drop column if exists beta_member_limit;
