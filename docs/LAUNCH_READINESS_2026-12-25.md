# IridesMint core launch readiness
Audit snapshot: 2026-12-25
Branch reviewed: `iridesmint/lb0-everything`
Latest reviewed application commit: `21264f3fb7adb1a1972c1e7bf4c29ab7b3ff029a`
Audit documentation/CI updates: branch `iridesmint/lb0-everything`, through `458b34fcc97f8241edcee22d4a6bec48397ec1c7`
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
- Billing is explicitly disabled (`enabled=false`, mode `disabled`); the 0039 scaffold is not a live paid checkout.
- Invite-only beta is enabled with a configured 15-member limit; beta-open and Season Zero flags are on.
- Marketplace currently has 1 active listing, 0 offers, 0 transactions and 0 reports. Treat transaction/payment operations as unproven.

Category coverage is uneven. The largest current catalog categories include Yu-Gi-Oh! (36,566 cards), Magic: The Gathering (33,149), Pokémon (19,909), Basketball (18,736), and DBS Masters (6,645). Several categories are much smaller. Counts show catalog presence, not validated recognition accuracy.

## Critical launch blockers

### 1. Image rights and delivery
All 264,995 `card_images` rows have `license_status = 'unverified'`. The `card-images` Storage bucket is public. No image record was marked rights-cleared in the audit query.

Do not assume public availability means redistribution permission. Before broad public launch, identify assets with documented rights, remove or replace unlicensed/unverified material from public delivery, and test the app's image rendering with an authorized delivery strategy. Do not simply make the bucket private without first updating and testing the app, because current image URLs use the public bucket.

### 2. Price evidence quality and coverage
- 44,262 of 139,838 catalog cards have at least one observation.
- All 310,894 observations currently have `is_verified = false`.
- 202 observations are explicitly typed as auctions; 68,021 are estimates; 43 are fixed-price records; 242,628 have no `sale_type` value and must be described as recorded observations, not completed sales.
- 39,812 observations are EUR and 271,082 are USD. Currency must remain explicit and never be blended.
- The `card_price_summary` table currently has zero rows; the live UI derives estimates from observation rows.

The current price UI code deliberately distinguishes auction, market/asking and untyped recorded evidence, marks unverified data, and avoids high-confidence labels without verification. Preserve that honesty. Do not market the 310k rows as 310k verified sales.

### 3. Scanner end-to-end validation
The Supabase Edge Functions `scan-card` and `cardsight-price-lookup` are ACTIVE with JWT verification. The scan worker code exists. The current database had 19 completed and 4 failed scan sessions in the observed table snapshot; this is not enough to establish production-grade accuracy or reliability.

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
- The Supabase advisor reports 57 authenticated-callable SECURITY DEFINER functions. Worker RPCs include an internal dedicated-worker identity check; advisor warnings alone do not prove those RPCs are exploitable. Review each exposed function's authorization and grants before launch.
- The advisor reports one mutable search_path function (`founder_admin_reason`), one duplicate cards trigram index, and multiple RLS init-plan performance warnings.
- Leaked-password protection was flagged in the prior security review and must be checked in current Auth settings.
- Vercel runtime error aggregation showed no errors in the most recent one-hour window. The connected plan does not retain the requested seven-day runtime logs, so this is not a seven-day clean bill of health.
- Latest preview deployment is READY. That confirms deployment/build readiness only, not successful end-to-end product behavior.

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
- Added a GitHub Actions workflow to install locked dependencies, run the live web app test suite, and build the production bundle. Its first run is in progress; results are not yet confirmed.

No application behavior or live data was changed. No production deployment, production promotion, data ingestion, embedding job, billing activation, payment charge, storage visibility change, or destructive database change was performed.
