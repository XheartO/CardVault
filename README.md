# CardVault

**The world's trading card ecosystem.**

CardVault is being developed as a cross-platform home for trading-card discovery, identification, collections, market intelligence, and peer-to-peer trading.

> Product principle: identify the card accurately, explain uncertainty honestly, and never confuse image matching with authentication or grading.

## Project status

This repository is the shared source-control foundation. The existing usable CardVault app currently lives in a separate workspace and has **not yet been exported here**. Do not assume this repository contains the app implementation until that source is imported and reviewed.

- [Architecture](docs/ARCHITECTURE.md)
- [Scanner pipeline](docs/SCANNER.md)
- [Pricing and image rights](docs/DATA_AND_RIGHTS.md)
- [December 5 app handoff](docs/DECEMBER_5_HANDOFF.md)
- [Security rules](SECURITY.md)

## Planned stack

- **Client:** Expo + React Native, with web support where practical.
- **Backend:** Supabase (Postgres, Auth, Storage, Edge Functions, pgvector).
- **Visual recognition:** SigLIP image embeddings, with OCR and catalog metadata as independent signals.
- **Source control:** this private GitHub repository.

The final client stack must be confirmed against the exported app before any migration or rewrite. Preserve the working product; avoid rebuilding it unnecessarily.

## Non-negotiable safeguards

1. Never commit API keys, service-role keys, access tokens, environment files, private user data, or private storage objects.
2. Never run destructive database changes without reviewing the migration and confirming backups/rollback.
3. Card identification is not authentication, condition assessment, or a grade guarantee.
4. Display market values only when source, sale status, currency, date, grade, and variant are sufficiently trustworthy.
5. Keep user-uploaded scan images private by default.

## Development workflow

- Keep changes focused and documented.
- Use branches and pull requests for substantial changes.
- Record schema changes as reviewed Supabase migrations.
- Keep Supabase as the authoritative live data store unless a deliberate architecture decision changes that.
- Do not put model weights or large datasets in Git. Use an approved artifact/model store.
