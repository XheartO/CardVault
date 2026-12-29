-- 0048: enforce image rights on marketplace catalog-photo fallback.
-- Public listing details may return a catalog image only when the image
-- independently passes the same server-side public rights gate.
create or replace function public.marketplace_listing_json(p_listing_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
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
    'catalog_photo', (
      select ci.storage_path
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
       where ci.card_id = l.card_id
         and ci.side = 'front'
         and (ci.variant_id is not distinct from l.variant_id or ci.variant_id is null)
         and public.rights_display_allowed(
           ci.rights_tier, ci.display_scope, c.category, ci.source_name, 'public')
       order by (ci.variant_id is not distinct from l.variant_id) desc, ci.created_at
       limit 1
    ))
  from public.listings l where l.id = p_listing_id
$function$;
