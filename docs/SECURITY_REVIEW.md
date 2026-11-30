# Supabase security review

Review date: 2026-11-29

## Verified configuration

- The scan-card Edge Function is active and requires a valid JWT.
- The function validates the bearer token with Supabase Auth and checks that the scan session belongs to that user.
- Scan images are stored in the private card-scans bucket and retrieved by the backend function.
- scan_images and scan_sessions ownership policies use auth.uid() = user_id.
- scan_sessions inserts are restricted to a new pending session with no prefilled result.
- Worker RPCs claim_next_scan, complete_scan, fail_scan, and requeue_stale_scans have execute privileges restricted to service_role.
- The reference-image uploader policies were removed from the general client path. Public read for card-images remains in place.

## Advisor findings

The Supabase security advisor currently reports:
1. Anonymous-access-policy warnings on collection_items, listings, profiles, scan_images, scan_sessions, and storage.objects.
2. Leaked-password protection is disabled.

Policy inspection shows the owner-only collection, scan, and profile write/read policies are assigned to the authenticated role and compare auth.uid() to the row owner. The listings public SELECT policy explicitly permits anon and authenticated to read active listings, which is intentional for a public marketplace. The advisor's anonymous-access warning needs to be interpreted alongside the project's anonymous sign-in setting; do not broadly drop authenticated policies because that would break signed-in user features.

## Remaining actions

- In Supabase Auth settings, decide whether anonymous sign-ins are needed. If not, disable anonymous sign-ins and re-run the advisor. Do not disable without confirming the product does not rely on anonymous sessions.
- Enable leaked-password protection in Supabase Auth password security settings.
- Re-run the security advisor after these settings changes.
- Review whether public card-images contains only assets permitted for public delivery. Existing image rows default to unverified rights status, so do not assume all stored images are licensed for redistribution.
- Test user A cannot read or mutate user B's collection, scan sessions, scan images, or storage objects.
- Confirm no client bundle contains a service-role key.

## Important

This is a point-in-time review, not a penetration test or certification. No live user data or production rows were changed during this review.


## 2026-11-30 follow-up audit

A fresh live policy and storage-bucket query found that some earlier notes overstated the reference-image policy cleanup. The current live state is:

- `card-images` bucket is **public**, with a 5 MB file limit and JPEG/PNG/WebP allowlist.
- `card_images_public_read` still permits public reads from that bucket.
- `card_images_insert_uploader` and `card_images_update_uploader` still exist and are restricted to one uploader UUID. They are not general user upload permissions, but they do remain in the live policy set.
- The `card-scans` bucket is private, has a 10 MB file limit, and permits JPEG/PNG/WebP/HEIC at the bucket level.
- Scan object policies constrain paths to the authenticated user's first folder.
- `scan_images` insert/update policies require the row's user_id to match auth.uid(), the storage path to begin with that user's UUID, and the referenced session to belong to that user.
- `scan_sessions` creation is constrained to a clean pending session.

The public reference bucket is a rights and distribution risk because the database's existing `card_images.license_status` values default to `unverified`. A public bucket bypasses the normal per-object read authorization for file delivery. Do not treat an unverified image as licensed merely because it is already stored or publicly reachable.

**No bucket visibility or image-row data was changed in this follow-up.** Making the bucket private immediately could break image rendering in the existing app, whose source has not yet been exported for dependency review. The correct migration is to identify which images have documented redistribution rights, move unverified assets behind private delivery, update the app to request authorized image URLs, and only then change bucket visibility. Keep the current state documented as a launch blocker rather than silently breaking the working app.

### Scanner function hardening

- `scan-card` is now deployed as version 2 with JWT verification still enabled.
- A conditional status update claims a session only if it is still pending or failed, preventing two simultaneous requests from processing the same session.
- The function rejects non-HTTPS inference URLs and disables HTTP redirects so the server-to-server secret is not sent through a redirected request.
- It accepts only JPEG, PNG, and WebP scan files and checks file signatures against the declared MIME type.
- The bucket also permits HEIC uploads, but the current inference function does not. The client should convert HEIC captures to JPEG before upload, or a deliberate HEIC decoding path must be added and tested before launch.
- End-to-end inference remains blocked until the exact model-compatible hosted inference service and secrets are configured.

### Advisor findings at 2026-11-30

The live advisor currently reports anonymous-access-policy warnings for collection_items, listings, profiles, scan_images, scan_sessions, and storage.objects, plus disabled leaked-password protection. These warnings are not evidence that every listed table is readable by unauthenticated visitors. The project appears to have anonymous sign-ins enabled, which causes anonymous Auth users to carry the authenticated database role. The owner policies must not be removed to silence the warning. Decide whether anonymous sessions are a product requirement; if not, disable anonymous sign-ins in Auth settings and re-run the advisor.

Leaked-password protection still requires enabling in Supabase Auth password security settings. No corresponding settings-management action is available through the connected project tools at this time.

This follow-up is an operational audit, not a penetration test. Test cross-user access with two real test accounts before launch.
