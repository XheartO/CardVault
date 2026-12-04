# CardVault account and collection sync

## What this branch adds

- Supabase Auth email/password sign-in and account creation on the Profile tab.
- Persistent Supabase sessions using React Native AsyncStorage.
- Catalog search in the Collection form.
- Catalog-matched cards can be added to `collection_items` and are loaded/deleted under the signed-in user's RLS policies.
- Freeform entries remain local. Existing local entries are not silently uploaded or discarded.

## Required public app configuration

Set these build-time variables in the app environment:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY` (or the project's publishable key if configured for this client)

Never place a Supabase service-role key in an Expo/React Native app or any `EXPO_PUBLIC_*` variable.

Supabase Auth must have email/password sign-in enabled. If email confirmation is enabled, the user must confirm the email before signing in.

## Current limitations

- Cloud sync currently stores catalog card identity, grade, and the existing collection row fields. The current `collection_items` schema has no estimated-market-value field, so an estimated value entered in the form is not synced for cloud-backed entries.
- Freeform/manual cards without a selected catalog match stay on the device.
- Existing local entries are not automatically migrated. This avoids guessing which catalog record they represent.
- Variants are not yet selectable in the Collection UI.
- This does not activate marketplace listings, checkout, pricing, or scanner inference.

## Manual end-to-end acceptance test

Run on a real Android device and a web build after configuring the public environment variables:

1. Create a new account from Profile.
2. Complete email confirmation if required, then sign in.
3. Open Collection and search for a known catalog card (for example, a Michael Jordan card from 1986 Fleer).
4. Select the exact card and save it.
5. Confirm it appears in the signed-in collection.
6. Close/reopen the app or sign out and back in; confirm the card reloads.
7. Remove the card and confirm it disappears after reloading.
8. Sign out and confirm local freeform entries remain on the device.

Also verify that one user cannot read, update, or delete another user's collection rows. Do not use real customer data for the first test.

This branch has not yet passed a device-level acceptance test. It must remain a preview until the checks above are completed.

## CI

GitHub Actions runs the TypeScript check for app/source changes. A green CI run is required before this branch is considered ready to merge.
