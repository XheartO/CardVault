-- CardVault catalog quality audit
-- READ ONLY. Run in Supabase SQL editor or MCP execute_sql.
-- Does not change data.

-- 1) Coverage by category: sets, cards, front-image coverage, and priced cards.
select
  cat.name as category,
  count(distinct s.id) as sets,
  count(distinct c.id) as cards,
  count(distinct c.id) filter (where exists (
    select 1 from public.card_images i
    where i.card_id = c.id and i.side = 'front'
  )) as cards_with_front_images,
  count(distinct c.id) filter (where exists (
    select 1 from public.price_observations p where p.card_id = c.id
  )) as cards_with_prices,
  count(distinct c.id) filter (where c.subject_id is null) as cards_without_subject
from public.categories cat
left join public.sets s on s.category_id = cat.id
left join public.cards c on c.set_id = s.id
group by cat.id, cat.name
order by cat.name;

-- 2) Image provenance and rights status.
select
  coalesce(source, '(missing source)') as source,
  coalesce(license, '(missing licence note)') as licence_note,
  license_status,
  count(*) as image_rows,
  count(*) filter (where attribution_url is null) as missing_attribution
from public.card_images
group by source, license, license_status
order by image_rows desc;

-- 3) Price provenance and verification.
select
  source,
  count(*) as observations,
  count(distinct card_id) as cards,
  count(*) filter (where is_verified) as verified_observations,
  min(observed_at) as first_observed,
  max(observed_at) as last_observed
from public.price_observations
group by source
order by observations desc;

-- 4) Variant and parallel coverage.
select
  (select count(*) from public.set_parallels) as set_parallel_definitions,
  (select count(*) from public.card_variants) as card_variants,
  (select count(*) from public.price_observations where variant_id is not null) as variant_price_observations,
  (select count(*) from public.card_images where variant_id is not null) as variant_images,
  (select count(*) from public.collection_items where variant_id is not null) as variant_collection_items,
  (select count(*) from public.listings where variant_id is not null) as variant_listings;

-- 5) Checklist hygiene.
select
  count(*) filter (where set_id is null) as cards_without_set,
  count(*) filter (where card_number is null or btrim(card_number) = '') as cards_without_number,
  count(*) filter (where subject_id is null) as cards_without_subject
from public.cards;
