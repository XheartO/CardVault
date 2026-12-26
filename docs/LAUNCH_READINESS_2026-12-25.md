# IridesMint core launch readiness
Audit snapshot: 2026-12-25
Branch reviewed: `iridesmint/lb0-everything`
Latest reviewed application commit: `467cfabfbfcd50b16dc9b5305b122499e73a9291`
Audit documentation updates: branch `iridesmint/lb0-everything`, through `b1c3762f5b67734a3c3514eaf0f9f7198f969dda`
Latest Vercel preview: `cardvault-ltd7void7-cardvault5.vercel.app` (READY; preview only)

## Launch strategy

The first public release does not require a complete historical universe of every card ever printed. It requires a reliable, honest core workflow for supported cards:
1. Capture front/back and submit a scan.
2. Return a correct catalog match or clearly say no confident match was found.
3. Show a defensible value with evidence type, currency, variant, grade, source and freshness.
4. Save the card to a persistent collection and retrieve it later.
5. Make catalog/category coverage visible and never imply unsupported cards are covered.

The catalog should keep expanding after launch. Marketplace payments are not part of this first core launch unless a separately audited, complete payment and fulfilment flow is built.

## Verified backend snapshot

Live Supabase project: `IridesMint` (`syhzclgjpckzkdousuel`), status `ACTIVE_HEALTHY`.

- 16 categories
- 1,780 sets
- 139,838 cards
- 264,995 card-image records
- 310,894 price observations across 44,262 distinct cards
- 95,229 price observations recorded in the last 30 days
- 27 Auth users at audit time
- All public-schema base tables inspected had RLS enabled.
- Scan worker and Cardsight price lookup Edge Functions are ACTIVE and require JWT verification.
- Current scanner worker is the separate Python/systemd service, not the `scan-card` Edge Function. The web client creates one photo URL per scan; paired front/back capture is not implemented. The active `scan-card` Edge Function is an alternate path not called by the current client.
- Existing scan history: 23 sessions (19 done, 4 failed); 9/19 completed scans were marked auto-accept, OCR verdicts were 4 agree, 12 unknown and 3 disagree. Mean visual similarity was 0.9028 and mean margin 0.0573. This sample is far too small to claim per-category accuracy.
- Existing completed sessions had null `completed_at` and `model_version`; migration `0043_scan_worker_telemetry.sql` now records completion time, model, OCR fields, match margin and worker failure reason for new scans.
- Billing is explicitly disabled (`enabled=false`, mode `disabled`); the 0039 scaffold is not a live paid checkout.
- Invite-only beta is enabled with a configured 15-member limit; beta-open and Season Zero flags are on.
- Marketplace currently has 1 active listing, 0 offers, 0 transactions and 0 reports. Treat transaction/payment operations as unproven.

Category coverage is uneven. The largest current catalog categories include Yu-Gi-Oh! (36,566 cards), Magic: The Gathering (33,149), Pokémon (19,909), Basketball (18,736), and DBS Masters (6,645). Several categories are much smaller. Counts show catalog presence, not validated recognition accuracy.

## Critical launch blockers

### 1. Image rights and delivery
All 264,995 `card_images` rows have `license_status = 'unverified'`. Their `license` field is explicit for 261,316 records: 186,650 say `PoC reference - third-party image, not licensed for production`, and 74,666 say `PoC reference - third-party image, evaluation only, not licensed for production`; 3,679 have no license value. Only 42,761 rows have an attribution URL; 222,234 do not. The `card-images` Storage bucket is public.

Sources include third-party marketplaces, grading/certification pages, card databases and image APIs. Do not assume API access, a downloadable image URL, or a public bucket grants commercial redistribution rights. For example, YGOPRODeck instructs API users to download and host images themselves, but that instruction is not itself an image copyright license; TCGdex documents asset delivery, not a blanket commercial license for underlying card artwork. TCGplayer's API terms restrict use of its content in competing products absent prior written consent. Confirm every provider's actual rights and the underlying publisher/artist rights before production. See [YGOPRODeck image guidance](https://ygoprodeck.com/api-guide/), [TCGdex asset documentation](https://tcgdex.dev/assets), and [TCGplayer API terms](https://help.tcgplayer.com/hc/en-us/articles/360061115874-TCGplayer-API-Terms-Conditions).

Before broad public launch, build a rights-cleared inventory, remove or replace unlicensed/unverified material from public delivery, and test image rendering with an authorized delivery strategy. Do not simply make the bucket private without first updating and testing the app, because current image URLs use the public bucket.

### 2. Price evidence quality and coverage
- 44,262 of 139,838 catalog cards have at least one observation.
- All 310,894 observations currently have `is_verified = false`.
- The `card_price_summary` table currently has zero rows; the live UI derives estimates from observation rows.
- Price lookup queue snapshot: 4 done, 5 failed, 3 no-source jobs. The Cardsight usage counter showed 4 provider calls for the month; no paid plan or billing activation was performed.
- 202 observations are explicitly typed as auctions; 68,021 are estimates; 43 are fixed-price records; 242,628 have no `sale_type` value and must be described as recorded observations, not completed sales.
- 39,812 observations are EUR and 271,082 are USD. Currency must remain explicit and never be blended.
- The `card_price_summary` table currently has zero rows; the live UI derives estimates from observation rows.

The current price UI code deliberately distinguishes auction, market/asking and untyped recorded evidence, marks unverified data, and avoids high-confidence labels without verification. Preserve that honesty. Do not market the 310k rows as 310k verified sales.

### 3. Scanner end-to-end validation
The Supabase Edge Functions `scan-card` and `cardsight-price-lookup` are ACTIVE with JWT verification. The current client uses the separate Python/systemd scan worker, which is not directly observable through the connected hosting tools. The current database has 19 completed and 4 failed scan sessions; only 9 of 19 were auto-accepted, and OCR was unknown on 12. This is not enough to establish production-grade accuracy or reliability. The current client submits one image per scan, not a paired front/back set.

Required before public release:
- Test front/back capture on real iOS and Android devices.
- Test supported image formats, upload failures, retries, stale jobs and worker downtime.
- Measure top-1/top-3 accuracy per category and per era using a held-out, rights-cleared evaluation set.
- Verify OCR number/name tie-breaks, duplicate variants and low-confidence/no-match behavior.
- Confirm deletion of scan images and retention policy.
- Confirm worker credentials and RPC access are isolated to the dedicated worker identity.

### 4. Marketplace scope
Marketplace listings, offers, transaction state, messaging and moderation foundations exist. The app explicitly states that IridesMint does not process payments or fees. Treat it as a limited, non-payment beta feature only. Do not represent it as a fully operational checkout/escrow marketplace.

### 5. Auth, privacy and operational assurance
- RLS is enabled on all public base tables checked, but policy-level two-account isolation tests still need to be run.
- The Supabase advisor currently reports 56 authenticated-callable SECURITY DEFINER functions. The core scan/price worker RPCs enforce a dedicated worker identity; founder-admin RPCs call the founder identity guard; marketplace RPCs require a signed-in member and validate deal participants. These are intentional server-side boundaries, but the full exposed-function inventory still needs review before public launch.
- The advisor's anonymous SECURITY DEFINER warning was removed by revoking direct EXECUTE on the trigger-only `listing_photos_require_storage_object()` function. No public-schema SECURITY DEFINER function is currently executable by `anon`.
- Applied migration `launch_query_hardening`: wrapped eight RLS identity checks in scalar subqueries, set a fixed empty search path on `founder_admin_reason`, and removed the exact duplicate trigram index. Supabase now reports zero performance warnings.
- Applied `lock_trigger_function_rpc`: the trigger-only listing-photo validator is no longer directly executable by anon/authenticated clients.
- Applied `profiles_column_privileges`: ordinary clients can read/update only collector-facing profile fields; internal moderation/admission fields are not directly selectable or editable. Column-privilege checks confirmed the restriction.
- Applied `scan_worker_telemetry`: new scans persist completion/model/OCR/margin/error metadata.
- Applied `schedule_scan_photo_retention`: active hourly pg_cron job deletes private `card-scans` objects older than 90 days, unlinks session/image rows, and records a purge log. The function is not executable by anon/authenticated clients. Current expired-object count is zero; a manual no-op test returned zero deleted.
- No critical security issues are currently reported. The advisor still flags guest/anonymous-access policies; these need to remain row-scoped because the product supports anonymous-auth users, and they must be tested with separate accounts.
- Leaked-password protection is currently disabled. I could not change this Auth dashboard setting through the connected project tools; enable it in Supabase Dashboard → Authentication → Settings → Password Security before public launch.
- The privacy page's 90-day scan-photo retention promise is now backed by an active hourly cleanup job; existing expired object count is currently zero.
- Vercel runtime error aggregation showed no errors in the most recent one-hour window. The connected plan does not retain the requested seven-day runtime logs, so this is not a seven-day clean bill of health.
- Latest preview deployment is READY. That confirms deployment/build readiness only, not successful end-to-end product behavior.
- New GitHub Actions workflow generated native assets, ran all 270 live-web tests (270 passed, 0 failed), and completed the Vite production build successfully on the profile-permission revision. The subsequent legal-copy revision also passed the same workflow.

## Source-of-truth warning

The root `README.md` describes the Expo prototype as the current app and says matching/cloud sync are not connected. The deployed Vite/React app is in `live-cardvault/`. Keep this distinction explicit until the repository is consolidated. Do not change Vercel root directory or production deployment settings as part of this audit.

## Release gates

- [ ] Rights-cleared image inventory and safe public image delivery
- [ ] Per-category scanner evaluation with documented acceptance thresholds
- [ ] Device-level front/back scan and failure-path tests
- [ ] Price provenance, sale-type, variant, grade, currency and freshness QA
- [ ] Two-account RLS and storage isolation tests
- [ ] Auth security settings and account recovery verification
- [ ] Fresh install, build, automated test suite and mobile smoke tests
- [ ] Monitoring, backups, restore drill, incident and support procedures
- [ ] Privacy, terms, retention, image/data licensing and accessibility review
- [ ] Public launch checklist signed off; marketplace payment features remain disabled/not advertised as live

## Changes made during this audit

- Corrected the root and live-app READMEs so they distinguish the deployed Vite/React app from the separate Expo prototype and describe current launch caveats.
- Added a dated evidence-based launch-readiness audit.
- Added a GitHub Actions workflow that generates native assets, installs locked dependencies, runs the live web app test suite and builds the production bundle. Verified results: both the profile-permission and legal-copy revisions passed all 270/270 live-web tests and completed the production Vite build.
- Added a checked-in IridesMint icon source and fixed the native asset generator to use it and generate correctly scaled iOS splash variants.
- Applied five reviewed Supabase migrations: `launch_query_hardening`, `lock_trigger_function_rpc`, `profiles_column_privileges`, `scan_worker_telemetry`, and `schedule_scan_photo_retention`; verified the relevant advisors, grants, and cron schedule after application.

No catalog ingestion, embeddings, billing activation, payment charge, storage visibility change, production promotion or destructive data change was performed. No production deployment, production promotion, data ingestion, embedding job, billing activation, payment charge, storage visibility change, or destructive database change was performed.
