-- CardVault: live image backlog for repeat runs after every catalog import.
-- READ ONLY. This script does not insert, update, download, or approve images.
-- Run against the production catalog after Muse (or another importer) adds cards.

-- 1) Coverage summary. "Has any front image" is not the same as "approved for app display".
with per_card as (
  select c.id,
         c.category,
         exists (
           select 1 from public.card_images i
           where i.card_id = c.id and lower(i.side) = 'front'
         ) as has_any_front,
         exists (
           select 1 from public.card_images i
           where i.card_id = c.id
             and lower(i.side) = 'front'
             and i.license_status in ('licensed','public_domain','user_submitted','permission_granted')
         ) as has_rights_cleared_front
  from public.cards c
)
select category,
       count(*) as total_cards,
       count(*) filter (where not has_any_front) as missing_front_image,
       count(*) filter (where has_any_front and not has_rights_cleared_front) as front_image_needs_rights_review,
       count(*) filter (where has_rights_cleared_front) as approved_front_image,
       round(100.0 * count(*) filter (where has_rights_cleared_front) / nullif(count(*),0), 1) as approved_front_coverage_pct
from per_card
group by category
order by missing_front_image desc, category;

-- 2) Exact cards with no front-image record at all. This is the acquisition backlog.
select c.id as card_id,
       c.category,
       s.name as set_name,
       s.manufacturer,
       s.season,
       c.year,
       c.card_number,
       coalesce(c.subject_name, c.name, c.insert_name) as card_name,
       c.created_at as card_added_at
from public.cards c
left join public.sets s on s.id = c.set_id
where not exists (
  select 1 from public.card_images i
  where i.card_id = c.id and lower(i.side) = 'front'
)
order by c.created_at desc nulls last, c.category, s.name, c.card_number;

-- 3) Cards that have an image record but no rights-cleared front image.
-- Keep these out of public display until provenance and rights are reviewed.
select c.id as card_id,
       c.category,
       s.name as set_name,
       c.card_number,
       coalesce(c.subject_name, c.name, c.insert_name) as card_name,
       i.id as image_id,
       i.source,
       i.license,
       i.license_status,
       i.attribution_url,
       i.storage_path,
       i.created_at as image_added_at
from public.cards c
join public.card_images i
  on i.card_id = c.id and lower(i.side) = 'front'
left join public.sets s on s.id = c.set_id
where not exists (
  select 1 from public.card_images approved
  where approved.card_id = c.id
    and lower(approved.side) = 'front'
    and approved.license_status in ('licensed','public_domain','user_submitted','permission_granted')
)
order by i.created_at desc nulls last, c.category, s.name, c.card_number;
