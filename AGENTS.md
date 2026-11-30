# CardVault contributor instructions

## Source of truth
- This repository is the source of truth for application code and technical decisions.
- Supabase project `syhzclgjpckzkdousuel` is the source of truth for live application data.
- Do not create a second catalog, collection, or pricing database in an app artifact or local-only store.
- Do not assume the existing Muse workspace has been exported. Until its actual source is committed here, preserve it and do not rebuild the app from scratch.

## Before changing anything
1. Read `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY_REVIEW.md`, and the relevant feature document.
2. Inspect the current schema and existing implementation before proposing a migration or replacing code.
3. State whether a change affects app code, database schema, live data, storage, secrets, or deployment.
4. Prefer small, reviewable changes. Never silently overwrite another contributor's work.

## Supabase rules
- Never commit API keys, service-role keys, access tokens, model weights, private user images, or production data exports.
- Never expose the Supabase service-role key to a browser or mobile client.
- Every user-owned table must have appropriate row-level security and ownership checks.
- Keep scan worker RPCs restricted to service_role.
- Do not mark historical prices verified unless the underlying completed transaction, currency, variant, grade, date, and source provenance have been checked.
- Do not mark reference images licensed without documented rights and attribution.
- Write an exact, timestamped SQL migration file in the repository before applying a schema change. Keep the migration name and SQL body aligned with the live Supabase migration.
- Never run destructive SQL (DROP, TRUNCATE, broad DELETE, destructive type changes) without explicit owner approval and a backup/rollback plan.
- Do not weaken RLS or storage privacy to make a demo work.

## Scanner rules
- A card match is an identification suggestion, not authentication or grading.
- Return ranked alternatives when confidence is ambiguous. Do not force a match.
- Keep the embedding model, preprocessing, vector dimension, and model version explicit and consistent with the reference embeddings.
- Never change image preprocessing or embedding normalization without validating against the existing stored vectors and held-out test images.
- User scan images belong in the private `card-scans` bucket. Public reference images require documented usage rights.
- Do not claim the scanner is production-ready until the inference service is deployed and authenticated end-to-end tests pass.

## Marketplace and trust
- Keep canonical card identity separate from a user's physical copy and listing.
- Preserve immutable order and dispute evidence where legally appropriate.
- Never allow a seller to edit or delete evidence after a dispute is opened without an auditable record.
- Do not represent estimates or asking prices as verified completed-sale market prices.

## Collaboration
- Use focused branches and pull requests when multiple contributors are active.
- Do not push directly over another contributor's in-progress work.
- Document schema changes, new environment variables, deployment steps, and test results.
- If a dependency, API, data feed, or image source has licensing or terms restrictions, document them before integration.
- If uncertain, stop before destructive or security-sensitive actions and ask the project owner.
