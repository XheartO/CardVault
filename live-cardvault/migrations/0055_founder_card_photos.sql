-- 0055_founder_card_photos.sql — Founder Admin in-app card photos (Jan 1, 2027)
--
-- Travis asked for in-app changes from his Founder settings: add,
-- replace, or remove a card's front/back catalog photos.
--
-- Safety shape:
-- * Every RPC re-checks founder_admin_actor() (@starboytravi/@xhearto
--   + is_founder + secured email-confirmed auth, 0038).
-- * Uploads land only under founder-uploads/<actor-uuid>/ in the
--   card-images bucket; storage policies below let a Founder write
--   only inside their own founder-uploads folder, nothing else.
-- * A Founder upload is NOT claimed as owned/licensed art: it enters
--   as rights_tier T3 / display_scope beta / license unverified, so
--   it shows in the beta app but never on public/share surfaces
--   until rights review promotes it.
-- * Replace clears embedding/checksum (the old vector described the
--   old photo); the embed lane re-embeds. Remove deletes the catalog
--   row only — the storage object is deleted client-side afterwards
--   and only when it is a founder-uploads object, so catalog source
--   objects are never destroyed from the app.
-- * Every mutation needs the shared admin reason and is audit-logged
--   with before/after image state.

-- Boolean twin of founder_admin_actor() for storage policies (a policy
-- cannot use the raising version). Same checks, no exception.
create or replace function public.founder_admin_is_actor()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(auth.role(), '') = 'authenticated'
     and exists (
       select 1
         from public.profiles p
         join auth.users u on u.id = p.id
        where p.id = auth.uid()
          and lower(coalesce(p.username, '')) in ('starboytravi', 'xhearto')
          and coalesce(p.is_founder, false)
          and coalesce(u.is_anonymous, false) = false
          and u.email_confirmed_at is not null)
$$;

revoke all on function public.founder_admin_is_actor() from public, anon;
grant execute on function public.founder_admin_is_actor() to authenticated;

-- Storage: a Founder may upload/delete only their own founder-uploads
-- folder in card-images. Existing uploader policies are untouched.
drop policy if exists card_images_founder_upload_insert on storage.objects;
create policy card_images_founder_upload_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'card-images'
    and (storage.foldername(name))[1] = 'founder-uploads'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.founder_admin_is_actor());

drop policy if exists card_images_founder_upload_delete on storage.objects;
create policy card_images_founder_upload_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'card-images'
    and (storage.foldername(name))[1] = 'founder-uploads'
    and (storage.foldername(name))[2] = auth.uid()::text
    and public.founder_admin_is_actor());

create or replace function public.founder_card_image_json(p_row public.card_images)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', p_row.id,
    'card_id', p_row.card_id,
    'variant_id', p_row.variant_id,
    'side', p_row.side,
    'storage_path', p_row.storage_path,
    'source', p_row.source,
    'source_name', p_row.source_name,
    'rights_tier', p_row.rights_tier,
    'display_scope', p_row.display_scope,
    'license_status', p_row.license_status,
    'embedded', p_row.embedding is not null,
    'created_at', p_row.created_at)
$$;

revoke all on function public.founder_card_image_json(public.card_images)
  from public, anon, authenticated;

-- Internal read: card + variants + EVERY image row (including T4 —
-- Founder QA view; display surfaces still gate by tier).
create or replace function public.founder_admin_card_photos(p_card_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_card public.cards%rowtype;
begin
  select * into v_card from public.cards where id = p_card_id;
  if not found then
    raise exception 'card not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'card', jsonb_build_object(
      'id', v_card.id, 'category', v_card.category, 'name', v_card.name,
      'subject_name', v_card.subject_name, 'year', v_card.year,
      'manufacturer', v_card.manufacturer, 'set_name', v_card.set_name,
      'card_number', v_card.card_number),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'variant_name', v.variant_name,
               'is_default', v.is_default, 'finish', v.finish)
             order by v.is_default desc, v.variant_name)
        from public.card_variants v where v.card_id = p_card_id),
      '[]'::jsonb),
    'images', coalesce((
      select jsonb_agg(public.founder_card_image_json(ci)
             order by ci.side, ci.created_at)
        from public.card_images ci where ci.card_id = p_card_id),
      '[]'::jsonb));
end $$;

-- Add a new front/back photo, or replace an existing image row in
-- place (p_replace_image_id). The storage object must already be
-- uploaded under the actor's founder-uploads folder.
create or replace function public.founder_admin_set_card_photo(
  p_card_id uuid,
  p_variant_id uuid,
  p_side text,
  p_storage_path text,
  p_replace_image_id uuid,
  p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_card public.cards%rowtype;
  v_before public.card_images%rowtype;
  v_row public.card_images%rowtype;
  v_path text := btrim(coalesce(p_storage_path, ''));
begin
  if p_side not in ('front', 'back') then
    raise exception 'side must be front or back' using errcode = '22023';
  end if;
  if v_path !~ ('^founder-uploads/' || v_actor.id::text
                || '/[A-Za-z0-9._-]+\.jpg$') then
    raise exception 'photo must be uploaded to your founder-uploads folder'
      using errcode = '22023';
  end if;
  select * into v_card from public.cards where id = p_card_id;
  if not found then
    raise exception 'card not found' using errcode = 'P0002';
  end if;
  if p_variant_id is not null and not exists (
       select 1 from public.card_variants v
        where v.id = p_variant_id and v.card_id = p_card_id) then
    raise exception 'variant does not belong to this card'
      using errcode = '22023';
  end if;

  if p_replace_image_id is not null then
    select * into v_before from public.card_images
     where id = p_replace_image_id and card_id = p_card_id
       and side = p_side
     for update;
    if not found then
      raise exception 'photo to replace not found for this card/side'
        using errcode = 'P0002';
    end if;
    update public.card_images
       set storage_path = v_path,
           variant_id = p_variant_id,
           source = 'founder_upload',
           source_name = 'founder_upload',
           source_url = null,
           attribution_url = null,
           attribution_text = null,
           license = null,
           license_status = 'unverified',
           rights_tier = 'T3',
           display_scope = 'beta',
           rights_basis = 'Founder in-app upload; rights unreviewed',
           rights_reviewed_at = null,
           rights_reviewed_by = null,
           max_display_px = null,
           takedown_status = 'none',
           embedding = null,
           embedding_model = null,
           checksum = null
     where id = v_before.id
     returning * into v_row;
  else
    insert into public.card_images
      (card_id, variant_id, side, storage_path, source, source_name,
       license_status, rights_tier, display_scope, rights_basis)
    values
      (p_card_id, p_variant_id, p_side, v_path, 'founder_upload',
       'founder_upload', 'unverified', 'T3', 'beta',
       'Founder in-app upload; rights unreviewed')
    returning * into v_row;
  end if;

  perform public.founder_admin_audit(v_actor,
    case when p_replace_image_id is null
         then 'card_photo_add' else 'card_photo_replace' end,
    'card', p_card_id::text, null,
    case when v_before.id is null then null
         else public.founder_card_image_json(v_before) end,
    public.founder_card_image_json(v_row)
      || jsonb_build_object('card_name', v_card.name,
                            'card_number', v_card.card_number,
                            'category', v_card.category),
    v_reason);
  return public.founder_card_image_json(v_row);
end $$;

-- Remove a catalog photo row. Returns the storage path so the client
-- can delete the object afterwards when (and only when) it is a
-- founder-uploads object; catalog source objects stay put.
create or replace function public.founder_admin_remove_card_photo(
  p_image_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype := public.founder_admin_actor();
  v_reason text := public.founder_admin_reason(p_reason);
  v_row public.card_images%rowtype;
  v_card public.cards%rowtype;
begin
  select * into v_row from public.card_images where id = p_image_id
   for update;
  if not found then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  select * into v_card from public.cards where id = v_row.card_id;
  delete from public.card_images where id = v_row.id;
  perform public.founder_admin_audit(v_actor, 'card_photo_remove',
    'card', v_row.card_id::text, null,
    public.founder_card_image_json(v_row),
    jsonb_build_object('removed', true,
                       'card_name', v_card.name,
                       'card_number', v_card.card_number,
                       'category', v_card.category),
    v_reason);
  return jsonb_build_object(
    'removed', public.founder_card_image_json(v_row),
    'delete_storage_object',
      v_row.storage_path like 'founder-uploads/%');
end $$;

revoke all on function public.founder_admin_card_photos(uuid)
  from public, anon;
grant execute on function public.founder_admin_card_photos(uuid)
  to authenticated;
revoke all on function public.founder_admin_set_card_photo(
  uuid, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.founder_admin_set_card_photo(
  uuid, uuid, text, text, uuid, text) to authenticated;
revoke all on function public.founder_admin_remove_card_photo(uuid, text)
  from public, anon;
grant execute on function public.founder_admin_remove_card_photo(uuid, text)
  to authenticated;

comment on function public.founder_admin_set_card_photo(
  uuid, uuid, text, text, uuid, text) is
  'Founder-only add/replace card front/back photo (0055). Upload enters T3/beta unverified; replace clears embedding. Audit-logged.';
