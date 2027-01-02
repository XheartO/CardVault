-- 0063: qualify the outer Storage object path in the signed-image policy.
-- Without this qualification, PostgreSQL resolves "name" to cards.name
-- inside the EXISTS subquery instead of storage.objects.name.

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
       where ci.storage_path = objects.name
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
