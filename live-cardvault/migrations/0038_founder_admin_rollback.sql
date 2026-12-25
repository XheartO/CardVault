-- Rollback for 0038_founder_admin.sql
-- Removes Founder-admin RPCs, entitlements, audit log, moderation and
-- featuring columns, and restores 0021/0026/0028 function definitions.
-- WARNING: dropping premium_entitlements/admin_audit_log destroys comp
-- grants and audit history. Export them first if they must be kept.

drop function if exists public.get_my_entitlement();
drop function if exists public.founder_admin_overview();
drop function if exists public.founder_admin_search_users(text);
drop function if exists public.founder_admin_set_badge(text, text, boolean, text);
drop function if exists public.founder_admin_set_beta_admission(text, boolean, text);
drop function if exists public.founder_admin_set_premium(text, text, text);
drop function if exists public.founder_admin_set_moderation(text, text, text);
drop function if exists public.founder_admin_set_limits(integer, boolean, text);
drop function if exists public.founder_admin_moderate_listing(uuid, text, text);
drop function if exists public.founder_admin_resolve_report(uuid, text, boolean, text);
drop function if exists public.founder_admin_actor();
drop function if exists public.founder_admin_reason(text);
drop function if exists public.founder_admin_audit(public.profiles, text, text, text, text, jsonb, jsonb, text);
drop function if exists public.effective_premium_entitlement(uuid);
drop function if exists public.founder_admin_user_json(public.profiles);
drop function if exists public.founder_admin_target(text);

-- Restore profile guards from 0021 + 0026.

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



-- Restore marketplace functions from 0028.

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
           case when p_sort = 'price_low' then l.price end as ord_price,
           row_number() over (
             order by case when p_sort = 'price_low' then l.price end asc nulls last,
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



revoke all on function public.marketplace_require_member() from public, anon, authenticated;
revoke all on function public.marketplace_listing_json(uuid) from public, anon, authenticated;
revoke all on function public.get_marketplace_listings(text, text, uuid, uuid, text, integer, integer) from public, anon;
grant execute on function public.get_marketplace_listings(text, text, uuid, uuid, text, integer, integer) to authenticated;

drop table if exists public.admin_audit_log;
drop table if exists public.premium_entitlements;
drop index if exists public.listings_featured_idx;
alter table public.listings
  drop column if exists featured_by,
  drop column if exists featured_at;
alter table public.profiles
  drop constraint if exists profiles_moderation_status_check,
  drop column if exists moderated_by,
  drop column if exists moderated_at,
  drop column if exists moderation_reason,
  drop column if exists moderation_status;
