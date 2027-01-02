-- 0058: enforce the catalog-ingestion hold for the dedicated uploader account.
-- Removes only the legacy broad card-images upload/update policies.
-- Founder uploads remain available through the separate founder-uploads/<uid>
-- policy and Founder authorization checks. No objects or catalog rows are deleted.

drop policy if exists card_images_insert_uploader on storage.objects;
drop policy if exists card_images_update_uploader on storage.objects;
