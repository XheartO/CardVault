-- 0021_founder_badge.sql — Founder insignia for Travis (Dec 21, 2026)
--
-- One-of-one premium accolade for IridesMint's creator, distinct from
-- Founding OG (season zero) and Beta (closed-beta tester).
--
-- Security:
--   * Server-granted only. Anon/authenticated clients cannot self-grant,
--     revoke, or backdate Founder on INSERT or UPDATE; the existing
--     guard_founding_og trigger is extended in place and preserves the
--     live auth.role() client detection + OG/Beta behavior from 0018.
--   * A partial unique index enforces at most one Founder profile.
--   * The grant below only matches username 'starboytravi' when that
--     profile is backed by a non-anonymous, email-confirmed auth user.
--   * Server grants stamp founder_since with now() on the false->true
--     transition, so a supplied timestamp cannot backdate the grant.
--
-- Additive + idempotent. FULL HOLD/catalog/worker untouched.

alter table public.profiles
  add column if not exists is_founder boolean not null default false,
  add column if not exists founder_since timestamptz;

comment on column public.profiles.is_founder is
  'Founder insignia (0021). One-of-one, server-granted only; permanent.';
comment on column public.profiles.founder_since is
  'When the Founder insignia was granted server-side (0021).';

create unique index if not exists profiles_one_founder_idx
  on public.profiles ((true))
  where is_founder;

create or replace function public.guard_founding_og()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.founding_config%rowtype;
  v_is_client boolean := coalesce(auth.role(), '') in ('anon', 'authenticated');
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
      -- Founder is never auto-granted and never client-claimable.
      new.is_founder := false;
      new.founder_since := null;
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
  else
    if new.is_og and not old.is_og then
      new.og_since := coalesce(new.og_since, now());
    end if;
    if new.is_beta_tester and not old.is_beta_tester then
      new.beta_joined_at := coalesce(new.beta_joined_at, now());
    end if;
    if new.is_founder and not old.is_founder then
      -- Stamp at grant time; ignore any supplied/backdated timestamp.
      new.founder_since := now();
    elsif not new.is_founder then
      new.founder_since := null;
    elsif old.founder_since is not null then
      -- Preserve the original grant time on later server updates.
      new.founder_since := old.founder_since;
    else
      new.founder_since := coalesce(new.founder_since, now());
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_founding_og_guard on public.profiles;
create trigger profiles_founding_og_guard
  before insert or update on public.profiles
  for each row execute function public.guard_founding_og();

-- Grant Travis only, and only if the claimed account is secured.
update public.profiles p
   set is_founder = true
 where p.username = 'starboytravi'
   and p.is_founder = false
   and exists (
     select 1
       from auth.users u
      where u.id = p.id
        and coalesce(u.is_anonymous, false) = false
        and u.email_confirmed_at is not null
   );

-- Verify:
--   select username, is_founder, founder_since, is_og, is_beta_tester
--     from public.profiles where is_founder;
--   select count(*) from public.profiles where is_founder; -- must be 1
-- Rollback:
--   update public.profiles set is_founder = false, founder_since = null
--    where username = 'starboytravi';
--   drop index if exists public.profiles_one_founder_idx;
--   -- Restore guard_founding_og from 0018 live definition, then:
--   alter table public.profiles
--     drop column if exists founder_since,
--     drop column if exists is_founder;
