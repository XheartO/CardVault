# CardVault app foundation

**Status:** Shared Expo implementation is active in this repository. This is a new implementation, not an import of Muse's private app.

## Stack

- Expo SDK 58 + React Native 0.88 + TypeScript.
- Expo Router for shared Android, iOS, and web routes.
- Expo Camera for device camera capture.
- AsyncStorage for the initial on-device collection.
- Existing Supabase project remains the backend and cloud data source of truth.
- Premium dark interface with champagne/gold accents.

## Current routes and working scope

- **Home:** CardVault dashboard and navigation entry point.
- **Scan:** Requests camera permission, opens the camera, captures front and back images, supports retakes, and displays a two-sided review.
- **Collection:** Add, categorize, search, value, and remove cards. Data persists locally on the device.
- **Marketplace:** Product foundation only. Live listings, offers, checkout, payments, and seller protections are not connected.
- **Profile:** Product foundation only. Supabase sign-in, account sync, and privacy settings are not connected.

The scanner currently captures and reviews photos locally. It does not yet upload images or return card matches. The secure Supabase scan Edge Function exists separately, but the inference host and client configuration are not yet connected. Card identification must never be described as authentication or grading.

Local collection records are device-only and are not cloud-synced or backed up. The app must clearly distinguish local records from future account-synced records.

## Phone-first browser preview

A GitHub Codespaces development container is included:

1. Open the private repository.
2. Choose **Code → Codespaces → Create codespace on main**.
3. Wait for dependency installation to finish.
4. In the integrated terminal, run `npm run web -- --host lan`.
5. Open the forwarded port **8081**.

Codespaces availability and included usage depend on the user's GitHub plan and remaining quota. No local PowerShell or Node installation on the phone is required.

## Local development

1. Use Node.js 22.13+.
2. Copy `.env.example` to `.env`.
3. Set the Supabase project URL and publishable/anon key. Never use a service-role key in the app.
4. Install dependencies with `npm install`.
5. Run `npm run typecheck`, `npx expo install --check`, and `npx expo export --platform web`.
6. Start with `npm run start` or `npm run web`.

## Collaboration

This GitHub repository is the shared code home. Each collaborator still needs their own authorized access to this repository. Connecting ChatGPT to GitHub does not automatically grant Muse or Grok access. Do not share GitHub tokens in chat; invite collaborators through GitHub's repository access controls or have them connect their own GitHub integration.

## Next engineering gates

1. Get the Codespaces browser preview running and verify on Android.
2. Generate and commit a lockfile from a real install.
3. Add Supabase Auth and protected routes.
4. Connect the existing catalog and collection schema with ownership-safe RLS.
5. Upload front/back captures to private storage and connect the scan Edge Function.
6. Host and validate the matching model/inference service on held-out cards.
7. Build marketplace listings, offers, checkout, seller verification, and dispute evidence workflows.
8. Add tests, CI, and release builds.

Do not treat this implementation as a replacement for the existing Muse app until feature parity and data wiring have been verified.
