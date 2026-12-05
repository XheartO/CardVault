# CardVault — live web app (recovered)

This directory holds the recovered source of the live CardVault web app
(Vite + React), deployed at https://1-black-five-76.vercel.app.

Recovered Dec 3, 2026 from the original build workspace. It is the primary
product and source of truth going forward. The Expo + React Native app on
`main` is preserved untouched — this directory lives alongside it and does
not replace it.

## What this app does

Point your phone at a trading card and know what it is and what it's worth:
live camera scanning with SigLIP image matching + OCR verification, a
Supabase-backed catalog (144 sets, 31,432 cards), recorded sale prices,
and a cloud-synced collection. Also includes an Explore tab (browse by
grade, brand, and rookies) and manual card lookup.

## Structure

- `index.html` — app entry
- `src/main.jsx` — React entry point
- `src/App.jsx` — home, search, sets, navigation
- `src/CardDetail.jsx` — card detail, prices, recent sales, save to collection
- `src/ExploreView.jsx` — Browse By Grade / Brands / Rookie Cards
- `src/ScanView.jsx` — live camera capture, gallery upload, scan results
- `src/supabase.js` — the whole data layer (see below)
- `src/styles.css` — styles
- `package.json` / `package-lock.json` — React 19, Vite 8
- `vercel.json` — build config for this directory (see Deployment)
- `migrations/` — SQL applied to the live Supabase project, in order
  (`phase1-profiles.sql`, then the dated `2026-12-04-*` files). These are
  the record of the live database state; there is still no full schema
  dump in this repository.
- `worker/` — the scan worker (see Scan worker below). `scan_worker.py`
  is the live service code; `scan_worker.py.bak-20261204` is the
  pre-lockdown version (rollback only); `match_cards_before_fast.sql`
  is the pre-HNSW `match_cards` definition (rollback only).
- `systemd/` — the worker's systemd unit + the idempotent
  `ensure-worker.sh` reinstall script (see Scan worker below).

## How the data layer works

There is no `@supabase/supabase-js` dependency. `src/supabase.js` talks to
Supabase with raw `fetch` against its REST endpoints:

- **Auth:** anonymous sign-in (`POST /auth/v1/signup`), session stored in
  localStorage, refreshed via the token endpoint. No passwords.
- **Reads/writes:** PostgREST (`/rest/v1/...`) with the anon key + the
  user's JWT. Tables used: `sets`, `cards`, `card_images`,
  `price_observations`, `collection_items`, `scan_sessions`.
- **Images:** reference photos from the public `card-images` bucket.
- **Scanning:** the app uploads the photo to the private `card-scans`
  bucket, inserts a `scan_sessions` row, and polls until the scan worker
  fills in the match candidates and OCR result. Matching itself does not
  run in the browser.

## Configuration

Copy `.env.example` to `.env` for local development:

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase anon key (client-safe by design)

Never commit real values. In Vercel, set both in the project dashboard
(Settings -> Environment Variables).

## Run it

```bash
npm install
npm run dev      # local dev server on port 5173
npm run build    # production build into dist/
npm run preview  # serve the production build on port 4173
```

## External services this app depends on (not in this repo)

- **Supabase project** — the catalog, prices, RLS policies, RPCs
  (`identify_card`, `match_cards`, the scan-worker RPCs), and both storage
  buckets live in Supabase. Applied migrations are recorded in
  `migrations/` in this directory; there is still no full schema dump
  in this repository.
- **Scan worker** — the async matching + OCR service (SigLIP embeddings,
  RapidOCR) runs as a systemd service on a VM, not in this app and not on
  Vercel. Without it, scanning uploads a photo but never returns a match.
  Its code lives in `worker/` in this directory; the model weights
  (776 MB), the Python environment, and the worker's `.env` live outside
  this repository and must never be committed (see Scan worker below).
- **Reference images** are evaluation photos, not licensed for a
  production launch.

## What was deliberately left out of this recovery

- `dist/` — build output; rebuild with `npm run build`.
- `node_modules/` — reinstall with `npm install` (versions pinned by
  `package-lock.json`).
- `.env` values — see Configuration above.
- The scan worker's model weights (776 MB), Python environment, and its
  `.env` (which holds the worker user's password) — see Scan worker below.

## Scan worker

Added to this directory Dec 4, 2026. The worker watches
`scan_sessions` for pending rows, embeds the photo with the local SigLIP
model, calls `match_cards`, runs OCR verification, and writes the result
back through the scan-queue RPCs.

- **Code:** `worker/scan_worker.py`. It reads `SUPABASE_URL`,
  `SUPABASE_ANON_KEY`, `WORKER_EMAIL`, `WORKER_PASSWORD` from
  `worker/.env` (which is never committed — see `.gitignore`).
- **Service:** `systemd/cardvault-scan-worker.service` (paths in the
  unit are absolute to the VM it runs on) + `systemd/ensure-worker.sh`
  (idempotent reinstall; a watchdog calls it every 10 minutes because
  `/etc/systemd/system/` is wiped on VM replacement).
- **Lockdown (Dec 4, 2026):** the worker signs in as its own dedicated
  user and is the ONLY caller of `claim_next_scan`, `complete_scan`,
  `fail_scan`, `requeue_stale_scans` (enforced in-DB by
  `assert_scan_worker()`). **Never re-grant those four functions to
  `anon`** — that reopens the hole the lockdown closed. If the worker
  errors with 42501, fix its sign-in, never an anon grant. Break-glass
  rollback is `migrations/2026-12-04-scan-worker-step4-rollback.sql`
  (reopens the hole; temporary only).
- **`match_cards` (Dec 4, 2026):** rewritten to the HNSW-index shape
  (`ORDER BY embedding <=> p_embedding LIMIT 3`). The old exact-scan
  shape took ~5.5s at full catalog scope and exceeded the API statement
  timeout, so no live scan could finish. The old definition is kept at
  `worker/match_cards_before_fast.sql`.
- **Not in this repo, ever:** the 776 MB model weights, the Python
  virtualenv, and `worker/.env`.

## Deployment

The live production deployment was made by uploading a prebuilt `dist/`
with the Vercel CLI; GitHub auto-deploy is currently disabled on the
project. This directory's `vercel.json` (`npm run build` -> `dist/`) only
takes effect if the Vercel project's Root Directory is set to
`live-cardvault/` — that is a future settings change, not part of this
recovery. Do not enable automatic deployments until a preview build from
this branch has been verified end to end (home, search, card detail,
Explore, anonymous sign-in, scan) and the current production deployment
is kept as the rollback target.

## Known deltas vs. the original Muse artifact app

Collection bulk/select mode is restored as select + remove. Holder has its
own private column, `collection_items.holder`; older "Holder: ..." notes are
split into the field when the item is edited and saved. Everything in the
live deployment is present here.
