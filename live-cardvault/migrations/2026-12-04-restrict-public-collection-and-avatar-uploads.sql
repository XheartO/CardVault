-- CardVault — Dec 4, 2026: restrict public-collection RPC + tighten avatars bucket.
-- RECONSTRUCTED Dec 4, 2026 from the live database state. Claude's original
-- migration SQL was applied live (Dec 4 ~02:40 MST) but never saved as a file.
-- Verified against live before writing:
--   * get_public_collection: EXECUTE held by authenticated / postgres / service_role only (anon revoked)
--   * avatars bucket: public, file_size_limit 5242880 (5 MB),
--     allowed_mime_types {image/jpeg, image/png, image/webp, image/gif, image/heic}
-- The get_public_collection function definition is UNCHANGED from phase1-profiles.sql;
-- only the grant changed. Idempotent: safe to re-run.

-- (a) Logged-out callers may no longer call get_public_collection.
REVOKE EXECUTE ON FUNCTION public.get_public_collection(text) FROM anon;

-- (b) Avatars bucket: 5 MB max, JPEG/PNG/WebP/GIF/HEIC only.
UPDATE storage.buckets
SET file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic']
WHERE id = 'avatars';
