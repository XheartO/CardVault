-- 0046_rights_tiers.sql — Image rights tiers T0-T4 + display gating
-- (Dec 29, 2026; spec: RIGHTS-PROGRAM-dec29.md §2)
--
-- Travis monetization rule (approved Dec 29, 2026): identification,
-- catalog images, and prices are FREE FOREVER. Paid plans charge only
-- for services around cards (seller tools, alerts, marketplace
-- services, analytics). No paywall may gate identification/images/
-- prices; paid surfaces additionally auto-exclude Magic / Lorcana /
-- Flesh and Blood / Pokemon / Star Wars Unlimited catalog images
-- (T1 published-permission conditions + weakest-rights categories).
--
-- Tiers: T0 owned/user-uploaded · T1 licensed/published permission
-- (condition-tagged: Magic WotC Fan Content, Lorcana Ravensburger
-- Community Code, FaB LSS terms — free access only) · T2
-- identification thumbnail (none assigned until counsel blesses
-- size/context) · T3 unknown/unverified (beta/internal only) ·
-- T4 quarantine (SAMPLE-watermarked, listing-derived, complaints;
-- hidden everywhere except internal QA).
--
-- Additive only. Applied Dec 29 in batches (DDL/functions first,
-- then the two backfill updates per category/side) because a single
-- 264,995-row update exceeds the MCP request timeout; statements are
-- identical apart from the batch predicate. Dry-run in a rolled-back
-- transaction verified clean reversal before applying.
-- Production client does not read the new columns, so
-- applying this does not change production rendering; Preview client
-- enforces gating. No worker RPC grants are touched. Rollback beside
-- this file: 0046_rights_tiers_rollback.sql.

-- ---------- provenance columns on card_images ----------
alter table public.card_images
  add column if not exists rights_tier text not null default 'T3',
  add column if not exists rights_basis text,
  add column if not exists source_name text,
  add column if not exists source_url text,
  add column if not exists attribution_text text,
  add column if not exists display_scope text not null default 'beta',
  add column if not exists max_display_px integer,
  add column if not exists takedown_status text not null default 'none',
  add column if not exists rights_reviewed_at timestamptz,
  add column if not exists rights_reviewed_by text,
  add column if not exists checksum text;

alter table public.card_images
  drop constraint if exists card_images_rights_tier_check;
alter table public.card_images
  add constraint card_images_rights_tier_check
  check (rights_tier in ('T0','T1','T2','T3','T4'));
alter table public.card_images
  drop constraint if exists card_images_display_scope_check;
alter table public.card_images
  add constraint card_images_display_scope_check
  check (display_scope in ('public','beta','internal','hidden'));
alter table public.card_images
  drop constraint if exists card_images_takedown_status_check;
alter table public.card_images
  add constraint card_images_takedown_status_check
  check (takedown_status in ('none','reported','hidden','removed','cleared'));
alter table public.card_images
  drop constraint if exists card_images_max_display_px_check;
alter table public.card_images
  add constraint card_images_max_display_px_check
  check (max_display_px is null or max_display_px >= 0);

create index if not exists card_images_rights_tier_idx
  on public.card_images (rights_tier, display_scope);
create index if not exists card_images_source_name_idx
  on public.card_images (source_name);

comment on column public.card_images.rights_tier is
  '0046: T0 owned/user, T1 licensed/published-permission (conditional), T2 ID thumbnail (counsel-gated), T3 unverified beta/internal, T4 quarantine hidden.';
comment on column public.card_images.display_scope is
  '0046: public|beta|internal|hidden. Public surfaces render T0/T1 only; beta T0-T3; T4 internal QA only.';

-- ---------- monetization policy (single row, public read) ----------
create table if not exists public.rights_monetization_policy (
  id integer primary key check (id = 1),
  free_forever text[] not null,
  paid_services_only text[] not null,
  paywall_excluded_categories text[] not null,
  rule_text text not null,
  approved_by text not null,
  approved_at timestamptz not null,
  updated_at timestamptz not null default now()
);
insert into public.rights_monetization_policy
  (id, free_forever, paid_services_only, paywall_excluded_categories,
   rule_text, approved_by, approved_at)
values (1,
  array['identification','catalog_images','prices'],
  array['seller_tools','alerts','marketplace_services','analytics','exports','support'],
  array['magic','lorcana','flesh-and-blood','pokemon','star-wars'],
  'Identification, catalog images, and prices are free forever. Paid plans charge only for services around cards (seller tools, alerts, marketplace services). Paid surfaces auto-exclude Magic, Lorcana, Flesh and Blood, Pokemon, and Star Wars Unlimited catalog images.',
  'Travis Lee White', '2026-12-29T13:14:00Z')
on conflict (id) do update set
  free_forever = excluded.free_forever,
  paid_services_only = excluded.paid_services_only,
  paywall_excluded_categories = excluded.paywall_excluded_categories,
  rule_text = excluded.rule_text,
  approved_by = excluded.approved_by,
  approved_at = excluded.approved_at,
  updated_at = now();

alter table public.rights_monetization_policy enable row level security;
revoke all on table public.rights_monetization_policy from public, anon, authenticated;
grant select on table public.rights_monetization_policy to anon, authenticated;
drop policy if exists rights_policy_public_read on public.rights_monetization_policy;
create policy rights_policy_public_read
  on public.rights_monetization_policy for select
  to anon, authenticated using (true);

-- ---------- kill switches (Founder Admin, one action per slice) ----------
create table if not exists public.rights_kill_switches (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in ('category','source_name','tier')),
  scope_value text not null,
  hidden boolean not null default true,
  reason text,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scope_type, scope_value)
);
alter table public.rights_kill_switches enable row level security;
revoke all on table public.rights_kill_switches from public, anon, authenticated;
grant select on table public.rights_kill_switches to anon, authenticated;
drop policy if exists rights_kill_switches_read on public.rights_kill_switches;
create policy rights_kill_switches_read
  on public.rights_kill_switches for select
  to anon, authenticated using (true);
comment on table public.rights_kill_switches is
  '0046: Founder kill-switch per category/source_name/tier. hidden=true removes the slice from every non-internal surface. Writes via founder RPC only.';

-- ---------- server-side display decision ----------
create or replace function public.rights_display_allowed(
  p_rights_tier text,
  p_display_scope text,
  p_category text,
  p_source_name text,
  p_surface text
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when p_surface = 'internal' then true
    when exists (
      select 1 from public.rights_kill_switches k
       where k.hidden
         and ((k.scope_type = 'category' and k.scope_value = p_category)
           or (k.scope_type = 'source_name' and k.scope_value = p_source_name)
           or (k.scope_type = 'tier' and k.scope_value = p_rights_tier))
    ) then false
    when p_surface in ('public','share','marketing') then
      p_rights_tier in ('T0','T1') and p_display_scope = 'public'
    when p_surface = 'beta' then
      p_rights_tier in ('T0','T1','T2','T3')
      and p_display_scope in ('public','beta')
    when p_surface = 'paid' then
      -- Monetization rule: identification/images/prices are free
      -- forever, so no catalog image is paywall-exclusive. A paid
      -- surface may only reuse T0/T1 art outside the excluded
      -- categories; Magic/Lorcana/FaB T1 conditions forbid charging
      -- for access, Pokemon/SWU stay out until holder permission.
      p_rights_tier in ('T0','T1') and p_display_scope = 'public'
      and coalesce(p_category,'') not in
        (select unnest(paywall_excluded_categories)
           from public.rights_monetization_policy where id = 1)
    else false
  end
$$;
revoke all on function public.rights_display_allowed(text,text,text,text,text)
  from public;
grant execute on function public.rights_display_allowed(text,text,text,text,text)
  to anon, authenticated;

-- ---------- Founder Admin rights RPCs ----------
create or replace function public.founder_rights_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_result jsonb;
begin
  select jsonb_build_object(
    'tiers', coalesce((select jsonb_object_agg(tier, n) from (
      select coalesce(case when ci.rights_reviewed_at is not null
                           then ci.rights_tier end, rc.rights_tier) tier,
             count(*) n
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
       group by 1) t), '{}'::jsonb),
    'scopes', coalesce((select jsonb_object_agg(scope, n) from (
      select coalesce(case when ci.rights_reviewed_at is not null
                           then ci.display_scope end, rc.display_scope) scope,
             count(*) n
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
       group by 1) s), '{}'::jsonb),
    'backfill_reviewed', (select count(*) from public.card_images
       where rights_reviewed_at is not null),
    'backfill_total', (select count(*) from public.card_images),
    'by_category', coalesce((select jsonb_agg(row_to_json(x) order by x.category) from (
      select c.category,
             count(*) total,
             count(*) filter (where eff.tier = 'T1') t1,
             count(*) filter (where eff.tier = 'T3') t3,
             count(*) filter (where eff.tier = 'T4') t4
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral (select coalesce(
          case when ci.rights_reviewed_at is not null then ci.rights_tier end,
          (public.rights_classify(c.category, ci.side, ci.source,
             ci.storage_path)).rights_tier) tier) eff
       group by c.category) x), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(row_to_json(y) order by y.n desc) from (
      select coalesce(case when ci.rights_reviewed_at is not null
                           then ci.source_name end, rc.source_name,
                      'unknown') source_name, count(*) n
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path) rc
       group by 1) y), '[]'::jsonb),
    'kill_switches', coalesce((select jsonb_agg(row_to_json(k) order by k.scope_type, k.scope_value)
      from public.rights_kill_switches k), '[]'::jsonb),
    'policy', (select row_to_json(p) from public.rights_monetization_policy p where p.id = 1)
  ) into v_result;
  return v_result;
end $$;
revoke all on function public.founder_rights_overview() from public, anon;
grant execute on function public.founder_rights_overview() to authenticated;

create or replace function public.founder_rights_set_kill_switch(
  p_scope_type text,
  p_scope_value text,
  p_hidden boolean,
  p_reason text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_before jsonb;
  v_row public.rights_kill_switches%rowtype;
begin
  if p_scope_type not in ('category','source_name','tier')
     or coalesce(btrim(p_scope_value),'') = '' then
    raise exception 'invalid kill-switch scope' using errcode = '22023';
  end if;
  select row_to_json(k) into v_before from public.rights_kill_switches k
   where k.scope_type = p_scope_type and k.scope_value = p_scope_value;
  insert into public.rights_kill_switches
    (scope_type, scope_value, hidden, reason, updated_by)
  values (p_scope_type, p_scope_value, coalesce(p_hidden, true), v_reason, v_actor.username)
  on conflict (scope_type, scope_value) do update set
    hidden = excluded.hidden,
    reason = excluded.reason,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning * into v_row;
  perform public.founder_admin_audit(
    v_actor, 'rights_kill_switch', 'rights_kill_switch',
    p_scope_type || ':' || p_scope_value, null,
    v_before, row_to_json(v_row), v_reason);
  return row_to_json(v_row);
end $$;
revoke all on function public.founder_rights_set_kill_switch(text,text,boolean,text)
  from public, anon;
grant execute on function public.founder_rights_set_kill_switch(text,text,boolean,text)
  to authenticated;


-- Classification mirror of the backfill below, so counts/gating are
-- exact for rows whose physical backfill batch has not run yet
-- (row updates on card_images maintain the 756MB HNSW index, so the
-- physical backfill is batched; see header note).
create or replace function public.rights_classify(
  p_category text, p_side text, p_source text, p_storage_path text
) returns table (rights_tier text, display_scope text, source_name text)
language sql immutable
as $$
  select t.tier,
         case t.tier when 'T1' then 'public' when 'T4' then 'hidden' else 'beta' end,
         t.src
  from (select
    case
      when p_source ilike '%listing%' or p_source ilike '%ebay%'
        or p_source ilike '%comc%' or p_source ilike '%mercari%'
        or p_source ilike '%pwcc%' or p_source ilike '%picclick%'
        or p_source ilike '%auction%' or p_source ilike '%whatnot%'
        or p_source ilike '%goldin%' or p_source ilike '%fanaticscollect%'
        or p_source ilike '%pristineauction%' or p_source ilike '%invaluable%'
        or p_source ilike '%collectors.com%' or p_source ilike '%psa%'
        or p_source ilike '%ricardostatic%' or p_source ilike '%sample%'
        or p_storage_path ilike '%sample%'
        or (p_category = 'onepiece' and p_side = 'front')
        then 'T4'
      when p_category in ('magic','lorcana','flesh-and-blood') then 'T1'
      else 'T3'
    end as tier,
    case
      when p_source ilike '%shared%back%' or p_source ilike '%canonical%back%'
        or p_source ilike '%card-back%' or p_source ilike '%card back%'
        then 'shared-back'
      when p_source ilike '%comc%' then 'comc'
      when p_source ilike '%pwcc%' then 'pwcc'
      when p_source ilike '%ebay%' or p_source ilike '%picclick%' then 'ebay-listing'
      when p_source ilike '%mercari%' then 'mercari-listing'
      when p_source ilike '%psa%' or p_source ilike '%collectors.com%' then 'psa-cert'
      when p_source ilike '%scryfall%' then 'scryfall'
      when p_source ilike '%tcgdex%' then 'tcgdex'
      when p_source ilike '%ygoprodeck%' then 'ygoprodeck'
      when p_source ilike '%lorcast%' then 'lorcast'
      when p_source ilike '%optcg%' then 'optcgapi'
      when p_source ilike '%digimoncard%' then 'digimoncard-io'
      when p_source ilike '%swu-db%' or p_source ilike '%swudb%' then 'swu-db'
      when p_source ilike '%listing%' or p_source ilike '%auction%'
        or p_source ilike '%whatnot%' or p_source ilike '%goldin%'
        or p_source ilike '%ricardostatic%' then 'listing-other'
      else case p_category
        when 'magic' then 'scryfall'
        when 'pokemon' then 'tcgdex'
        when 'yugioh' then 'ygoprodeck'
        when 'lorcana' then 'lorcast'
        when 'onepiece' then 'optcgapi'
        when 'digimon' then 'digimoncard-io'
        when 'flesh-and-blood' then 'lss-official'
        when 'star-wars' then 'swu-db'
        when 'dragon-ball-masters' then 'bandai-official'
        when 'dragon-ball-fusion-world' then 'bandai-official'
        when 'dragon-ball-historical-ccg' then 'bandai-official'
        else 'unknown'
      end
    end as src
  ) t
$$;
revoke all on function public.rights_classify(text,text,text,text) from public;
grant execute on function public.rights_classify(text,text,text,text)
  to anon, authenticated;

-- ---------- backfill: source normalization + tiering ----------
-- Precedence: T4 quarantine (listing-derived / PSA-cert / SAMPLE /
-- One Piece SAMPLE fronts) > T1 published permission (Magic,
-- Lorcana, FaB) > T3 unverified. T0/T2: none assigned in catalog.
update public.card_images ci set
  source_name = case
    when ci.source ilike '%shared%back%' or ci.source ilike '%canonical%back%'
      or ci.source ilike '%card-back%' or ci.source ilike '%card back%'
      then 'shared-back'
    when ci.source ilike '%comc%' then 'comc'
    when ci.source ilike '%pwcc%' then 'pwcc'
    when ci.source ilike '%ebay%' or ci.source ilike '%picclick%' then 'ebay-listing'
    when ci.source ilike '%mercari%' then 'mercari-listing'
    when ci.source ilike '%psa%' or ci.source ilike '%collectors.com%' then 'psa-cert'
    when ci.source ilike '%scryfall%' then 'scryfall'
    when ci.source ilike '%tcgdex%' then 'tcgdex'
    when ci.source ilike '%ygoprodeck%' then 'ygoprodeck'
    when ci.source ilike '%lorcast%' then 'lorcast'
    when ci.source ilike '%optcg%' then 'optcgapi'
    when ci.source ilike '%digimoncard%' then 'digimoncard-io'
    when ci.source ilike '%swu-db%' or ci.source ilike '%swudb%' then 'swu-db'
    when ci.source ilike '%listing%' or ci.source ilike '%auction%'
      or ci.source ilike '%whatnot%' or ci.source ilike '%goldin%'
      or ci.source ilike '%ricardostatic%' then 'listing-other'
    else case c.category
      when 'magic' then 'scryfall'
      when 'pokemon' then 'tcgdex'
      when 'yugioh' then 'ygoprodeck'
      when 'lorcana' then 'lorcast'
      when 'onepiece' then 'optcgapi'
      when 'digimon' then 'digimoncard-io'
      when 'flesh-and-blood' then 'lss-official'
      when 'star-wars' then 'swu-db'
      when 'dragon-ball-masters' then 'bandai-official'
      when 'dragon-ball-fusion-world' then 'bandai-official'
      when 'dragon-ball-historical-ccg' then 'bandai-official'
      else 'unknown'
    end
  end,
  source_url = ci.attribution_url,
  rights_tier = case
    when ci.source ilike '%listing%' or ci.source ilike '%ebay%'
      or ci.source ilike '%comc%' or ci.source ilike '%mercari%'
      or ci.source ilike '%pwcc%' or ci.source ilike '%picclick%'
      or ci.source ilike '%auction%' or ci.source ilike '%whatnot%'
      or ci.source ilike '%goldin%' or ci.source ilike '%fanaticscollect%'
      or ci.source ilike '%pristineauction%' or ci.source ilike '%invaluable%'
      or ci.source ilike '%collectors.com%' or ci.source ilike '%psa%'
      or ci.source ilike '%ricardostatic%' or ci.source ilike '%sample%'
      or ci.storage_path ilike '%sample%'
      or (c.category = 'onepiece' and ci.side = 'front')
      then 'T4'
    when c.category in ('magic','lorcana','flesh-and-blood') then 'T1'
    else 'T3'
  end,
  rights_reviewed_at = now(),
  rights_reviewed_by = '0046-backfill-dec29'
from public.cards c
where c.id = ci.card_id;

update public.card_images ci set
  display_scope = case ci.rights_tier
    when 'T1' then 'public'
    when 'T4' then 'hidden'
    else 'beta'
  end,
  max_display_px = case when ci.rights_tier = 'T2' then 300 else null end,
  rights_basis = case
    when ci.rights_tier = 'T4' and c.category = 'onepiece' and ci.side = 'front'
      then 'SAMPLE-watermarked front (Dec 25/29 audits); replacement queue Q1'
    when ci.rights_tier = 'T4'
      then 'Listing-derived / slab-label source; quarantine queue Q2'
    when ci.rights_tier = 'T1' and c.category = 'magic'
      then 'WotC Fan Content Policy via Scryfall; free access only, unofficial notice required'
    when ci.rights_tier = 'T1' and c.category = 'lorcana'
      then 'Ravensburger Community Code via Lorcast; free access only, exact notice required'
    when ci.rights_tier = 'T1' and c.category = 'flesh-and-blood'
      then 'Legend Story Studios published permission; © line + disclaimer required'
    else null
  end,
  attribution_text = case
    when c.category = 'magic'
      then 'Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.'
    when c.category = 'lorcana'
      then 'Disney Lorcana: this content uses trademarks and/or copyrights associated with Disney Lorcana TCG, used under Ravensburger''s Community Code. IridesMint is expressly prohibited from charging you to use or access this content. Not published or endorsed by Disney or Ravensburger.'
    when c.category = 'flesh-and-blood'
      then '© Legend Story Studios. Flesh and Blood™ is a trademark of Legend Story Studios. IridesMint is not affiliated with or endorsed by Legend Story Studios.'
    else null
  end
from public.cards c
where c.id = ci.card_id;

-- ---------- physical backfill finisher (pg_cron) ----------
-- Row updates maintain the 756MB HNSW index and a full-catalog
-- update exceeds request timeouts, so remaining rows are backfilled
-- in server-side batches. Gating/counts are already exact via
-- rights_classify for unreviewed rows. The job unschedules itself
-- and builds the rights indexes when no unreviewed rows remain.
create or replace function public.rights_backfill_batch(p_limit integer default 1000)
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_done integer;
  v_left integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('rights_backfill_0046')) then
    return -1;
  end if;
  perform set_config('statement_timeout', '10min', true);
  update public.card_images ci set
    rights_tier = s.rights_tier,
    display_scope = s.display_scope,
    source_name = s.source_name,
    source_url = ci.attribution_url,
    rights_basis = case
      when s.rights_tier = 'T4' and s.category = 'onepiece' and ci.side = 'front'
        then 'SAMPLE-watermarked front (Dec 25/29 audits); replacement queue Q1'
      when s.rights_tier = 'T4'
        then 'Listing-derived / slab-label source; quarantine queue Q2'
      when s.rights_tier = 'T1' and s.category = 'magic'
        then 'WotC Fan Content Policy via Scryfall; free access only, unofficial notice required'
      when s.rights_tier = 'T1' and s.category = 'lorcana'
        then 'Ravensburger Community Code via Lorcast; free access only, exact notice required'
      when s.rights_tier = 'T1' and s.category = 'flesh-and-blood'
        then 'Legend Story Studios published permission; © line + disclaimer required'
      else null end,
    attribution_text = case
      when s.category = 'magic'
        then 'Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.'
      when s.category = 'lorcana'
        then 'Disney Lorcana: this content uses trademarks and/or copyrights associated with Disney Lorcana TCG, used under Ravensburger''s Community Code. IridesMint is expressly prohibited from charging you to use or access this content. Not published or endorsed by Disney or Ravensburger.'
      when s.category = 'flesh-and-blood'
        then '© Legend Story Studios. Flesh and Blood™ is a trademark of Legend Story Studios. IridesMint is not affiliated with or endorsed by Legend Story Studios.'
      else null end,
    rights_reviewed_at = now(),
    rights_reviewed_by = '0046-backfill-dec29'
  from (
    select ci2.id, c.category, rc.rights_tier, rc.display_scope, rc.source_name
      from public.card_images ci2
      join public.cards c on c.id = ci2.card_id
      cross join lateral public.rights_classify(
        c.category, ci2.side, ci2.source, ci2.storage_path) rc
     where ci2.rights_reviewed_at is null
     order by ci2.id limit p_limit
  ) s
  where ci.id = s.id;
  get diagnostics v_done = row_count;
  select count(*) into v_left from public.card_images
   where rights_reviewed_at is null;
  if v_left = 0 then
    create index if not exists card_images_rights_tier_idx
      on public.card_images (rights_tier, display_scope);
    create index if not exists card_images_source_name_idx
      on public.card_images (source_name);
    perform cron.unschedule('rights-backfill-0046');
  end if;
  return v_done;
end $$;
revoke all on function public.rights_backfill_batch(integer)
  from public, anon, authenticated;

select cron.schedule('rights-backfill-0046', '* * * * *',
  'select public.rights_backfill_batch(1000)')
where not exists (select 1 from cron.job where jobname = 'rights-backfill-0046');
