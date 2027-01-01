-- 0053_founder_recent_signups.sql — Founder Admin recent sign-ups (Jan 1, 2027)
--
-- Travis asked to see recent sign-ups in his special Founder settings.
-- Read-only RPC: auth.users (sign-up time, email, confirmed/anonymous,
-- provider, last sign-in) joined to profiles (username claim, badges,
-- beta admission). Locked server-side by founder_admin_actor() to
-- @starboytravi / @xhearto + is_founder + secured email-confirmed auth
-- (0038). No mutation, no audit entry (reads are not admin actions).

create or replace function public.founder_admin_recent_signups(
  p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  v_actor := public.founder_admin_actor();
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'total_auth', (select count(*) from auth.users),
      'secured', (select count(*) from auth.users
                   where coalesce(is_anonymous, false) = false),
      'anonymous', (select count(*) from auth.users
                     where coalesce(is_anonymous, false)),
      'claimed', (select count(*) from public.profiles
                   where username is not null),
      'unclaimed_secured', (
        select count(*) from auth.users u
         where coalesce(u.is_anonymous, false) = false
           and not exists (select 1 from public.profiles p
                            where p.id = u.id and p.username is not null)),
      'beta_admitted', (select count(*) from public.profiles
                         where beta_admitted_at is not null),
      'signups_24h', (select count(*) from auth.users
                       where coalesce(is_anonymous, false) = false
                         and created_at >= now() - interval '24 hours'),
      'signups_7d', (select count(*) from auth.users
                      where coalesce(is_anonymous, false) = false
                        and created_at >= now() - interval '7 days')),
    'signups', coalesce((
      select jsonb_agg(row_json order by signed_up_at desc)
        from (
          select u.created_at as signed_up_at,
                 jsonb_build_object(
                   'id', u.id,
                   'email', u.email,
                   'is_anonymous', coalesce(u.is_anonymous, false),
                   'email_confirmed', u.email_confirmed_at is not null,
                   'email_confirmed_at', u.email_confirmed_at,
                   'provider', coalesce(u.raw_app_meta_data ->> 'provider', 'email'),
                   'signed_up_at', u.created_at,
                   'last_sign_in_at', u.last_sign_in_at,
                   'username', p.username,
                   'display_name', p.display_name,
                   'avatar_url', p.avatar_url,
                   'profile_created_at', p.created_at,
                   'is_founder', coalesce(p.is_founder, false),
                   'is_og', coalesce(p.is_og, false),
                   'is_beta_tester', coalesce(p.is_beta_tester, false),
                   'beta_admitted', p.beta_admitted_at is not null,
                   'beta_admitted_at', p.beta_admitted_at,
                   'moderation_status', coalesce(p.moderation_status, 'active')
                 ) as row_json
            from auth.users u
            left join public.profiles p on p.id = u.id
           order by u.created_at desc
           limit v_limit
        ) recent), '[]'::jsonb));
end $$;

-- Admit/revoke a sign-up before it claims a username (the Trevor case:
-- secured + email-confirmed, no username yet). Same audit + Founder
-- protections as founder_admin_set_beta_admission (0038).
create or replace function public.founder_admin_set_signup_admission(
  p_user_id uuid, p_admitted boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_auth auth.users%rowtype;
  v_target public.profiles%rowtype;
  v_before jsonb;
begin
  select * into v_auth from auth.users where id = p_user_id;
  if not found then
    raise exception 'sign-up not found' using errcode = 'P0002';
  end if;
  if coalesce(v_auth.is_anonymous, false) then
    raise exception 'anonymous guest sessions cannot be admitted' using errcode = '22023';
  end if;
  select * into v_target from public.profiles where id = p_user_id;
  if found and lower(coalesce(v_target.username, '')) in ('starboytravi', 'xhearto')
     and not p_admitted then
    raise exception 'Travis Founder accounts keep beta admission' using errcode = '42501';
  end if;
  v_before := case when v_target.id is null then null
                   else public.founder_admin_user_json(v_target) end;
  perform set_config('app.founder_admin', '1', true);
  insert into public.profiles (id, beta_admitted_at, is_beta_tester)
  values (p_user_id,
          case when p_admitted then now() else null end,
          coalesce(p_admitted, false))
  on conflict (id) do update
     set beta_admitted_at = case when p_admitted
           then coalesce(public.profiles.beta_admitted_at, now()) else null end,
         is_beta_tester = case when p_admitted then true
                               else public.profiles.is_beta_tester end
  returning * into v_target;
  perform set_config('app.founder_admin', '', true);
  perform public.founder_admin_audit(v_actor,
    case when p_admitted then 'beta_admission_grant' else 'beta_admission_revoke' end,
    'profile', v_target.id::text, v_target.username, v_before,
    public.founder_admin_user_json(v_target)
      || jsonb_build_object('signup_email', v_auth.email, 'via', 'recent_signups'),
    v_reason);
  return public.founder_admin_user_json(v_target);
end $$;

revoke all on function public.founder_admin_recent_signups(integer)
  from public, anon;
grant execute on function public.founder_admin_recent_signups(integer)
  to authenticated;
revoke all on function public.founder_admin_set_signup_admission(uuid, boolean, text)
  from public, anon;
grant execute on function public.founder_admin_set_signup_admission(uuid, boolean, text)
  to authenticated;

comment on function public.founder_admin_recent_signups(integer) is
  'Founder-only recent sign-ups list (0053): auth sign-up joined to profile claim/badges/admission. Read-only.';
