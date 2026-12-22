-- 0025_user_follows.sql — follow accounts + counts/lists (Dec 21, 2026)
-- Members can follow other claimed collector accounts. No self-follow,
-- one row per follower/followee pair, blocks sever follows both ways.
-- Counts/lists are member-only RPCs returning safe profile columns for
-- claimed usernames only; nobody writes the table directly.

create table if not exists public.user_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists user_follows_followee_idx
  on public.user_follows (followee_id, created_at desc);
create index if not exists user_follows_follower_idx
  on public.user_follows (follower_id, created_at desc);

alter table public.user_follows enable row level security;

-- Participants may read their own follow edges; all writes go through
-- follow_user/unfollow_user below (no insert/update/delete policies).
drop policy if exists user_follows_select_participant on public.user_follows;
create policy user_follows_select_participant
  on public.user_follows for select to authenticated
  using (follower_id = auth.uid() or followee_id = auth.uid());

create or replace function public.assert_can_follow(p_target uuid)
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_target is null or p_target = auth.uid() then
    raise exception 'you cannot follow yourself';
  end if;
  if not exists (select 1 from public.profiles
                  where id = auth.uid() and username is not null) then
    raise exception 'claim a username before following collectors'
      using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles
                  where id = p_target and username is not null) then
    raise exception 'collector not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.user_blocks
              where (blocker_id = auth.uid() and blocked_id = p_target)
                 or (blocker_id = p_target and blocked_id = auth.uid())) then
    raise exception 'you cannot follow this collector' using errcode = '42501';
  end if;
end $$;

create or replace function public.get_follow_state(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated'
      then jsonb_build_object('error', 'sign in required')
    else jsonb_build_object(
      'user_id', p_user_id,
      'followers_count', (select count(*) from public.user_follows f
        join public.profiles p on p.id = f.follower_id and p.username is not null
        where f.followee_id = p_user_id),
      'following_count', (select count(*) from public.user_follows f
        join public.profiles p on p.id = f.followee_id and p.username is not null
        where f.follower_id = p_user_id),
      'is_following', exists (select 1 from public.user_follows
        where follower_id = auth.uid() and followee_id = p_user_id),
      'follows_you', exists (select 1 from public.user_follows
        where follower_id = p_user_id and followee_id = auth.uid()),
      'is_self', p_user_id = auth.uid())
  end
$$;

create or replace function public.follow_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.assert_can_follow(p_user_id);
  insert into public.user_follows (follower_id, followee_id)
  values (auth.uid(), p_user_id)
  on conflict (follower_id, followee_id) do nothing;
  return public.get_follow_state(p_user_id);
end $$;

create or replace function public.unfollow_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  delete from public.user_follows
   where follower_id = auth.uid() and followee_id = p_user_id;
  return public.get_follow_state(p_user_id);
end $$;

-- Followers/following lists: claimed accounts only, safe columns only,
-- and anyone in a block relationship with the viewer is hidden.
create or replace function public.get_follow_list(
  p_user_id uuid,
  p_kind text,
  p_limit int default 50
) returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_rows jsonb;
begin
  if auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_kind not in ('followers', 'following') then
    raise exception 'kind must be followers or following';
  end if;
  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.followed_at desc), '[]'::jsonb)
    into v_rows
  from (
    select p.id, p.username, p.display_name, p.avatar_url,
           p.is_founder, p.is_og, p.is_beta_tester,
           f.created_at as followed_at,
           exists (select 1 from public.user_follows mine
                    where mine.follower_id = auth.uid()
                      and mine.followee_id = p.id) as is_following,
           p.id = auth.uid() as is_self
      from public.user_follows f
      join public.profiles p
        on p.id = case when p_kind = 'followers' then f.follower_id
                       else f.followee_id end
       and p.username is not null
     where (case when p_kind = 'followers' then f.followee_id
                 else f.follower_id end) = p_user_id
       and not exists (select 1 from public.user_blocks b
                        where (b.blocker_id = auth.uid() and b.blocked_id = p.id)
                           or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
     order by f.created_at desc
     limit v_limit
  ) t;
  return jsonb_build_object('user_id', p_user_id, 'kind', p_kind,
                            'people', v_rows);
end $$;

-- Blocking severs the follow relationship in both directions.
create or replace function public.sever_follows_on_block()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.user_follows
   where (follower_id = new.blocker_id and followee_id = new.blocked_id)
      or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return new;
end $$;

drop trigger if exists user_blocks_sever_follows on public.user_blocks;
create trigger user_blocks_sever_follows
  after insert on public.user_blocks
  for each row execute function public.sever_follows_on_block();

revoke all on function public.assert_can_follow(uuid) from public, anon, authenticated;
revoke all on function public.get_follow_state(uuid) from public, anon;
revoke all on function public.follow_user(uuid) from public, anon;
revoke all on function public.unfollow_user(uuid) from public, anon;
revoke all on function public.get_follow_list(uuid, text, int) from public, anon;
grant execute on function public.get_follow_state(uuid) to authenticated;
grant execute on function public.follow_user(uuid) to authenticated;
grant execute on function public.unfollow_user(uuid) to authenticated;
grant execute on function public.get_follow_list(uuid, text, int) to authenticated;

comment on table public.user_follows is
  'Member follows: no self-follow, unique pair, blocks sever both ways (0025).';
