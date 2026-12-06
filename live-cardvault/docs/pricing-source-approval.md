# CardVault pricing source approval and verification

Status: design proposal only. No provider has been newly approved, no price row has been imported, and no existing observation has been verified.

## Current blockers

- 187,875 live price observations are currently unverified.
- 185,001 observations have neither a provider record ID nor a source URL.
- The current `sale_type` constraint permits `auction`, `fixed_price`, `offer_accepted`, `estimate`, and `unknown`.
- The current schema does not distinguish completed sales from active fixed-price asking prices. Those must not be mixed in a customer-facing market value.
- A price API's ability to return a value does not establish permission for commercial display, storage, caching, or redistribution.

## Proposed source registry

The accompanying SQL proposal creates a private `price_source_registry` table to record, per provider:

- current terms URL and date reviewed;
- commercial display permission;
- storage and redistribution permission;
- attribution requirements and cache policy;
- reviewer identity and date;
- explicit approval for ingestion.

The proposal also adds optional `source_registry_id`, `sale_status`, `verified_by`, and `verified_at` fields to `price_observations`. Existing rows remain unverified and retain NULL for new provenance fields. No existing values are reclassified.

## Import gate

A new price import must include:
- canonical card and optional variant;
- provider key and stable source record ID;
- source URL when available;
- observed timestamp and currency;
- the existing database-compatible `sale_type`;
- explicit `sale_status` (`completed`, `active`, `estimate`, or `unknown`);
- grade/condition when supplied;
- provider registry approval for the intended commercial display and storage use.

A provider response must never set `is_verified=true`. Verification is a separate review step with a reviewer and timestamp. Keep asking prices, completed sales, and estimates separate in UI and calculations.

## No-cost provider policy

Do not start a paid subscription or scrape marketplace pages. A free API is not automatically free for commercial redistribution. Require current written terms or written provider permission that explicitly covers CardVault's intended in-app display, storage, caching, and retention before any adapter is enabled.

The existing legacy price rows should remain hidden from authoritative market-value calculations until their provenance and sale status are independently reviewed.
