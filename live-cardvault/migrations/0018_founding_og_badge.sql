-- 0018_founding_og_badge.sql — Founding OG + Beta insignia (Dec 19, 2026)
--
-- Two permanent accolades (Travis, Dec 19):
--   * Founding OG — anyone who started in season zero (before public
--     launch / season 1). Existing profiles are backfilled; new profiles
--     auto-grant while founding_config.season_zero_open is true.
--   * Beta insignia — closed-beta testers (Trevor first). New profiles
--     auto-grant while founding_config.beta_open is true; existing
--     accounts are NOT mass-backfilled, grant manually if needed:
--       update public.profiles
--          set is_beta_tester = true,
--              beta_joined_at = coalesce(beta_joined_at, now())
--        where username = '<trevor-username>';
--     (OG manual grant is the same shape with is_og / og_since.)
--
-- Cutoffs (independent, SQL editor / service role only):
--   * Closed beta ends:
--       update public.founding_config set beta_open = false, beta_cutoff = now() where id = 1;
--   * Public launch / season 1 starts (season zero ends):
--       update public.founding_config set season_zero_open = false, season_zero_cutoff = now() where id = 1;
--   Badges already earned are permanent and stay after either cutoff.
--
-- No self-claim: anon/authenticated clients cannot set or change either
-- flag through the profiles upsert — the trigger preserves server values
-- on client updates and only auto-grants on insert inside the windows.
-- Additive + idempotent.

alter table public.profiles
  add column if not exists is_og boolean not null default false,
  add column if not exists og_since timestamptz,
  add column if not exists is_beta_tester boolean not null default false,
  add column if not exists beta_joined_at timestamptz;

comment on column public.profiles.is_og is
  'Founding OG season-zero badge (0018). Server-granted only; permanent.';
comment on column public.profiles.is_beta_tester is
  'Beta insignia closed-beta badge (0018). Server-granted only; permanent.';

-- Season-zero backfill: every profile that exists before launch started
-- in season zero by definition. Beta is deliberately not backfilled.
update public.profiles
   set is_og = true, og_since = coalesce(og_since, created_at, now())
 where is_og = false;

create table if not exists public.founding_config (
  id integer primary key check (id = 1),
  season_zero_open boolean not null default true,
  season_zero_cutoff timestamptz,
  beta_open boolean not null default true,
  beta_cutoff timestamptz
);

insert into public.founding_config (id) values (1)
on conflict (id) do nothing;

alter table public.founding_config enable row level security;
revoke all on public.founding_config from public, anon, authenticated;
-- No policies: clients never read or write founding config.

create or replace function public.guard_founding_og()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.founding_config%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_cfg from public.founding_config where id = 1;
    if coalesce(v_cfg.season_zero_open, false)
       and (v_cfg.season_zero_cutoff is null or now() < v_cfg.season_zero_cutoff) then
      new.is_og := true;
      new.og_since := coalesce(new.og_since, now());
    elsif current_user in ('anon', 'authenticated') then
      new.is_og := false;
      new.og_since := null;
    end if;
    if coalesce(v_cfg.beta_open, false)
       and (v_cfg.beta_cutoff is null or now() < v_cfg.beta_cutoff) then
      new.is_beta_tester := true;
      new.beta_joined_at := coalesce(new.beta_joined_at, now());
    elsif current_user in ('anon', 'authenticated') then
      new.is_beta_tester := false;
      new.beta_joined_at := null;
    end if;
    if new.is_og then new.og_since := coalesce(new.og_since, now()); end if;
    if new.is_beta_tester then
      new.beta_joined_at := coalesce(new.beta_joined_at, now());
    end if;
    return new;
  end if;

  -- UPDATE: clients can never grant, revoke, or move either badge.
  if current_user in ('anon', 'authenticated') then
    new.is_og := old.is_og;
    new.og_since := old.og_since;
    new.is_beta_tester := old.is_beta_tester;
    new.beta_joined_at := old.beta_joined_at;
  else
    if new.is_og and not old.is_og then
      new.og_since := coalesce(new.og_since, now());
    end if;
    if new.is_beta_tester and not old.is_beta_tester then
      new.beta_joined_at := coalesce(new.beta_joined_at, now());
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_founding_og_guard on public.profiles;
create trigger profiles_founding_og_guard
  before insert or update on public.profiles
  for each row execute function public.guard_founding_og();

-- Verify:
--   select count(*) filter (where is_og) as og,
--          count(*) filter (where is_beta_tester) as beta
--     from public.profiles;
--   select * from public.founding_config;
-- Rollback:
--   drop trigger if exists profiles_founding_og_guard on public.profiles;
--   drop function if exists public.guard_founding_og();
--   drop table if exists public.founding_config;
--   alter table public.profiles
--     drop column if exists beta_joined_at,
--     drop column if exists is_beta_tester,
--     drop column if exists og_since,
--     drop column if exists is_og;
