-- OPTIONAL ONE-TIME SETUP: self-updating image queues.
-- Review and apply only after confirming the intended Supabase roles can query these views.
-- Views are security-invoker so underlying table RLS remains in force.
-- No image rows, card rows, storage objects, or rights statuses are modified.

create or replace view public.catalog_missing_front_images
with (security_invoker = true)
as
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
  select 1
  from public.card_images i
  where i.card_id = c.id and lower(i.side) = 'front'
);

create or replace view public.catalog_front_images_needing_rights_review
with (security_invoker = true)
as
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
  select 1
  from public.card_images approved
  where approved.card_id = c.id
    and lower(approved.side) = 'front'
    and approved.license_status in ('licensed','public_domain','user_submitted','permission_granted')
);
