# CardVault

**The world's trading card ecosystem.**

CardVault is a cross-platform home for trading-card discovery, identification, collections, market intelligence, and peer-to-peer trading.

> Product principle: identify the card accurately, explain uncertainty honestly, and never confuse image matching with authentication or grading.

## Current app status

The shared Expo app is now in this repository. It includes:
- A premium dark / gold mobile-first interface with Home, Scan, Collection, Marketplace, and Profile tabs.
- Live front/back camera capture with a two-sided review flow.
- A persistent on-device collection where collectors can add, categorize, search, value, and remove cards.
- Supabase client wiring prepared for authenticated cloud features.

The camera currently captures and reviews photos locally. Automated card matching, authenticated upload, cloud collection sync, sign-in, and marketplace transactions are not yet enabled. Do not present placeholders as live services.

The earlier usable CardVault implementation still lives in a separate workspace and has not been imported. Preserve it until its source can be exported, reviewed, and compared for feature parity.

## Open a browser preview from a phone

1. Open this repository in GitHub and choose **Code → Codespaces → Create codespace on main**.
2. Wait for the workspace setup to finish.
3. Open the integrated terminal and run:

   ```bash
   npm run web -- --host lan
   ```

4. Open the forwarded port **8081** when GitHub offers the CardVault preview.

Codespaces availability and included usage depend on the GitHub account. This workflow does not require PowerShell or installing Node.js on your phone.

## Run checks

```bash
npm install
npx expo install --check
npm run typecheck
npx expo export --platform web
```

## Architecture and handoff

- [Architecture](docs/ARCHITECTURE.md)
- [Scanner pipeline](docs/SCANNER.md)
- [Pricing and image rights](docs/DATA_AND_RIGHTS.md)
- [December 5 app handoff](docs/DECEMBER_5_HANDOFF.md)
- [Security rules](SECURITY.md)

## Planned stack

- **Client:** Expo + React Native, with web support.
- **Backend:** Supabase (Postgres, Auth, Storage, Edge Functions, pgvector).
- **Visual recognition:** SigLIP image embeddings, with OCR and catalog metadata as independent signals.
- **Source control:** this private GitHub repository.

## Non-negotiable safeguards

1. Never commit API keys, service-role keys, access tokens, environment files, private user data, or private storage objects.
2. Never run destructive database changes without reviewing the migration and confirming backups/rollback.
3. Card identification is not authentication, condition assessment, or a grade guarantee.
4. Display market values only when source, sale status, currency, date, grade, and variant are sufficiently trustworthy.
5. Keep user-uploaded scan images private by default.
6. Keep local-only collection data clearly distinguished from cloud-synced account data.

## Development workflow

- Keep changes focused and documented.
- Use branches and pull requests for substantial changes.
- Record schema changes as reviewed Supabase migrations.
- Keep Supabase as the authoritative live data store unless a deliberate architecture decision changes that.
- Do not put model weights or large datasets in Git. Use an approved artifact/model store.
