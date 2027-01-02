-- 0062: prepare rights-aware authenticated reads for signed card-image URLs.
-- The bucket remains public until the client rollout is approved. This policy
-- becomes the access gate when card-images is made private.

create index if not exists card_images_storage_path_idx
  on public.card_images (storage_path);

drop policy if exists card_images_authenticated_select_rights on storage.objects;
create policy card_images_authenticated_select_rights
on storage.objects
for select
to authenticated
using (
  bucket_id = 'card-images'
  and (
    name like 'season-zero/%'
    or public.founder_admin_is_actor()
    or exists (
      select 1
        from public.card_images ci
        join public.cards c on c.id = ci.card_id
        cross join lateral public.rights_classify(
          c.category, ci.side, ci.source, ci.storage_path
        ) rc
       where ci.storage_path = name
         and public.rights_display_allowed(
           ci.rights_tier,
           ci.display_scope,
           c.category,
           coalesce(ci.source_name, rc.source_name),
           'beta'
         )
    )
  )
);
