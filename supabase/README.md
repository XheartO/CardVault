# Supabase project notes

Project ref: syhzclgjpckzkdousuel

## Current deployed Edge Functions

- scan-card: active, version 1, JWT verification enabled.
- Source is mirrored in this repository at functions/scan-card/index.ts.

## Runtime secrets required by scan-card

Configure these in Supabase Edge Function secrets, never in Git:
- CARDVAULT_INFERENCE_URL
- CARDVAULT_INFERENCE_SECRET

The inference service must implement the request/response contract documented in docs/SCANNER.md.

## Migration history

The connected project currently reports these applied migrations:

- 20261127093458 baseline_existing_schema
- 20261127093504 phase0_fk_indexes
- 20261127093509 phase0_constraints_and_defaults
- 20261127093511 phase0_revoke_handle_new_user
- 20261127093539 phase0_rls_policies
- 20261127093546 phase0_lock_scan_results
- 20261127093551 phase0_storage_card_scans
- 20261127093958 catalog_basketball_schema
- 20261127094253 seed_basketball_category_and_sets
- 20261129182345 scanner_ocr_image_rights_pricing_foundation
- 20261130000315 lock_down_scan_workers_and_reference_image_uploads
- 20261130000329 lock_down_scan_worker_and_reference_uploads
- 20261130000422 verified_market_price_summary

The original SQL bodies have not yet been exported into this repository. Do not create fake or empty migration files for already-applied changes. Before making future schema changes, export or reconstruct and review the actual migration SQL, then commit the exact SQL alongside its application record.

## Safety

Never commit database passwords, service-role keys, inference secrets, or production user data. Treat the live Supabase project as production data. Review migrations and backups before applying destructive changes.
