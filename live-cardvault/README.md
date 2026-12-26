# IridesMint live web app

This directory contains the recovered Vite + React web app used for the current IridesMint preview/production lineage. It is the deployed web product source; the separate Expo prototype at the repository root is not the same application.

## Core experience

- Catalog browsing across 16 database categories.
- Front/back card capture and gallery upload.
- Supabase-backed scan sessions processed asynchronously by the scan worker (SigLIP matching + OCR verification).
- Top candidate selection and manual lookup.
- Price estimates with source, currency, sale/market basis, grade, variant, freshness and unverified-data labels.
- Cloud-synced member collections.
- Explore, profiles, messaging and a marketplace beta foundation.

The marketplace supports listing/offer/deal workflows but **does not process IridesMint payments or fees**. It is not a full checkout, escrow or fulfilment system.

## Current backend snapshot (2026-12-25)

- 16 categories
- 1,780 sets
- 139,838 cards
- 264,995 card-image records
- 310,894 price observations across 44,262 distinct cards

These are live database counts at audit time, not a guarantee that every card in each category is covered or that every record is a completed sale.

### Pricing evidence caveat

All current price observations are marked unverified. Of 310,894 observations, 202 are typed as auctions, 68,021 as estimates, 43 as fixed-price records, and 242,628 have no sale-type value. The app must continue to label untyped records as recorded observations and must not call them verified completed sales. USD and EUR values remain separate.

### Image rights caveat

All 264,995 current card-image rows have `license_status = 'unverified'`, while the `card-images` storage bucket is public. Do not assume that an image is licensed for redistribution because it is stored or publicly accessible. Rights review and a safe image-delivery strategy are launch blockers. The current app builds public image URLs, so do not switch the bucket to private until the app has been updated and tested for authorized image delivery.

## Stack and data flow

- Client: React 19 + Vite 8, with Capacitor for native wrappers.
- Backend: Supabase Postgres, Auth, Storage, PostgREST and Edge Functions.
- Scanner: private `card-scans` uploads, scan session rows, asynchronous worker processing, OCR and catalog matching.
- Pricing: source observations and price lookup jobs; UI summarizes evidence rather than inventing a price.
- Collection: authenticated user-owned rows in Supabase.

## Configuration

Copy `.env.example` to `.env` for local development:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

The anon key is client-safe by design. Never place service-role keys, worker passwords, Stripe secrets or other server credentials in the client bundle or repository.

## Run locally

```bash
npm install
npm run dev
npm test
npm run build
npm run preview
```

## Scan worker

The worker source is in `worker/scan_worker.py`. Model weights, its Python environment and worker credentials are hosted outside this repository and must never be committed. Worker RPCs enforce a dedicated worker identity; do not weaken that check or grant worker functions to general users to resolve an authorization error.

## Deployment

The latest reviewed preview is a READY Vercel deployment from branch `iridesmint/lb0-everything`. A READY deployment confirms that Vercel built/deployed the commit; it does not prove end-to-end scanner, pricing, auth, collection or device behavior.

Production root-directory, domain and promotion settings must not be changed until a preview has passed the release gates in [the launch-readiness audit](../docs/LAUNCH_READINESS_2026-12-25.md). Keep the existing production deployment available as rollback.

## Rights and release policy

- Reference images must have documented display/redistribution rights before public launch.
- Card identification is not authentication, condition assessment or a grade guarantee.
- Estimates, market snapshots, asking prices and completed sales are different evidence types.
- Keep user scan images private by default and enforce ownership at both database and storage layers.
