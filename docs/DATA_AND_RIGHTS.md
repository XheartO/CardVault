# Catalog images and market data

Audit snapshot: 2026-12-25/26. Live database: Supabase project `IridesMint`.

## Catalog coverage

Current database snapshot:
- 16 categories
- 1,780 sets
- 139,838 cards
- 264,995 card-image records
- 310,894 price observations across 44,262 distinct cards
- 95,229 observations recorded in the preceding 30 days

These are database counts, not a claim that every card in a category is present or that every image/price is cleared for commercial use. Category-level depth and recognition accuracy still vary.

## Catalog image rights

A technically accessible image is not automatically licensed for reuse. Before displaying or using a reference image for model training, record its provenance and permitted use.

The current `card_images` table contains 264,995 records, all with `license_status = 'unverified'`:
- 186,650 are explicitly tagged `PoC reference - third-party image, not licensed for production`.
- 74,666 are tagged `PoC reference - third-party image, evaluation only, not licensed for production`.
- 3,679 have no license value.
- 42,761 have an attribution URL; 222,234 do not.

The `card-images` Storage bucket is public. This is a launch blocker. Do not infer redistribution rights from a public URL, API access, or an attribution field. Verify the underlying publisher/artist rights and each provider's commercial-use terms. Keep restricted/unverified images out of public delivery unless legal review confirms a permitted use.

Recommended policy:
- Prefer licensed feeds, explicit permission, public-domain assets, or user-submitted images with clear consent.
- Record source, attribution, license scope, allowed use, and date checked.
- Separate private matching/reference use from public redistribution rights.
- Keep user scan uploads private; they are not public catalog images without separate permission.

## Pricing integrity

Current observations:
- 310,894 total observations; all currently have `is_verified = false`.
- 44,262 distinct cards have at least one observation.
- 202 observations are typed as auctions, 68,021 as estimates, 43 as fixed-price records, and 242,628 have no sale-type value.
- 271,082 observations are USD and 39,812 are EUR. Currencies must never be blended.
- The `card_price_summary` table currently has zero rows; the live UI derives estimates from observation rows.

An observation should preserve:
- Card identity, including set and variant
- Grade company and grade, where applicable
- Price and currency
- Observation/sale date
- Source and source record identifier/URL
- Sale type: completed auction, fixed ask, market estimate, or unknown
- Whether the record is independently verified

Do not mix asking prices, estimates, and completed sales into one unlabeled market value. The current UI separates auction, market/asking, and untyped recorded evidence, keeps currencies separate, labels unverified samples, and avoids High confidence when no observations are verified.

## Current pricing integration

The `cardsight-price-lookup` Edge Function is active and JWT-verified. It uses a server-side CardSight key, caches observations, preserves grade/variant, separates auction results from fixed asking prices, and reserves usage against a 750-call monthly free-tier cap. It pauses at 90% of the configured cap. The December usage counter showed 4 API calls at audit time; no paid plan or billing activation was performed.

The price lookup queue snapshot showed 4 done, 5 failed, and 3 no-source jobs. Failures need ongoing monitoring; no-source is an honest outcome when the provider has no exact match or price.

## Next work

1. Obtain documented image rights or replace/remove unverified images from public delivery.
2. Measure scanner accuracy by category, set, era, and variant using a held-out, rights-cleared evaluation set.
3. Improve price coverage without representing unverified or untyped observations as verified sales.
4. Monitor CardSight lookup failures, no-source rate, quota, and freshness.
5. Keep source provenance visible to collectors and preserve currency/grade/variant separation.
