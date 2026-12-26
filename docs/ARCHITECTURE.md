# IridesMint architecture

## Product shape

IridesMint is a trading-card scanner, identifier, price-intelligence and collection platform. The catalog is designed to expand continuously after the core product launches; the first release does not require every card ever printed.

The core product workflow is:
1. Capture a card image.
2. Match it to a canonical catalog record or return an honest no-match/alternatives state.
3. Show price evidence with source, sale type, date, currency, grade and variant.
4. Save the identified card to a private, cloud-synced collection.

Marketplace payments and fulfilment are a separate milestone. The current app has listing/offer foundations, but no IridesMint payment processing or escrow.

## Actual app and deployment

The repository contains two codebases:
- `live-cardvault/`: the deployed Vite + React web app (React 19, Vite 8, Capacitor wrappers).
- Root Expo + React Native prototype: separate and not the deployed web app.

The active working branch is `iridesmint/lb0-everything`; its Vercel deployment is a preview. Production promotion and project-root changes are not part of this audit.

## Current scanner path

The current web client:
- Captures or selects one image per scan session.
- Downscales it to JPEG.
- Uploads it to the private `card-scans` bucket under the signed-in user's folder.
- Creates a `scan_sessions` row with a short-lived signed `photo_url`.
- Polls the row until the worker marks it done or failed.

The actual scanner worker is `worker/scan_worker.py`, run as a systemd service outside Vercel:
- Signs in as a dedicated worker account.
- Claims pending sessions through `claim_next_scan`.
- Downloads only signed links belonging to that session's user/folder.
- Embeds the single photo with local SigLIP ViT-B-16 (768 dimensions).
- Searches all catalog sets with `match_cards`.
- Runs RapidOCR and checks the printed card number against the top candidate.
- Returns top-three candidates and an auto-accept decision; low-confidence/tied/disagree cases are left for the collector to choose.
- Completes/fails through worker-only RPCs.

The scan UI says “front or back”, but the current flow accepts **one side per scan**. It does not capture and jointly process a paired front/back set. The embedding and OCR both operate on the same uploaded image. Paired-side capture and back-side OCR are a core scanner gap before claiming full front/back identification.

Migration `0043_scan_worker_telemetry.sql` now persists completion time, model version, OCR fields, match margin, and failure reason for new scans. Older rows remain without completion metadata; they were not backfilled with invented timestamps.

### Alternate scan endpoint

The Supabase `scan-card` Edge Function is also ACTIVE and JWT-verified, but the current client code does not call it. It expects a separate `scan_images` front-image path and `CARDVAULT_INFERENCE_URL` / `CARDVAULT_INFERENCE_SECRET` secrets. Treat it as an alternate/legacy path until all callers are verified; do not confuse it with the current systemd worker flow or disable it blindly.

## Pricing path

The `cardsight-price-lookup` Edge Function is ACTIVE and JWT-verified. It:
- Verifies the caller and job ownership.
- Enforces invite-only beta admission.
- Reserves API usage before external calls and fails closed if the quota counter is unavailable.
- Uses the server-side CardSight API key.
- Matches catalog card, set, grade and variant before caching observations.
- Keeps auction results separate from fixed asking prices and does not mark imported observations independently verified.

The UI derives a median/range from same-currency observations, preserves grade/variant boundaries, labels evidence type and freshness, and marks unverified data. No universal price is guaranteed.

## Database and storage

Supabase is the source of truth for:
- Categories, sets, cards, variants, images and price observations
- Auth, profiles and cloud collections
- Scan sessions and price lookup jobs
- Marketplace listings, offers, transactions, reports and messages
- Progression and beta admission

Storage buckets:
- `card-scans`: private, user-folder scoped; hourly retention job deletes objects after 90 days.
- `avatars`: public profile media.
- `listing-photos`: public listing media.
- `card-images`: public reference images; all current image records are rights-unverified, so public redistribution is a launch blocker.

Profile column grants now expose collector-facing fields only. Internal moderation/admission fields are not directly selectable or editable by ordinary clients. RLS remains enabled on public tables.

## Marketplace and billing

Listings, offers, transaction-state scaffolding, messaging and moderation exist. Current operational snapshot: one active listing, zero offers, zero transactions. Billing is disabled; no payment provider checkout, escrow, refunds or fulfilment flow is live. Do not advertise a completed marketplace checkout.

## Operational safeguards

- The scan-photo purge runs hourly through pg_cron; the purge function is not executable by anon/authenticated clients.
- The price-history snapshot runs daily.
- Supabase currently reports no performance warnings and no critical security issues after audit migrations.
- Leaked-password protection remains disabled in Auth settings and must be enabled manually in the Supabase Dashboard before public launch.
- The scanner worker host's live systemd status cannot be inspected through the connected project tools. Recent scan sessions show activity, but device-level end-to-end reliability still needs verification.

## Architecture rules

1. Keep Supabase as the live source of truth.
2. Keep user scan images private and enforce user-folder ownership.
3. Keep model inference outside Postgres.
4. Match inference preprocessing/model/dimensions to catalog embeddings.
5. Treat identification as visual matching, not authentication or grading.
6. Preserve price provenance, currency, sale type, grade, variant and freshness.
7. Keep billing and payment state server-authoritative.
8. Do not claim category-wide accuracy without measured, held-out tests.
