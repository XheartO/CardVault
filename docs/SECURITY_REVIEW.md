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
