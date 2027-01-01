-- Rollback 0055: drop Founder card-photo RPCs + storage policies.
-- Catalog rows/photos already added through the panel are NOT undone;
-- remove them from Founder Admin (audit log has the image ids/paths).
drop policy if exists card_images_founder_upload_insert on storage.objects;
drop policy if exists card_images_founder_upload_delete on storage.objects;
drop function if exists public.founder_admin_remove_card_photo(uuid, text);
drop function if exists public.founder_admin_set_card_photo(
  uuid, uuid, text, text, uuid, text);
drop function if exists public.founder_admin_card_photos(uuid);
drop function if exists public.founder_card_image_json(public.card_images);
drop function if exists public.founder_admin_is_actor();
