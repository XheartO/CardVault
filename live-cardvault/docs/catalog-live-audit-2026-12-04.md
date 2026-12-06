# CardVault live catalog and readiness audit

Audit date: 2026-12-04. Source: read-only queries against Supabase project `syhzclgjpckzkdousuel` plus repository source review. This is a point-in-time operational audit, not a rights clearance, valuation certification, or end-to-end acceptance test.

## Live catalog

- 31,432 cards across 144 sets and 12 categories.
- 18,154 cards have a front-image record (57.8%); 13,278 have no front image.
- All 18,154 front-image records are `unverified`; 0 currently meet the database's accepted rights-cleared statuses.
- 8,875 cards have price observations; 187,875 observations exist.
- All 187,875 price observations are unverified.
- 185,001 price observations have neither `source_record_id` nor `source_url`.
- 1,081 cards have no linked subject.
- 0 cards are missing a set or card number.
- `card_variants`: 0 rows. `set_parallels`: 0 rows.

## Category coverage

| Category | Sets | Cards | Front image | Missing front | Cards with price rows |
|---|---:|---:|---:|---:|---:|
| Basketball | 68 | 18,736 | 13,872 | 4,864 | 3,010 |
| Hockey | 17 | 4,033 | 2,089 | 1,944 | 2,839 |
| Flesh and Blood | 10 | 2,288 | 0 | 2,288 | 0 |
| Pokémon | 11 | 1,059 | 704 | 355 | 848 |
| Football | 8 | 1,046 | 0 | 1,046 | 0 |
| Magic: The Gathering | 3 | 899 | 597 | 302 | 896 |
| Disney Lorcana | 4 | 819 | 408 | 411 | 408 |
| Digimon | 12 | 774 | 48 | 726 | 0 |
| Baseball | 2 | 731 | 0 | 731 | 0 |
| One Piece | 6 | 722 | 121 | 601 | 722 |
| Soccer | 2 | 199 | 189 | 10 | 26 |
| Yu-Gi-Oh! | 1 | 126 | 126 | 0 | 126 |
| **Total** | **144** | **31,432** | **18,154** | **13,278** | **8,875** |

A row in the image or price table does not establish permission to display an image or trust a price. Public URLs are not licences.

## Image intake and backlog

The existing read-only backlog query is intended to be run after each Muse catalog batch. It discovers newly added cards on its next run and separates cards with no front image from cards whose images still need rights review.

This is not yet an automatic Muse event integration. The current repo workflow is a documented repeatable process plus an offline manifest validator. A GitHub CI check can validate code/manifests when repository changes are pushed, but it cannot see a Muse batch unless that batch is also surfaced to the repo or an authorized integration.

Acquisition must use user submissions with explicit reuse consent, written commercial licences, or verified public-domain assets. No image rows were promoted and no artwork was downloaded in this audit.

## Pricing provenance

The live database constraint for `price_observations.sale_type` currently permits only `auction`, `fixed_price`, `offer_accepted`, `estimate`, and `unknown`. The import validator previously accepted richer labels that the database would reject. The validator and its documentation are being aligned to the actual schema.

The current schema also does not independently distinguish completed fixed-price sales from active fixed-price asking prices. Until a reviewed schema change adds that distinction, those records must not be combined into a single customer-facing market value. No pricing source has been approved or newly integrated.

## Variants and parallels

The tables and foreign keys exist, including variant references from images, prices, collections, and listings, but both variant tables are empty. Do not create variants by visual guesswork. Each import must carry a reliable HTTPS checklist/source reference, resolve to a canonical base card, and be reviewed for duplicates before any database write.

## App and scanner integration reality

The repository README describes an Expo / React Native prototype:
- Camera preview and front/back capture exist, but matching and secure upload are not connected in the described app.
- Collection records are local to the device, not synced to Supabase.
- Sign-in and cloud sync are not live in the described app.
- Marketplace listings and checkout are not live.

The scanner design document separately records a JWT-protected `scan-card` Edge Function, but it requires `CARDVAULT_INFERENCE_URL` and `CARDVAULT_INFERENCE_SECRET`. The inference endpoint and secrets have not been confirmed, so the scanner is not yet proven end-to-end operational. The codebase also requires a real-device camera test.

## Supabase security review flags

The Supabase security advisor reported:
- Five `SECURITY DEFINER` functions callable by `authenticated`: `claim_next_scan()`, `complete_scan(...)`, `fail_scan(...)`, `get_public_collection(...)`, and `requeue_stale_scans()`. The advisor recommends reviewing whether these should be callable, and whether each function enforces ownership and authorization internally.
- Anonymous-role access policies flagged on `collection_items`, `listings`, `profiles`, `scan_images`, `scan_sessions`, and `storage.objects`. This is a warning to review the role and ownership conditions, not proof that private data is exposed.
- Leaked-password protection is disabled.

No policies, functions, auth settings, database rows, or schema were changed during this audit. Review function bodies and policy definitions before deciding on a least-privilege fix. Do not blindly revoke access or change anonymous sign-in settings.

References:
- [SECURITY DEFINER function guidance](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
- [Anonymous access policy guidance](https://supabase.com/docs/guides/database/database-advisors?queryGroups=lint&lint=0012_auth_allow_anonymous_sign_ins)
- [Leaked password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)

## Next acceptance gates

1. Add a genuine post-Muse-batch trigger/integration; until then, run the read-only backlog query after each batch.
2. Build image upload consent, moderation, source evidence, and takedown handling before accepting public display images.
3. Add a reviewed pricing schema migration for explicit sale status and a provider adapter only after commercial-use rights are confirmed.
4. Populate variants from reliable checklists, beginning with a small set and duplicate/mapping tests.
5. Connect authenticated sign-in and collection sync to Supabase, then test create/read/update/delete under real user sessions.
6. Connect and validate the scanner inference endpoint, then test held-out cards on a real phone.
7. Review the flagged functions, RLS policies, and leaked-password setting before beta.


## Security follow-up detail

A read-only review of the flagged functions and policies adds important context:

- The three scan-worker RPCs call `assert_scan_worker()`. That helper checks authenticated callers against a dedicated worker account, which currently exists. This reduces the immediate concern, but the RPC grants and helper should still be simplified and tested. The helper uses deprecated `auth.role()`.
- `get_public_collection(username)` only returns rows where the matching profile has `collection_public IS TRUE`. Its execute grant was not available to `anon` in the inspected privilege check.
- The actual table policies inspected use `auth.uid() = user_id` or `auth.uid() = id` for collection, scan, and profile ownership. Listings expose active listings publicly and restrict seller mutations to the owner. The advisor warnings are not proof that private collection rows are exposed.
- The `card-scans` storage bucket is private and its object policies scope access to the authenticated user's folder.
- The `card-images` bucket is public, and `card_images_public_read` permits public reads. Because all current card-image rows remain unverified, rights review is required before treating this library as production-cleared. Do not make the bucket private without reviewing app image-delivery dependencies.
- Leaked-password protection is disabled.

No policies, function grants, auth settings, storage bucket visibility, database rows, or schema were changed. Do not blindly revoke access or change anonymous sign-in settings.
