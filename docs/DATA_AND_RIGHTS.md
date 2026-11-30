# Catalog images and market data

## Catalog image rights

A technically accessible image is not automatically licensed for reuse. Before displaying or using a reference image for model training, record its provenance and permitted use.

The database includes image-rights metadata such as license_status and attribution_url. Allowed statuses include unverified, licensed, public domain, user submitted, permission granted, and restricted. Existing records defaulted to **unverified**; do not silently treat them as licensed.

Recommended policy:
- Prefer licensed feeds, explicit permission, public-domain assets, or user-submitted images with clear consent.
- Keep restricted or unverified images out of public-facing image delivery unless legal review confirms a permitted use.
- Record source, attribution, license scope, and date checked.
- Separate private matching/reference use from public redistribution rights.

## Pricing integrity

A market observation should preserve:
- Card identity, including set and variant
- Grade company and grade, where applicable
- Sale price and currency
- Observation or sale date
- Source and source record identifier/URL
- Sale type: auction, fixed price, accepted offer, estimate, or unknown
- Whether the record is verified

Do not mix asking prices, estimates, and completed sales into one unlabeled market value.

A verified-price summary view has been added to the database. It intentionally includes only recent, verified sale records with known currency and supported completed-sale types. It currently has no rows because the existing observations have not yet been sufficiently verified. This is safer than presenting questionable numbers as facts.

## Coverage caveat

Current pricing observations are concentrated in basketball cards. Do not imply comprehensive Pokémon, Magic: The Gathering, Yu-Gi-Oh!, or global coverage until data sources and coverage have been measured and validated.

## Next work

1. Confirm source contracts and permitted API/feed use.
2. Normalize currencies and timestamps.
3. Deduplicate sales using source record identifiers.
4. Resolve card variant and grade before aggregating.
5. Separate sold transactions from estimates and active listings.
6. Build category-specific pricing coverage and freshness metrics.
