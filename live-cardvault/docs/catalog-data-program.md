# CardVault catalog quality and data-ingestion program

Status: implementation plan on an isolated branch. This document does not authorize scraping, redistribution, paid subscriptions, or production deployment.

## Live baseline audited 2026-12-03

Read-only Supabase audit of project `syhzclgjpckzkdousuel`:

- 12 categories, 80 sets, 16,776 card records, 13,122 subjects.
- 10,731 cards have at least one front image; 6,045 have none.
- All 10,731 image rows have a SigLIP embedding, but every image is currently `unverified`; none has an attribution URL and no image is marked licensed, public-domain, user-submitted, or permission-granted.
- 83,572 price observations across 2,911 cards. All observations currently have `is_verified = false`.
- Price observations currently come from Courtyard-imported eBay, Cardhedger, PWCC, Goldin, and Alt records, plus Lorcast/TCGplayer and YGOPRODeck.
- Price observations are concentrated in Basketball, Hockey, and Disney Lorcana.
- `card_variants` and `set_parallels` are both empty. The existing schema already has fields for parallel, finish, language, rarity, serial number, and print run.
- 679 cards have no linked subject; every card has a set and card number.

These are a point-in-time baseline, not a permanent target. Re-run the audit before each import and after each batch.

## Workstream 1: complete the image library

### Acquisition order

1. First-party images contributed by CardVault users, with an explicit upload/display licence grant and moderation.
2. Images supplied under a written licence or a provider's explicit terms that permit display in a commercial app.
3. Metadata-only catalogue records with a neutral placeholder where image rights are unclear.

Do not bulk-download card art from marketplaces, other apps, community databases, or search results merely because an image URL is public. Card artwork is generally owned by the relevant publisher or artist; a data API's permission to return a URL is not automatically a licence to mirror the artwork.

### Acceptance gate for each image

- Exact card and printing match confirmed.
- Side is recorded as `front` or `back`.
- Source and attribution URL recorded.
- Licence basis recorded as one of the existing allowed `license_status` values: `licensed`, `public_domain`, `user_submitted`, or `permission_granted`.
- Keep `unverified` until a human or documented source review confirms the basis. Use `restricted` for content that must not be displayed.
- Preserve original source/provenance and store a content hash in the ingestion pipeline for duplicate detection.
- Generate embeddings only after image acceptance. A matching embedding is not proof of rights.

### Priority

Close the six categories with zero front-image coverage first (Football, Hockey, Digimon, Flesh and Blood, One Piece, Yu-Gi-Oh!), then fill partial sports sets. Pokémon and Lorcana already have a few populated sets but still need broader coverage.

## Workstream 2: expand pricing

### Permitted source policy

Only ingest pricing from an API/feed or a data partner whose current terms explicitly allow CardVault's intended commercial in-app display and storage. Do not scrape marketplace pages or republish data supplied under terms that prohibit it.

- TCGplayer's published API terms require an application/approval and restrict redistribution and competitive use. Do not build a TCGplayer adapter unless CardVault has written approval covering this use.
- The legacy Pokémon TCG API is scheduled for shutdown on 2027-03-01; do not start a new production integration against it. Its maintainers point new integrations to Scrydex. Evaluate Scrydex only after confirming its current plan, pricing, caching, attribution, and redistribution terms. No paid plan is assumed or authorized.
- Community APIs can be useful for development, but card-price access, artwork display, bulk caching, and commercial use must each be checked separately.

### Data-quality requirements

Every observation must retain:
- canonical CardVault card and optional variant mapping;
- provider/source name and source record ID;
- source URL where available;
- observed timestamp, currency, sale type, and raw sale amount;
- grade company/grade and condition when supplied;
- whether it is a completed sale, active asking price, estimate, or unknown;
- verification status and import batch identifier.

Never mix asking prices, estimates, and completed sales into one unlabelled number. Deduplicate by provider + source record ID. Flag outliers and suspicious floor values; don't silently delete them. Show sample size and recency alongside calculated market values.

### Coverage priority

1. TCG categories with no price history: Digimon, Flesh and Blood, Magic, One Piece, Pokémon, and Yu-Gi-Oh!.
2. Baseball, Football, and Soccer.
3. Expand Hockey and Lorcana beyond their current coverage.
4. Continue Basketball, but avoid letting it dominate the product's perceived market coverage.

## Workstream 3: image and data rights audit

- Keep the existing 10,731 images marked `unverified` until their rights can be established. Their current source notes explicitly identify them as proof-of-concept references, including third-party marketplace and aggregator URLs.
- Create an evidence record for each approved source: provider, terms URL, date checked, permitted use, attribution requirements, caching limits, deletion/termination rules, and reviewer.
- Treat catalog facts, price data, and card artwork as separate rights questions.
- Do not assume that an open-source data licence covers the images returned by that project.
- Do not assume that an API's permission to display a live image URL permits copying it into CardVault storage or using it to train/retain image embeddings.
- If a provider's terms are ambiguous, keep the data out of production pending written clarification.
- Retain a takedown path: source record, card mapping, image object, embedding, and any cached derivative must be traceable.

## Workstream 4: variants, parallels, inserts, and numbered printings

The current schema already separates base checklist cards from printings:

- `set_parallels`: set-level parallel/insert definitions (name, insert name, colour, print run, metadata).
- `card_variants`: card-specific printing (parallel reference, colour, rarity, language, finish, serial number, print run, metadata).
- `price_observations.variant_id`, `card_images.variant_id`, `collection_items.variant_id`, and `listings.variant_id`: attach market data, images, ownership, and marketplace listings to the exact printing.

### Rules

- Keep one canonical base card per checklist entry. Do not create a new base card row for every foil/parallel/serial-numbered copy.
- Create a `set_parallels` record only when the checklist or reliable source establishes that parallel/insert exists in that set.
- Create a `card_variants` row for a card only when that printing applies to that card.
- Preserve printed serial numbering (e.g. `/99`) separately from the card number.
- Model language, finish, rarity, autograph, relic, and grading as distinct attributes; do not conflate them.
- Do not infer a parallel from a photo's colour alone.
- Keep source and provenance in variant metadata until a dedicated provenance relation is justified by real ingestion volume.
- Add idempotency/uniqueness constraints only after reviewing existing duplicates and the exact intended natural keys.

### Import sequence

1. Import and validate set-level parallel checklist.
2. Resolve each checklist entry to the canonical CardVault base card.
3. Create the card-specific variant only when supported by source evidence.
4. Attach licensed image and verified pricing to the variant, not merely the base card.
5. Test duplicate imports, missing base-card mappings, serial formats, and variant-specific market lookup.

## Rollout guardrails

- Work on a non-production branch and preview first.
- No production deploy, database-wide backfill, or status promotion without a verified import report.
- No paid provider, subscription, or new infrastructure without an explicit budget approval.
- Imports must be idempotent, batched, reversible, and report inserted / updated / skipped / rejected counts.
- Never promote `license_status` or `is_verified` based solely on a successful API response or embedding generation.

## Research references

- Pokémon TCG API deprecation notice and migration guidance: https://github.com/PokemonTCG/pokemon-tcg-data
- Pokémon TCG API current terms: https://dev.pokemontcg.io/terms
- TCGplayer API terms: https://help.tcgplayer.com/hc/en-us/articles/360061115874-TCGplayer-API-Terms-Conditions
- TCG API service terms: https://tcgapi.dev/legal/terms/
- TCG API data licensing guidance: https://tcgapi.dev/legal/licensing/
- TCG API supported-game overview: https://www.apitcg.com/

Provider terms must be rechecked at implementation time. This list is a research shortlist, not an endorsement or a claim that every source is suitable for commercial use.
