# CardVault app foundation

**Status:** Initial cross-platform app shell committed. This is a new shared implementation, not an import of Muse's private app.

## Stack

- Expo SDK 58 + React Native 0.88 + TypeScript.
- Expo Router for shared Android, iOS, and web routes.
- Existing Supabase project remains the backend and data source of truth.
- Premium dark interface with champagne/gold accents.

## Current routes

- Home dashboard
- Scanner placeholder
- Collection placeholder
- Marketplace placeholder
- Profile placeholder

These are UI foundations only. The screens do not yet claim live scanner, collection, listing, payment, or authentication functionality. Expo Router's required SDK 58 peer packages are included, and a GitHub Actions workflow now checks Expo dependency compatibility and TypeScript on pushes and pull requests.

## Local development

1. Install Node.js 22.13+ (or a newer supported LTS version).
2. Copy `.env.example` to `.env`.
3. Set the Supabase project URL and publishable/anon key. Never use a service-role key in the app.
4. Install dependencies with `npm install`.
5. Start with `npm run start`; use Expo Go to preview on a phone, or `npm run web` for browser preview.

The current Expo documentation recommends SDK 58 and Expo Router for universal Android, iOS, and web apps. See https://docs.expo.dev/versions/latest/ and https://docs.expo.dev/router/introduction/.

## Collaboration

This GitHub repository is the shared code home. Each collaborator still needs their own authorized access to this repository. Connecting ChatGPT to GitHub does not automatically grant Muse or Grok access. Do not share GitHub tokens in chat; invite collaborators through GitHub's repository access controls or have them connect their own GitHub integration.

## Next engineering gates

1. Generate and commit a lockfile from a real install.
2. Run TypeScript and Expo dependency validation.
3. Configure a browser preview deployment.
4. Add Supabase Auth and protected routes.
5. Connect existing schema to collection and catalog screens.
6. Integrate camera capture and scanner Edge Function after hosted inference is validated.
7. Add tests, CI and release builds.

Do not treat this scaffold as a replacement for the existing Muse artifact until feature parity and data wiring have been verified.
