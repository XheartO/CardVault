-- 0028_marketplace.sql — IridesMint marketplace beta (Dec 22, 2026)
-- Listings/offers/deals for admitted invite-beta members only.
-- HONEST BETA: IridesMint does NOT process payments and charges NO fees
-- yet (image-licensing counsel gate). A deal reserves the card; buyer
-- and seller arrange payment between themselves, seller confirms
-- receipt, ships with tracking, buyer confirms delivery, then both can
-- rate. No fake listings/sales are seeded.
-- All writes go through SECURITY DEFINER RPCs below; direct table
-- writes are revoked. Reads are RLS-scoped to members/participants.

-- ---------- listings: extend the pre-existing table ----------
alter table public.listings
  add column if not exists grade_company text,
  add column if not exists grade text,
  add column if not exists certification_number text,
  add column if not exists condition text,
  add column if not exists shipping_price numeric not null default 0,
  add column if not exists shipping_method text not null default 'Tracked shipping',
  add column if not exists accepts_offers boolean not null default true,
  add column if not exists source text not null default 'manual',
  add column if not exists scan_session_id uuid references public.scan_sessions(id) on delete set null,
  add column if not exists quantity integer not null default 1,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists ended_at timestamptz,
  add column if not exists sold_at timestamptz;

alter table public.listings drop constraint if exists listings_condition_check;
alter table public.listings add constraint listings_condition_check
  check (condition is null or condition in
    ('mint','near_mint','excellent','very_good','good','fair','poor','damaged'));
alter table public.listings drop constraint if exists listings_grade_pair_check;
alter table public.listings add constraint listings_grade_pair_check
  check ((grade_company is null) = (grade is null));
alter table public.listings drop constraint if exists listings_shipping_check;
alter table public.listings add constraint listings_shipping_check
  check (shipping_price >= 0 and shipping_price <= 500);
alter table public.listings drop constraint if exists listings_source_check;
alter table public.listings add constraint listings_source_check
  check (source in ('collection','scan','manual'));
alter table public.listings drop constraint if exists listings_quantity_check;
alter table public.listings add constraint listings_quantity_check
  check (quantity = 1);

-- One live listing per collection item (duplicate-listing prevention).
create unique index if not exists listings_one_live_per_item
  on public.listings (collection_item_id)
  where collection_item_id is not null and status in ('active','reserved');
-- The same slab cert cannot be live-listed twice (anti-fraud).
create unique index if not exists listings_one_live_per_cert
  on public.listings (lower(certification_number))
  where certification_number is not null and status in ('active','reserved');
create index if not exists listings_browse_idx
  on public.listings (status, created_at desc);
create index if not exists listings_seller_idx
  on public.listings (seller_id, status, created_at desc);
create index if not exists listings_card_idx
  on public.listings (card_id, status);

-- ---------- listing photos (seller's own photos, required) ----------
create table if not exists public.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  storage_path text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (listing_id, storage_path)
);
create index if not exists listing_photos_listing_idx
  on public.listing_photos (listing_id, sort_order);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 10485760,
        array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;

-- Sellers upload only into their own folder; photos are public reads
-- (they are listing photos, meant to be seen by buyers).
drop policy if exists listing_photos_storage_insert on storage.objects;
create policy listing_photos_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'listing-photos'
              and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists listing_photos_storage_update on storage.objects;
create policy listing_photos_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'listing-photos'
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'listing-photos'
              and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists listing_photos_storage_delete on storage.objects;
create policy listing_photos_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'listing-photos'
         and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists listing_photos_storage_select on storage.objects;
create policy listing_photos_storage_select on storage.objects
  for select to public
  using (bucket_id = 'listing-photos');

-- ---------- offers ----------
create table if not exists public.marketplace_offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric not null check (amount > 0 and amount <= 1000000),
  counter_amount numeric check (counter_amount is null or (counter_amount > 0 and counter_amount <= 1000000)),
  message text check (message is null or char_length(message) <= 500),
  status text not null default 'pending'
    check (status in ('pending','countered','accepted','declined','withdrawn','expired')),
  expires_at timestamptz not null default (now() + interval '72 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyer_id <> seller_id)
);
create unique index if not exists offers_one_open_per_buyer
  on public.marketplace_offers (listing_id, buyer_id)
  where status in ('pending','countered');
create index if not exists offers_seller_idx
  on public.marketplace_offers (seller_id, status, created_at desc);
create index if not exists offers_buyer_idx
  on public.marketplace_offers (buyer_id, status, created_at desc);

-- ---------- transactions: extend lifecycle ----------
alter table public.marketplace_transactions
  add column if not exists offer_id uuid references public.marketplace_offers(id) on delete set null,
  add column if not exists shipping_amount numeric not null default 0,
  add column if not exists total_amount numeric,
  add column if not exists payment_status text not null default 'not_processed_by_iridesmint',
  add column if not exists carrier text,
  add column if not exists tracking_number text,
  add column if not exists paid_at timestamptz,
  add column if not exists shipped_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists dispute_reason text,
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists marketplace_tx_one_per_offer
  on public.marketplace_transactions (offer_id) where offer_id is not null;
create unique index if not exists marketplace_tx_one_live_per_listing
  on public.marketplace_transactions (listing_id)
  where listing_id is not null and status in ('pending','paid','shipped','disputed');

-- ---------- notifications + reports ----------
create table if not exists public.marketplace_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  listing_id uuid references public.listings(id) on delete set null,
  offer_id uuid references public.marketplace_offers(id) on delete set null,
  transaction_id uuid references public.marketplace_transactions(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists marketplace_notifications_user_idx
  on public.marketplace_notifications (user_id, read_at, created_at desc);

create table if not exists public.marketplace_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open','reviewed','closed')),
  created_at timestamptz not null default now()
);
create unique index if not exists marketplace_reports_one_open
  on public.marketplace_reports (reporter_id, listing_id) where status = 'open';

-- ---------- RLS: reads scoped, writes RPC-only ----------
alter table public.listings enable row level security;
alter table public.listing_photos enable row level security;
alter table public.marketplace_offers enable row level security;
alter table public.marketplace_notifications enable row level security;
alter table public.marketplace_reports enable row level security;

drop policy if exists listings_insert_own_draft on public.listings;
drop policy if exists listings_update_own on public.listings;
drop policy if exists listings_delete_own on public.listings;
drop policy if exists listings_select on public.listings;
create policy listings_select on public.listings
  for select to authenticated
  using (status in ('active','reserved','sold') or seller_id = auth.uid());

drop policy if exists listing_photos_select on public.listing_photos;
create policy listing_photos_select on public.listing_photos
  for select to authenticated
  using (exists (select 1 from public.listings l
                  where l.id = listing_id
                    and (l.status in ('active','reserved','sold')
                         or l.seller_id = auth.uid())));

drop policy if exists offers_select_participant on public.marketplace_offers;
create policy offers_select_participant on public.marketplace_offers
  for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid());

drop policy if exists marketplace_notifications_select_own on public.marketplace_notifications;
create policy marketplace_notifications_select_own on public.marketplace_notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists marketplace_reports_select_own on public.marketplace_reports;
create policy marketplace_reports_select_own on public.marketplace_reports
  for select to authenticated using (reporter_id = auth.uid());

revoke all on public.listings, public.listing_photos, public.marketplace_offers,
  public.marketplace_notifications, public.marketplace_reports,
  public.marketplace_transactions from public, anon;
revoke insert, update, delete on public.listings, public.listing_photos,
  public.marketplace_offers, public.marketplace_notifications,
  public.marketplace_reports, public.marketplace_transactions from authenticated;
grant select on public.listings, public.listing_photos, public.marketplace_offers,
  public.marketplace_notifications, public.marketplace_reports,
  public.marketplace_transactions to authenticated;

-- ---------- helpers ----------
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

create or replace function public.marketplace_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.user_blocks
                  where (blocker_id = p_a and blocked_id = p_b)
                     or (blocker_id = p_b and blocked_id = p_a))
$$;

create or replace function public.marketplace_notify(
  p_user uuid, p_kind text, p_title text, p_body text,
  p_listing uuid default null, p_offer uuid default null, p_tx uuid default null)
returns void language sql volatile security definer set search_path = public, pg_temp
as $$
  insert into public.marketplace_notifications
    (user_id, kind, title, body, listing_id, offer_id, transaction_id)
  values (p_user, p_kind, p_title, p_body, p_listing, p_offer, p_tx)
$$;

create or replace function public.marketplace_expire_offers()
returns void language sql volatile security definer set search_path = public, pg_temp
as $$
  update public.marketplace_offers set status = 'expired', updated_at = now()
   where status in ('pending','countered') and expires_at <= now()
$$;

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

-- ---------- create / update / end listing ----------
create or replace function public.create_marketplace_listing(
  p_card_id uuid,
  p_variant_id uuid default null,
  p_collection_item_id uuid default null,
  p_scan_session_id uuid default null,
  p_price numeric default null,
  p_shipping_price numeric default 0,
  p_shipping_method text default 'Tracked shipping',
  p_accepts_offers boolean default true,
  p_description text default null,
  p_grade_company text default null,
  p_grade text default null,
  p_certification_number text default null,
  p_condition text default null,
  p_photo_paths text[] default '{}'
) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.marketplace_require_member();
  v_card public.cards%rowtype;
  v_item public.collection_items%rowtype;
  v_variant public.card_variants%rowtype;
  v_source text := 'manual';
  v_title text; v_id uuid; v_path text; v_i integer := 0;
  v_grade_company text := nullif(btrim(coalesce(p_grade_company, '')), '');
  v_grade text := nullif(btrim(coalesce(p_grade, '')), '');
  v_cert text := nullif(btrim(coalesce(p_certification_number, '')), '');
  v_condition text := nullif(lower(btrim(coalesce(p_condition, ''))), '');
begin
  perform public.marketplace_expire_offers();
  select * into v_card from public.cards where id = p_card_id;
  if not found then raise exception 'card not found' using errcode = 'P0002'; end if;
  if p_variant_id is not null then
    select * into v_variant from public.card_variants
     where id = p_variant_id and card_id = p_card_id;
    if not found then raise exception 'that variant does not belong to this card'; end if;
  end if;
  if p_price is null or p_price <= 0 or p_price > 1000000 then
    raise exception 'price must be between $0.01 and $1,000,000';
  end if;
  if coalesce(p_shipping_price, 0) < 0 or coalesce(p_shipping_price, 0) > 500 then
    raise exception 'shipping must be between $0 and $500';
  end if;
  if char_length(coalesce(p_description, '')) > 2000 then
    raise exception 'description is too long (2000 characters max)';
  end if;
  if coalesce(array_length(p_photo_paths, 1), 0) < 1
     or coalesce(array_length(p_photo_paths, 1), 0) > 8 then
    raise exception 'add 1 to 8 of your own photos of the exact card';
  end if;
  foreach v_path in array p_photo_paths loop
    if v_path not like v_uid::text || '/%' or v_path like '%..%' then
      raise exception 'listing photos must be uploaded to your own folder';
    end if;
  end loop;
  if (select count(*) from public.listings
       where seller_id = v_uid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'listing limit reached for today (20) — try again tomorrow';
  end if;

  if p_collection_item_id is not null then
    select * into v_item from public.collection_items
     where id = p_collection_item_id and user_id = v_uid for update;
    if not found then raise exception 'that collection item is not yours' using errcode = '42501'; end if;
    if v_item.card_id <> p_card_id
       or (p_variant_id is not null and v_item.variant_id is distinct from p_variant_id) then
      raise exception 'listing must match the exact collection item card and variant';
    end if;
    p_variant_id := coalesce(p_variant_id, v_item.variant_id);
    v_grade_company := v_item.grade_company;
    v_grade := v_item.grade;
    v_cert := coalesce(v_cert, v_item.certification_number);
    v_condition := coalesce(v_condition, v_item.condition);
    v_source := 'collection';
    if exists (select 1 from public.listings
                where collection_item_id = p_collection_item_id
                  and status in ('active','reserved')) then
      raise exception 'that collection item already has a live listing';
    end if;
  elsif p_scan_session_id is not null then
    if not exists (select 1 from public.scan_sessions
                    where id = p_scan_session_id and user_id = v_uid
                      and identified_card_id = p_card_id and status = 'done') then
      raise exception 'that scan does not identify this card' using errcode = '42501';
    end if;
    v_source := 'scan';
  end if;

  if (v_grade_company is null) <> (v_grade is null) then
    raise exception 'grade company and grade must be given together, or both empty for raw';
  end if;
  if v_grade_company is null and v_condition is null then
    raise exception 'choose a condition for a raw card';
  end if;
  if v_condition is not null and v_condition not in
     ('mint','near_mint','excellent','very_good','good','fair','poor','damaged') then
    raise exception 'unknown condition';
  end if;
  if v_cert is not null and exists (
       select 1 from public.listings
        where lower(certification_number) = lower(v_cert)
          and status in ('active','reserved')) then
    raise exception 'a live listing already uses that certification number';
  end if;

  v_title := trim(concat_ws(' ',
    case when v_card.card_number is not null then '#' || v_card.card_number end,
    coalesce(v_card.subject_name, v_card.name),
    case when v_variant.variant_name is not null then '· ' || v_variant.variant_name end,
    case when v_grade_company is not null then '· ' || v_grade_company || ' ' || v_grade else '· Raw' end));

  insert into public.listings
    (seller_id, collection_item_id, card_id, variant_id, title, description,
     price, currency, listing_type, status, grade_company, grade,
     certification_number, condition, shipping_price, shipping_method,
     accepts_offers, source, scan_session_id, quantity)
  values
    (v_uid, p_collection_item_id, p_card_id, p_variant_id, v_title,
     nullif(btrim(coalesce(p_description, '')), ''), p_price, 'USD',
     'fixed_price', 'active', v_grade_company, v_grade, v_cert, v_condition,
     coalesce(p_shipping_price, 0),
     coalesce(nullif(btrim(coalesce(p_shipping_method, '')), ''), 'Tracked shipping'),
     coalesce(p_accepts_offers, true), v_source, p_scan_session_id, 1)
  returning id into v_id;

  foreach v_path in array p_photo_paths loop
    insert into public.listing_photos (listing_id, storage_path, sort_order)
    values (v_id, v_path, v_i) on conflict do nothing;
    v_i := v_i + 1;
  end loop;
  return public.marketplace_listing_json(v_id);
end $$;

create or replace function public.update_marketplace_listing(
  p_listing_id uuid, p_price numeric default null,
  p_shipping_price numeric default null, p_shipping_method text default null,
  p_accepts_offers boolean default null, p_description text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member(); v_l public.listings%rowtype;
begin
  select * into v_l from public.listings where id = p_listing_id for update;
  if not found or v_l.seller_id <> v_uid then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if v_l.status <> 'active' then raise exception 'only an active listing can be edited'; end if;
  if p_price is not null and (p_price <= 0 or p_price > 1000000) then
    raise exception 'price must be between $0.01 and $1,000,000';
  end if;
  if p_shipping_price is not null and (p_shipping_price < 0 or p_shipping_price > 500) then
    raise exception 'shipping must be between $0 and $500';
  end if;
  if char_length(coalesce(p_description, '')) > 2000 then
    raise exception 'description is too long (2000 characters max)';
  end if;
  update public.listings set
    price = coalesce(p_price, price),
    shipping_price = coalesce(p_shipping_price, shipping_price),
    shipping_method = coalesce(nullif(btrim(coalesce(p_shipping_method, '')), ''), shipping_method),
    accepts_offers = coalesce(p_accepts_offers, accepts_offers),
    description = case when p_description is null then description
                       else nullif(btrim(p_description), '') end,
    updated_at = now()
  where id = p_listing_id;
  return public.marketplace_listing_json(p_listing_id);
end $$;

create or replace function public.end_marketplace_listing(p_listing_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member(); v_l public.listings%rowtype;
begin
  select * into v_l from public.listings where id = p_listing_id for update;
  if not found or v_l.seller_id <> v_uid then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if v_l.status = 'reserved' then
    raise exception 'this listing has an open deal — cancel the deal first';
  end if;
  if v_l.status <> 'active' then raise exception 'listing is not active'; end if;
  update public.listings set status = 'ended', ended_at = now(), updated_at = now()
   where id = p_listing_id;
  update public.marketplace_offers set status = 'declined', updated_at = now()
   where listing_id = p_listing_id and status in ('pending','countered');
  return public.marketplace_listing_json(p_listing_id);
end $$;

-- ---------- deal creation shared by buy-now / accepted offers ----------
create or replace function public.marketplace_open_deal(
  p_listing public.listings, p_buyer uuid, p_amount numeric, p_offer uuid default null)
returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_tx uuid;
begin
  insert into public.marketplace_transactions
    (listing_id, offer_id, buyer_id, seller_id, status, amount,
     shipping_amount, total_amount, currency, payment_status)
  values (p_listing.id, p_offer, p_buyer, p_listing.seller_id, 'pending',
          p_amount, p_listing.shipping_price,
          p_amount + p_listing.shipping_price, 'USD',
          'not_processed_by_iridesmint')
  returning id into v_tx;
  update public.listings set status = 'reserved', updated_at = now()
   where id = p_listing.id;
  update public.marketplace_offers
     set status = case when id = p_offer then 'accepted' else 'declined' end,
         updated_at = now()
   where listing_id = p_listing.id and status in ('pending','countered');
  perform public.marketplace_notify(p_listing.seller_id, 'deal_opened',
    'Deal opened', 'A buyer reserved your listing. Arrange payment, then confirm receipt in Deals.',
    p_listing.id, p_offer, v_tx);
  perform public.marketplace_notify(p_buyer, 'deal_opened',
    'Card reserved for you', 'Arrange payment with the seller. IridesMint does not process payment yet.',
    p_listing.id, p_offer, v_tx);
  return v_tx;
end $$;

create or replace function public.buy_marketplace_listing(p_listing_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member(); v_l public.listings%rowtype; v_tx uuid;
begin
  perform public.marketplace_expire_offers();
  select * into v_l from public.listings where id = p_listing_id for update;
  if not found or v_l.status <> 'active' then raise exception 'listing is not available'; end if;
  if v_l.seller_id = v_uid then raise exception 'you cannot buy your own listing'; end if;
  if public.marketplace_blocked(v_uid, v_l.seller_id) then
    raise exception 'you cannot deal with this collector' using errcode = '42501';
  end if;
  v_tx := public.marketplace_open_deal(v_l, v_uid, v_l.price, null);
  return jsonb_build_object('transaction_id', v_tx, 'listing', public.marketplace_listing_json(p_listing_id));
end $$;

-- ---------- offers ----------
create or replace function public.make_marketplace_offer(
  p_listing_id uuid, p_amount numeric, p_message text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member(); v_l public.listings%rowtype; v_id uuid;
begin
  perform public.marketplace_expire_offers();
  select * into v_l from public.listings where id = p_listing_id for update;
  if not found or v_l.status <> 'active' then raise exception 'listing is not available'; end if;
  if not v_l.accepts_offers then raise exception 'seller is not accepting offers on this listing'; end if;
  if v_l.seller_id = v_uid then raise exception 'you cannot offer on your own listing'; end if;
  if public.marketplace_blocked(v_uid, v_l.seller_id) then
    raise exception 'you cannot deal with this collector' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then
    raise exception 'offer must be between $0.01 and $1,000,000';
  end if;
  if char_length(coalesce(p_message, '')) > 500 then raise exception 'message is too long'; end if;
  if (select count(*) from public.marketplace_offers
       where buyer_id = v_uid and created_at > now() - interval '24 hours') >= 30 then
    raise exception 'offer limit reached for today (30)';
  end if;
  if exists (select 1 from public.marketplace_offers
              where listing_id = p_listing_id and buyer_id = v_uid
                and status in ('pending','countered')) then
    raise exception 'you already have an open offer on this listing';
  end if;
  insert into public.marketplace_offers (listing_id, buyer_id, seller_id, amount, message)
  values (p_listing_id, v_uid, v_l.seller_id, p_amount,
          nullif(btrim(coalesce(p_message, '')), ''))
  returning id into v_id;
  perform public.marketplace_notify(v_l.seller_id, 'offer_received',
    'New offer', 'You received an offer on ' || v_l.title || '.', p_listing_id, v_id, null);
  return jsonb_build_object('offer_id', v_id, 'status', 'pending');
end $$;

create or replace function public.respond_marketplace_offer(
  p_offer_id uuid, p_action text, p_counter_amount numeric default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.marketplace_require_member();
  v_o public.marketplace_offers%rowtype; v_l public.listings%rowtype; v_tx uuid;
begin
  perform public.marketplace_expire_offers();
  select * into v_o from public.marketplace_offers where id = p_offer_id for update;
  if not found then raise exception 'offer not found' using errcode = 'P0002'; end if;
  select * into v_l from public.listings where id = v_o.listing_id for update;

  if p_action in ('accept','decline','counter') then
    if v_o.seller_id <> v_uid then raise exception 'only the seller can do that' using errcode = '42501'; end if;
    if v_o.status <> 'pending' then raise exception 'offer is no longer pending'; end if;
    if p_action = 'decline' then
      update public.marketplace_offers set status = 'declined', updated_at = now() where id = p_offer_id;
      perform public.marketplace_notify(v_o.buyer_id, 'offer_declined', 'Offer declined',
        'Your offer on ' || v_l.title || ' was declined.', v_l.id, p_offer_id, null);
      return jsonb_build_object('offer_id', p_offer_id, 'status', 'declined');
    elsif p_action = 'counter' then
      if p_counter_amount is null or p_counter_amount <= 0 or p_counter_amount > 1000000 then
        raise exception 'counter must be between $0.01 and $1,000,000';
      end if;
      update public.marketplace_offers
         set status = 'countered', counter_amount = p_counter_amount,
             expires_at = now() + interval '72 hours', updated_at = now()
       where id = p_offer_id;
      perform public.marketplace_notify(v_o.buyer_id, 'offer_countered', 'Seller countered',
        'The seller countered your offer on ' || v_l.title || '.', v_l.id, p_offer_id, null);
      return jsonb_build_object('offer_id', p_offer_id, 'status', 'countered',
                                'counter_amount', p_counter_amount);
    else
      if v_l.status <> 'active' then raise exception 'listing is not available'; end if;
      v_tx := public.marketplace_open_deal(v_l, v_o.buyer_id, v_o.amount, p_offer_id);
      return jsonb_build_object('offer_id', p_offer_id, 'status', 'accepted',
                                'transaction_id', v_tx);
    end if;
  elsif p_action in ('accept_counter','decline_counter','withdraw') then
    if v_o.buyer_id <> v_uid then raise exception 'only the buyer can do that' using errcode = '42501'; end if;
    if p_action = 'withdraw' then
      if v_o.status not in ('pending','countered') then raise exception 'offer is no longer open'; end if;
      update public.marketplace_offers set status = 'withdrawn', updated_at = now() where id = p_offer_id;
      return jsonb_build_object('offer_id', p_offer_id, 'status', 'withdrawn');
    end if;
    if v_o.status <> 'countered' then raise exception 'there is no counter to answer'; end if;
    if p_action = 'decline_counter' then
      update public.marketplace_offers set status = 'declined', updated_at = now() where id = p_offer_id;
      perform public.marketplace_notify(v_o.seller_id, 'counter_declined', 'Counter declined',
        'The buyer declined your counter on ' || v_l.title || '.', v_l.id, p_offer_id, null);
      return jsonb_build_object('offer_id', p_offer_id, 'status', 'declined');
    end if;
    if v_l.status <> 'active' then raise exception 'listing is not available'; end if;
    v_tx := public.marketplace_open_deal(v_l, v_o.buyer_id, v_o.counter_amount, p_offer_id);
    return jsonb_build_object('offer_id', p_offer_id, 'status', 'accepted',
                              'transaction_id', v_tx);
  end if;
  raise exception 'unknown offer action';
end $$;

-- ---------- transaction lifecycle ----------
create or replace function public.advance_marketplace_transaction(
  p_transaction_id uuid, p_action text,
  p_carrier text default null, p_tracking_number text default null,
  p_reason text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.marketplace_require_member();
  v_tx public.marketplace_transactions%rowtype;
  v_l public.listings%rowtype;
begin
  select * into v_tx from public.marketplace_transactions
   where id = p_transaction_id for update;
  if not found or (v_tx.buyer_id <> v_uid and v_tx.seller_id <> v_uid) then
    raise exception 'deal not found' using errcode = 'P0002';
  end if;
  select * into v_l from public.listings where id = v_tx.listing_id for update;

  if p_action = 'confirm_payment_received' then
    if v_tx.seller_id <> v_uid then raise exception 'only the seller confirms payment' using errcode = '42501'; end if;
    if v_tx.status <> 'pending' then raise exception 'deal is not awaiting payment'; end if;
    update public.marketplace_transactions
       set status = 'paid', paid_at = now(), updated_at = now(),
           payment_status = 'confirmed_received_by_seller_off_platform'
     where id = p_transaction_id;
    perform public.marketplace_notify(v_tx.buyer_id, 'payment_confirmed',
      'Payment confirmed', 'The seller confirmed payment and will ship with tracking.',
      v_l.id, v_tx.offer_id, p_transaction_id);
  elsif p_action = 'mark_shipped' then
    if v_tx.seller_id <> v_uid then raise exception 'only the seller marks shipped' using errcode = '42501'; end if;
    if v_tx.status <> 'paid' then raise exception 'confirm payment before shipping'; end if;
    if nullif(btrim(coalesce(p_tracking_number, '')), '') is null then
      raise exception 'tracking number is required';
    end if;
    update public.marketplace_transactions
       set status = 'shipped', shipped_at = now(), updated_at = now(),
           carrier = nullif(btrim(coalesce(p_carrier, '')), ''),
           tracking_number = btrim(p_tracking_number)
     where id = p_transaction_id;
    perform public.marketplace_notify(v_tx.buyer_id, 'shipped', 'Your card shipped',
      'Tracking: ' || btrim(p_tracking_number), v_l.id, v_tx.offer_id, p_transaction_id);
  elsif p_action = 'confirm_received' then
    if v_tx.buyer_id <> v_uid then raise exception 'only the buyer confirms delivery' using errcode = '42501'; end if;
    if v_tx.status <> 'shipped' then raise exception 'deal has not shipped yet'; end if;
    update public.marketplace_transactions
       set status = 'completed', completed_at = now(), delivered_at = now(), updated_at = now()
     where id = p_transaction_id;
    update public.listings set status = 'sold', sold_at = now(), updated_at = now()
     where id = v_l.id;
    -- Transfer one copy in collections (exact variant/grade/condition).
    if v_l.collection_item_id is not null then
      if exists (select 1 from public.collection_items
                  where id = v_l.collection_item_id and quantity > 1) then
        update public.collection_items set quantity = quantity - 1
         where id = v_l.collection_item_id;
      else
        -- Detach the sold listing, then remove the seller's last copy.
        update public.listings set collection_item_id = null where id = v_l.id;
        delete from public.collection_items where id = v_l.collection_item_id;
      end if;
    end if;
    insert into public.collection_items
      (user_id, card_id, variant_id, quantity, grade_company, grade,
       certification_number, condition, notes)
    values (v_tx.buyer_id, v_l.card_id, v_l.variant_id, 1, v_l.grade_company,
            v_l.grade, v_l.certification_number, v_l.condition,
            'Bought on IridesMint marketplace');
    perform public.marketplace_notify(v_tx.seller_id, 'completed', 'Deal completed',
      'The buyer confirmed delivery. You can rate the buyer now.',
      v_l.id, v_tx.offer_id, p_transaction_id);
    perform public.marketplace_notify(v_tx.buyer_id, 'completed', 'Deal completed',
      'Added to your collection. You can rate the seller now.',
      v_l.id, v_tx.offer_id, p_transaction_id);
  elsif p_action = 'cancel' then
    if v_tx.status <> 'pending' then
      raise exception 'only an unpaid deal can be cancelled — open a dispute instead';
    end if;
    update public.marketplace_transactions
       set status = 'cancelled', cancelled_at = now(), updated_at = now()
     where id = p_transaction_id;
    update public.listings set status = 'active', updated_at = now() where id = v_l.id;
    perform public.marketplace_notify(
      case when v_uid = v_tx.buyer_id then v_tx.seller_id else v_tx.buyer_id end,
      'deal_cancelled', 'Deal cancelled', 'The unpaid deal was cancelled and the listing is live again.',
      v_l.id, v_tx.offer_id, p_transaction_id);
  elsif p_action = 'open_dispute' then
    if v_tx.status not in ('paid','shipped') then
      raise exception 'disputes open after payment is confirmed';
    end if;
    if char_length(btrim(coalesce(p_reason, ''))) < 3 then
      raise exception 'tell us what went wrong';
    end if;
    update public.marketplace_transactions
       set status = 'disputed', dispute_reason = left(btrim(p_reason), 1000), updated_at = now()
     where id = p_transaction_id;
    perform public.marketplace_notify(
      case when v_uid = v_tx.buyer_id then v_tx.seller_id else v_tx.buyer_id end,
      'dispute_opened', 'Dispute opened', left(btrim(p_reason), 300),
      v_l.id, v_tx.offer_id, p_transaction_id);
  else
    raise exception 'unknown deal action';
  end if;

  select * into v_tx from public.marketplace_transactions where id = p_transaction_id;
  return to_jsonb(v_tx);
end $$;

-- ---------- report / notifications ----------
create or replace function public.report_marketplace_listing(
  p_listing_id uuid, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member(); v_l public.listings%rowtype;
begin
  select * into v_l from public.listings where id = p_listing_id;
  if not found then raise exception 'listing not found' using errcode = 'P0002'; end if;
  if v_l.seller_id = v_uid then raise exception 'you cannot report your own listing'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'give a short reason'; end if;
  insert into public.marketplace_reports (reporter_id, listing_id, seller_id, reason)
  values (v_uid, p_listing_id, v_l.seller_id, left(btrim(p_reason), 500))
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mark_marketplace_notifications_read()
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member();
begin
  update public.marketplace_notifications set read_at = now()
   where user_id = v_uid and read_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- browse + my marketplace ----------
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

create or replace function public.get_my_marketplace()
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_uid uuid := public.marketplace_require_member();
begin
  perform public.marketplace_expire_offers();
  return jsonb_build_object(
    'my_listings', coalesce((
      select jsonb_agg(public.marketplace_listing_json(id) order by created_at desc)
        from public.listings where seller_id = v_uid), '[]'::jsonb),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id, 'listing_id', o.listing_id, 'buyer_id', o.buyer_id,
               'seller_id', o.seller_id, 'amount', o.amount,
               'counter_amount', o.counter_amount, 'message', o.message,
               'status', o.status, 'expires_at', o.expires_at,
               'created_at', o.created_at,
               'listing', public.marketplace_listing_json(o.listing_id),
               'buyer', (select jsonb_build_object('id', p.id, 'username', p.username,
                           'display_name', p.display_name, 'avatar_url', p.avatar_url)
                          from public.profiles p where p.id = o.buyer_id),
               'seller', (select jsonb_build_object('id', p.id, 'username', p.username,
                           'display_name', p.display_name, 'avatar_url', p.avatar_url)
                          from public.profiles p where p.id = o.seller_id))
             order by o.created_at desc)
        from public.marketplace_offers o
       where o.buyer_id = v_uid or o.seller_id = v_uid), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id, 'listing_id', t.listing_id, 'offer_id', t.offer_id,
               'buyer_id', t.buyer_id, 'seller_id', t.seller_id, 'status', t.status,
               'amount', t.amount, 'shipping_amount', t.shipping_amount,
               'total_amount', t.total_amount, 'currency', t.currency,
               'payment_status', t.payment_status, 'carrier', t.carrier,
               'tracking_number', t.tracking_number, 'created_at', t.created_at,
               'paid_at', t.paid_at, 'shipped_at', t.shipped_at,
               'completed_at', t.completed_at, 'dispute_reason', t.dispute_reason,
               'listing', public.marketplace_listing_json(t.listing_id),
               'buyer', (select jsonb_build_object('id', p.id, 'username', p.username,
                           'display_name', p.display_name, 'avatar_url', p.avatar_url)
                          from public.profiles p where p.id = t.buyer_id),
               'seller', (select jsonb_build_object('id', p.id, 'username', p.username,
                           'display_name', p.display_name, 'avatar_url', p.avatar_url)
                          from public.profiles p where p.id = t.seller_id),
               'my_review', (select jsonb_build_object('rating', r.rating, 'comment', r.comment)
                          from public.user_reviews r
                         where r.transaction_id = t.id and r.reviewer_id = v_uid))
             order by t.created_at desc)
        from public.marketplace_transactions t
       where t.buyer_id = v_uid or t.seller_id = v_uid), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at desc)
        from (select * from public.marketplace_notifications
               where user_id = v_uid order by created_at desc limit 50) n), '[]'::jsonb),
    'unread_notifications', (select count(*) from public.marketplace_notifications
                              where user_id = v_uid and read_at is null));
end $$;

-- ---------- grants: RPCs authenticated-only, helpers private ----------
revoke all on function public.marketplace_require_member() from public, anon, authenticated;
revoke all on function public.marketplace_blocked(uuid, uuid) from public, anon, authenticated;
revoke all on function public.marketplace_notify(uuid, text, text, text, uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.marketplace_expire_offers() from public, anon, authenticated;
revoke all on function public.marketplace_open_deal(public.listings, uuid, numeric, uuid)
  from public, anon, authenticated;
revoke all on function public.marketplace_listing_json(uuid) from public, anon, authenticated;

revoke all on function public.create_marketplace_listing(uuid, uuid, uuid, uuid, numeric, numeric, text, boolean, text, text, text, text, text, text[]) from public, anon;
revoke all on function public.update_marketplace_listing(uuid, numeric, numeric, text, boolean, text) from public, anon;
revoke all on function public.end_marketplace_listing(uuid) from public, anon;
revoke all on function public.buy_marketplace_listing(uuid) from public, anon;
revoke all on function public.make_marketplace_offer(uuid, numeric, text) from public, anon;
revoke all on function public.respond_marketplace_offer(uuid, text, numeric) from public, anon;
revoke all on function public.advance_marketplace_transaction(uuid, text, text, text, text) from public, anon;
revoke all on function public.report_marketplace_listing(uuid, text) from public, anon;
revoke all on function public.mark_marketplace_notifications_read() from public, anon;
revoke all on function public.get_marketplace_listings(text, text, uuid, uuid, text, integer, integer) from public, anon;
revoke all on function public.get_my_marketplace() from public, anon;

grant execute on function public.create_marketplace_listing(uuid, uuid, uuid, uuid, numeric, numeric, text, boolean, text, text, text, text, text, text[]) to authenticated;
grant execute on function public.update_marketplace_listing(uuid, numeric, numeric, text, boolean, text) to authenticated;
grant execute on function public.end_marketplace_listing(uuid) to authenticated;
grant execute on function public.buy_marketplace_listing(uuid) to authenticated;
grant execute on function public.make_marketplace_offer(uuid, numeric, text) to authenticated;
grant execute on function public.respond_marketplace_offer(uuid, text, numeric) to authenticated;
grant execute on function public.advance_marketplace_transaction(uuid, text, text, text, text) to authenticated;
grant execute on function public.report_marketplace_listing(uuid, text) to authenticated;
grant execute on function public.mark_marketplace_notifications_read() to authenticated;
grant execute on function public.get_marketplace_listings(text, text, uuid, uuid, text, integer, integer) to authenticated;
grant execute on function public.get_my_marketplace() to authenticated;

comment on table public.marketplace_offers is
  'Marketplace offers/counters, 72h expiry, one open per buyer+listing (0028).';
comment on table public.marketplace_notifications is
  'In-app marketplace notifications written only by RPCs (0028).';
