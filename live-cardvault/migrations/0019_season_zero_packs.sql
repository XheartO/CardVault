-- 0019_season_zero_packs.sql — IridesMint-exclusive Season Zero packs
-- Original mythical creatures, earned only (first/daily/scan/XP/streak/shards).
-- No purchase, no cash-out, no real-world value. Rolls are server-side only;
-- clients cannot read/write pack tables directly or choose their pulls.
-- Additive + idempotent.

create table if not exists public.season_zero_cards (
  code text primary key,
  name text not null,
  rarity text not null check (rarity in ('Common','Rare','Holo','Ultra','Mythic')),
  sort integer not null
);
insert into public.season_zero_cards(code,name,rarity,sort) values
('verdant-sprite','Verdant Sprite','Common',1),('moonmoth','Moonmoth','Common',2),
('emberkit','Emberkit','Common',3),('tidepool-nymph','Tidepool Nymph','Common',4),
('stoneback-tortoise','Stoneback Tortoise','Common',5),('gloomcap-fungi','Gloomcap Fungi','Common',6),
('sparkfin-minnow','Sparkfin Minnow','Common',7),('duskbat','Duskbat','Common',8),
('bramble-imp','Bramble Imp','Common',9),('frostpetal-hare','Frostpetal Hare','Common',10),
('coppercoil-serpent','Coppercoil Serpent','Common',11),('lantern-jelly','Lantern Jelly','Common',12),
('prism-shard','Prism Shard','Rare',13),('lunar-kitsune','Lunar Kitsune','Rare',14),
('tide-serpent','Tide Serpent','Rare',15),('obsidian-stag','Obsidian Stag','Rare',16),
('solar-moth','Solar Moth','Rare',17),('thornback-drake','Thornback Drake','Rare',18),
('mistral-roc','Mistral Roc','Rare',19),('gravebloom-dryad','Gravebloom Dryad','Rare',20),
('crystalback-wolf','Crystalback Wolf','Rare',21),('ember-phoenix','Ember Phoenix','Holo',22),
('aurora-seraph','Aurora Seraph','Holo',23),('voidglass-leviathan','Voidglass Leviathan','Holo',24),
('starforge-golem','Starforge Golem','Holo',25),('celestial-kirin','Celestial Kirin','Holo',26),
('nightmare-bloom','Nightmare Bloom','Holo',27),('starforge-gem','Starforge Gem','Ultra',28),
('chrono-wyrm','Chrono Wyrm','Ultra',29),('eclipse-chimera','Eclipse Chimera','Ultra',30),
('aurora-wyrm','Aurora Wyrm','Mythic',31),('iridescent-sovereign','Iridescent Sovereign','Mythic',32)
on conflict (code) do update set name=excluded.name, rarity=excluded.rarity, sort=excluded.sort;

create table if not exists public.season_zero_pack_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  shards integer not null default 0 check (shards >= 0),
  packs_opened integer not null default 0 check (packs_opened >= 0),
  first_pack_opened_at timestamptz,
  last_daily_pack_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.season_zero_inventory (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_code text not null references public.season_zero_cards(code),
  variant text not null default 'standard' check (variant in ('standard','og','beta')),
  copies integer not null default 1 check (copies >= 1),
  first_pulled_at timestamptz not null default now(),
  last_pulled_at timestamptz not null default now(),
  primary key (user_id, card_code, variant)
);
create table if not exists public.season_zero_pack_opens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_key text not null,
  source_label text not null,
  pulls jsonb not null,
  shards_earned integer not null default 0,
  shards_spent integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, source_key)
);

alter table public.season_zero_cards enable row level security;
alter table public.season_zero_pack_state enable row level security;
alter table public.season_zero_inventory enable row level security;
alter table public.season_zero_pack_opens enable row level security;
revoke all on public.season_zero_cards, public.season_zero_pack_state,
  public.season_zero_inventory, public.season_zero_pack_opens from public, anon, authenticated;
-- No client policies: SECURITY DEFINER RPCs below are the only doors.

create or replace function public.season_zero_eligible(p_user uuid, p_state public.season_zero_pack_state)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  v_today date := (now() at time zone 'America/Phoenix')::date;
  v_out jsonb := '[]'::jsonb; v_scans integer; v_xp integer; v_streak integer := 0; v_day date; v_threshold integer;
begin
  if p_state.packs_opened = 0 then
    v_out := v_out || jsonb_build_array(jsonb_build_object('key','first','label','Welcome pack — guaranteed Holo or better in the final slot'));
  end if;
  if p_state.last_daily_pack_on is distinct from v_today then
    v_out := v_out || jsonb_build_array(jsonb_build_object('key','daily:'||v_today,'label','Daily pack'));
  end if;
  select count(*) into v_scans from public.scan_sessions where user_id=p_user and identified_card_id is not null;
  foreach v_threshold in array array[10,25,50,100,250] loop
    if v_scans >= v_threshold and not exists(select 1 from public.season_zero_pack_opens where user_id=p_user and source_key='scan:'||v_threshold) then
      v_out := v_out || jsonb_build_array(jsonb_build_object('key','scan:'||v_threshold,'label',v_threshold||' verified scans milestone'));
    end if;
  end loop;
  select coalesce(sum(xp),0) into v_xp from public.progression_events where user_id=p_user and track='collector';
  foreach v_threshold in array array[500,1500,3000,5500,9000,14000] loop
    if v_xp >= v_threshold and not exists(select 1 from public.season_zero_pack_opens where user_id=p_user and source_key='xp:'||v_threshold) then
      v_out := v_out || jsonb_build_array(jsonb_build_object('key','xp:'||v_threshold,'label',v_threshold||' collector XP milestone'));
    end if;
  end loop;
  select max(day) into v_day from public.progression_days where user_id=p_user;
  if v_day is not null and v_day >= v_today - 1 then
    while exists(select 1 from public.progression_days where user_id=p_user and day=v_day) loop
      v_streak := v_streak + 1; v_day := v_day - 1;
    end loop;
  end if;
  v_threshold := (v_streak / 7) * 7;
  if v_threshold >= 7 and not exists(select 1 from public.season_zero_pack_opens where user_id=p_user and source_key='streak:'||v_threshold) then
    v_out := v_out || jsonb_build_array(jsonb_build_object('key','streak:'||v_threshold,'label',v_threshold||'-day streak milestone'));
  end if;
  if p_state.shards >= 50 then
    v_out := v_out || jsonb_build_array(jsonb_build_object('key','shards:'||p_state.packs_opened,'label','Bonus pack — spend 50 duplicate shards'));
  end if;
  return v_out;
end $$;
revoke all on function public.season_zero_eligible(uuid,public.season_zero_pack_state) from public,anon,authenticated;

create or replace function public.season_zero_pack_snapshot(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_state public.season_zero_pack_state%rowtype; v_inv jsonb;
begin
  select * into v_state from public.season_zero_pack_state where user_id=p_user;
  if not found then
    v_state.user_id := p_user; v_state.shards := 0; v_state.packs_opened := 0;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'card_code',i.card_code,'variant',i.variant,'copies',i.copies,
    'first_pulled_at',i.first_pulled_at,'last_pulled_at',i.last_pulled_at) order by c.sort,i.variant),'[]'::jsonb)
  into v_inv from public.season_zero_inventory i join public.season_zero_cards c on c.code=i.card_code where i.user_id=p_user;
  return jsonb_build_object(
    'shards',v_state.shards,'packs_opened',v_state.packs_opened,
    'first_pack_opened_at',v_state.first_pack_opened_at,'last_daily_pack_on',v_state.last_daily_pack_on,
    'inventory',v_inv,'eligible',public.season_zero_eligible(p_user,v_state));
end $$;
revoke all on function public.season_zero_pack_snapshot(uuid) from public,anon,authenticated;

create or replace function public.get_season_zero_packs()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'sign in required'; end if;
  insert into public.season_zero_pack_state(user_id) values(v_user) on conflict(user_id) do nothing;
  return public.season_zero_pack_snapshot(v_user);
end $$;

create or replace function public.open_season_zero_pack(p_source_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_user uuid := auth.uid(); v_state public.season_zero_pack_state%rowtype;
  v_eligible jsonb; v_label text; v_today date := (now() at time zone 'America/Phoenix')::date;
  v_profile public.profiles%rowtype; v_pulls jsonb := '[]'::jsonb;
  v_i integer; v_roll double precision; v_rarity text; v_card public.season_zero_cards%rowtype;
  v_variant text; v_is_new boolean; v_shards integer := 0; v_dup_shards integer; v_spent integer := 0;
begin
  if v_user is null then raise exception 'sign in required'; end if;
  insert into public.season_zero_pack_state(user_id) values(v_user) on conflict(user_id) do nothing;
  select * into v_state from public.season_zero_pack_state where user_id=v_user for update;
  v_eligible := public.season_zero_eligible(v_user,v_state);
  select x->>'label' into v_label from jsonb_array_elements(v_eligible) x where x->>'key'=p_source_key limit 1;
  if v_label is null then raise exception 'pack not earned or already opened'; end if;
  select * into v_profile from public.profiles where id=v_user;
  if p_source_key like 'shards:%' then
    if v_state.shards < 50 then raise exception 'not enough shards'; end if;
    v_spent := 50; v_state.shards := v_state.shards - 50;
  end if;

  for v_i in 1..5 loop
    v_roll := random() * 100;
    if p_source_key='first' and v_i=5 then
      v_rarity := case when v_roll < 80 then 'Holo' when v_roll < 96 then 'Ultra' else 'Mythic' end;
    else
      v_rarity := case when v_roll < 62 then 'Common' when v_roll < 86 then 'Rare'
                       when v_roll < 96 then 'Holo' when v_roll < 99 then 'Ultra' else 'Mythic' end;
    end if;
    select * into v_card from public.season_zero_cards where rarity=v_rarity order by random() limit 1;
    v_roll := random();
    v_variant := case
      when coalesce(v_profile.is_beta_tester,false) and v_roll < 0.15 then 'beta'
      when coalesce(v_profile.is_og,false) and v_roll < 0.35 then 'og'
      when coalesce(v_profile.is_beta_tester,false) and v_roll < 0.50 then 'beta'
      else 'standard' end;
    select not exists(select 1 from public.season_zero_inventory where user_id=v_user and card_code=v_card.code and variant=v_variant) into v_is_new;
    v_dup_shards := 0;
    if v_is_new then
      insert into public.season_zero_inventory(user_id,card_code,variant) values(v_user,v_card.code,v_variant);
    else
      v_dup_shards := case v_card.rarity when 'Common' then 2 when 'Rare' then 5 when 'Holo' then 12 when 'Ultra' then 30 else 75 end;
      v_shards := v_shards + v_dup_shards;
      update public.season_zero_inventory set copies=copies+1,last_pulled_at=now()
       where user_id=v_user and card_code=v_card.code and variant=v_variant;
    end if;
    v_pulls := v_pulls || jsonb_build_array(jsonb_build_object(
      'card_code',v_card.code,'name',v_card.name,'rarity',v_card.rarity,'variant',v_variant,
      'is_new',v_is_new,'shards',v_dup_shards,'slot',v_i));
  end loop;

  insert into public.season_zero_pack_opens(user_id,source_key,source_label,pulls,shards_earned,shards_spent)
  values(v_user,p_source_key,v_label,v_pulls,v_shards,v_spent);
  update public.season_zero_pack_state set
    shards=v_state.shards+v_shards, packs_opened=packs_opened+1,
    first_pack_opened_at=coalesce(first_pack_opened_at,now()),
    last_daily_pack_on=case when p_source_key like 'daily:%' then v_today else last_daily_pack_on end,
    updated_at=now() where user_id=v_user;
  return jsonb_build_object('source_key',p_source_key,'source_label',v_label,'pulls',v_pulls,
    'shards_earned',v_shards,'shards_spent',v_spent,'state',public.season_zero_pack_snapshot(v_user));
end $$;

revoke all on function public.get_season_zero_packs() from public,anon;
revoke all on function public.open_season_zero_pack(text) from public,anon;
grant execute on function public.get_season_zero_packs() to authenticated;
grant execute on function public.open_season_zero_pack(text) to authenticated;

comment on table public.season_zero_inventory is 'IridesMint Season Zero exclusive virtual creatures. No real-world value.';
