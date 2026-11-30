# CardVault

**The world's trading card ecosystem.**

CardVault is a cross-platform app foundation for trading-card discovery, identification, collections, market intelligence, and peer-to-peer trading.

## Current app

The Expo + React Native app lives in this repository.

- **Home:** branded collector dashboard.
- **Scanner:** live camera preview, front/back capture, retake, and photo review. Matching and secure upload are not connected yet.
- **Collection:** add cards manually, categorize them, record grade and estimated value, search, remove, and persist on this device.
- **Marketplace:** product foundation only. Listings and checkout are not live.
- **Profile:** account foundation only. Sign-in and cloud sync are not live.

This is an early usable prototype, not a production marketplace. Local collection data currently stays on the device and is not synced to Supabase.

## Run locally

Requirements: Node.js 22.13+ and npm.

```bash
npm install
npx expo start
```

For browser preview:

```bash
npx expo start --web
```

For Android/iOS development, install Expo Go and scan the QR code shown by Expo. Native camera behavior should be tested on a real device.

## Stack

- **Client:** Expo + React Native + Expo Router
- **Backend foundation:** Supabase (Postgres, Auth, Storage, Edge Functions, pgvector)
- **Visual recognition direction:** SigLIP image embeddings with OCR and catalog metadata as independent signals
- **Source control:** private GitHub repository

## Product safeguards

1. Never commit API keys, service-role keys, access tokens, environment files, private user data, or private storage objects.
2. Never run destructive database changes without reviewing the migration and confirming backups/rollback.
3. Card identification is not authentication, condition assessment, or a grade guarantee.
4. Display market values only when source, sale status, currency, date, grade, and variant are sufficiently trustworthy.
5. Keep user-uploaded scan images private by default.

## Project documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Scanner pipeline](docs/SCANNER.md)
- [Pricing and image rights](docs/DATA_AND_RIGHTS.md)
- [December 5 app handoff](docs/DECEMBER_5_HANDOFF.md)
- [Security rules](SECURITY.md)

## Development workflow

- Keep changes focused and documented.
- Use branches and pull requests for substantial changes.
- Record schema changes as reviewed Supabase migrations.
- Keep Supabase as the authoritative live data store unless a deliberate architecture decision changes that.
- Do not put model weights or large datasets in Git. Use an approved artifact/model store.
