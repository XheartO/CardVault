-- 0052_marketplace_safety.sql — Jan 1, 2027 (Preview; apply on promotion)
-- Manual-listing collusion guards, catalog-photo rights-tier gate,
-- report categories/rate limit, blocked-pair offer guard, offer
-- expiry notifications, wash-rating cap. No fees/payment changes.

alter table public.user_reviews
  add column if not exists counts_toward_rating boolean not null default true;

-- Offer expiry now notifies both sides (was silent status flip).
create or replace function public.marketplace_expire_offers()
returns void language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare r record;
begin
  for r in
    update public.marketplace_offers set status = 'expired', updated_at = now()
     where status in ('pending','countered') and expires_at <= now()
     returning id, listing_id, buyer_id, seller_id
  loop
    perform public.marketplace_notify(r.buyer_id, 'offer_expired', 'Offer expired',
      'An offer expired after 72 hours without an answer.', r.listing_id, r.id, null);
    perform public.marketplace_notify(r.seller_id, 'offer_expired', 'Offer expired',
      'An offer expired after 72 hours without an answer.', r.listing_id, r.id, null);
  end loop;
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
             join public.cards c2 on c2.id = ci.card_id
             cross join lateral public.rights_classify(c2.category, ci.side, ci.source, ci.storage_path) rc
             where ci.card_id = l.card_id and ci.side = 'front'
               and (ci.variant_id is not distinct from l.variant_id or ci.variant_id is null)
               and public.rights_display_allowed(
                     case when ci.rights_reviewed_at is not null then ci.rights_tier else rc.rights_tier end,
                     case when ci.rights_reviewed_at is not null then ci.display_scope else rc.display_scope end,
                     c2.category,
                     case when ci.rights_reviewed_at is not null then ci.source_name else rc.source_name end,
                     'beta')
             order by (ci.variant_id is not distinct from l.variant_id) desc, ci.created_at
             limit 1),
    'catalog_photo_rights', (select jsonb_build_object(
               'rights_tier', case when ci.rights_reviewed_at is not null then ci.rights_tier else rc.rights_tier end,
               'display_scope', case when ci.rights_reviewed_at is not null then ci.display_scope else rc.display_scope end,
               'source_name', case when ci.rights_reviewed_at is not null then ci.source_name else rc.source_name end)
             from public.card_images ci
             join public.cards c2 on c2.id = ci.card_id
             cross join lateral public.rights_classify(c2.category, ci.side, ci.source, ci.storage_path) rc
             where ci.card_id = l.card_id and ci.side = 'front'
               and (ci.variant_id is not distinct from l.variant_id or ci.variant_id is null)
               and public.rights_display_allowed(
                     case when ci.rights_reviewed_at is not null then ci.rights_tier else rc.rights_tier end,
                     case when ci.rights_reviewed_at is not null then ci.display_scope else rc.display_scope end,
                     c2.category,
                     case when ci.rights_reviewed_at is not null then ci.source_name else rc.source_name end,
                     'beta')
             order by (ci.variant_id is not distinct from l.variant_id) desc, ci.created_at
             limit 1))
  from public.listings l where l.id = p_listing_id
$$;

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
  if v_source = 'manual' and coalesce(array_length(p_photo_paths, 1), 0) < 2 then
    raise exception 'manual listings need at least 2 of your own photos — front and back of the exact card';
  end if;
  if (select count(distinct x) from unnest(p_photo_paths) x) <> array_length(p_photo_paths, 1) then
    raise exception 'listing photos must be distinct files';
  end if;
  if v_source = 'manual' and exists (
       select 1 from public.listings
        where seller_id = v_uid and source = 'manual' and card_id = p_card_id
          and variant_id is not distinct from p_variant_id
          and grade_company is not distinct from v_grade_company
          and grade is not distinct from v_grade
          and condition is not distinct from v_condition
          and status in ('active','reserved')) then
    raise exception 'you already have a live manual listing for this exact card — end it or list from your scanned collection';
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
  if p_action in ('accept','counter','accept_counter')
     and public.marketplace_blocked(v_o.buyer_id, v_o.seller_id) then
    raise exception 'you cannot deal with this collector' using errcode = '42501';
  end if;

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
    -- Scan-only collection integrity: a manual (not scan-verified)
    -- listing must not mint a collection item — buyer scans the
    -- physical card on arrival to add it. Collection/scan listings
    -- transfer as before.
    if v_l.source <> 'manual' then
      insert into public.collection_items
        (user_id, card_id, variant_id, quantity, grade_company, grade,
         certification_number, condition, notes)
      values (v_tx.buyer_id, v_l.card_id, v_l.variant_id, 1, v_l.grade_company,
              v_l.grade, v_l.certification_number, v_l.condition,
              'Bought on IridesMint marketplace');
    end if;
    perform public.marketplace_notify(v_tx.seller_id, 'completed', 'Deal completed',
      'The buyer confirmed delivery. You can rate the buyer now.',
      v_l.id, v_tx.offer_id, p_transaction_id);
    perform public.marketplace_notify(v_tx.buyer_id, 'completed', 'Deal completed',
      case when v_l.source = 'manual' then 'Scan the card to add it to your collection. You can rate the seller now.' else 'Added to your collection. You can rate the seller now.' end,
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
  if split_part(btrim(p_reason), ':', 1) not in
     ('wrong_card_or_variant','stolen_photos','counterfeit_suspected',
      'scam_or_off_platform_payment','prohibited_item','other') then
    raise exception 'pick a report category';
  end if;
  if (select count(*) from public.marketplace_reports
       where reporter_id = v_uid and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'report limit reached for today (20)';
  end if;
  insert into public.marketplace_reports (reporter_id, listing_id, seller_id, reason)
  values (v_uid, p_listing_id, v_l.seller_id, left(btrim(p_reason), 500))
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_user_review(
  p_transaction_id uuid,
  p_rating int,
  p_comment text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tx public.marketplace_transactions%rowtype;
  v_reviewee uuid;
  v_role text;
  v_id uuid; v_counts boolean := true;
begin
  if auth.uid() is null or coalesce(auth.role(), '') <> 'authenticated' then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'rating must be 1-5';
  end if;
  select * into v_tx from public.marketplace_transactions
   where id = p_transaction_id for update;
  if not found then
    raise exception 'transaction not found' using errcode = 'P0002';
  end if;
  if v_tx.status <> 'completed' then
    raise exception 'only completed transactions can be reviewed';
  end if;
  -- Reviewer must be one side; reviewee is the other side, rated in
  -- the role they played. Self-rating is impossible by construction.
  if auth.uid() = v_tx.buyer_id then
    v_reviewee := v_tx.seller_id; v_role := 'seller';
  elsif auth.uid() = v_tx.seller_id then
    v_reviewee := v_tx.buyer_id; v_role := 'buyer';
  else
    raise exception 'only the buyer or seller can review this transaction'
      using errcode = '42501';
  end if;
  -- Wash-trading guard: repeat reviews of the same person in the
  -- same role within 30 days are recorded but do not move the
  -- public average/count.
  v_counts := not exists (select 1 from public.user_reviews
    where reviewer_id = auth.uid() and reviewee_id = v_reviewee
      and rated_role = v_role and counts_toward_rating
      and created_at > now() - interval '30 days');
  insert into public.user_reviews
    (transaction_id, reviewer_id, reviewee_id, rated_role, rating, comment, counts_toward_rating)
  values
    (p_transaction_id, auth.uid(), v_reviewee, v_role, p_rating,
     nullif(btrim(coalesce(p_comment, '')), ''), v_counts)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'reviewee_id', v_reviewee,
                            'rated_role', v_role, 'rating', p_rating);
exception when unique_violation then
  raise exception 'you already reviewed this transaction';
end $$;

create or replace function public.get_user_ratings(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'user_id', p_user_id,
    'buyer', jsonb_build_object(
      'average', (select round(avg(rating)::numeric, 2) from public.user_reviews
                   where reviewee_id = p_user_id and rated_role = 'buyer' and counts_toward_rating),
      'count', (select count(*) from public.user_reviews
                 where reviewee_id = p_user_id and rated_role = 'buyer' and counts_toward_rating)),
    'seller', jsonb_build_object(
      'average', (select round(avg(rating)::numeric, 2) from public.user_reviews
                   where reviewee_id = p_user_id and rated_role = 'seller' and counts_toward_rating),
      'count', (select count(*) from public.user_reviews
                 where reviewee_id = p_user_id and rated_role = 'seller' and counts_toward_rating)))
$$;

revoke all on function public.marketplace_expire_offers() from public, anon, authenticated;
revoke all on function public.marketplace_listing_json(uuid) from public, anon, authenticated;
comment on column public.user_reviews.counts_toward_rating is
  '0052 wash guard: repeat same-pair same-role reviews within 30d recorded but excluded from aggregates.';
