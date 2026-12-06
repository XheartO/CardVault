# CardVault provider and rights review

Reviewed 2026-12-03. This is a screening note, not legal advice or a provider approval.

## Decision summary

| Source | Potential use | Current decision |
|---|---|---|
| Scrydex | Multi-TCG metadata, prices, history, grading and recognition | Do not integrate yet. Authentication requires a subscription; requests consume credits and overages can be billed. Confirm plan rights and total cost first. |
| Legacy Pokémon TCG API | Historical Pokémon data | Do not start a new integration. It is deprecated and scheduled to shut down 2027-03-01. |
| TCGplayer API | TCG pricing | No ingestion until written access approval and written confirmation of the intended in-app use. Published terms restrict scraping, redistribution and competitive use. |
| TCG API / Spellmark | Multi-game card data and prices | Not a no-cost default. Its licensing guidance requires Pro or Business for monetized products using non-scan endpoints, and provider data must be deleted after cancellation. Reassess only with explicit budget approval and a retention plan. |
| Scryfall | MTG card metadata and image URLs | Useful for discovery only after reviewing current official terms. Do not mirror/repackage its data. Card artwork remains publisher-owned; preserve artist/copyright attribution and do not use as a bulk image licence. |
| Digimon official site | Official checklist and product references | Do not copy or mirror card images. Bandai's official site expressly warns against unauthorized duplication/use of Digimon card images and says it has not granted permission to sites/apps doing so. |
| TCGdex | Pokémon metadata and image references | Potential metadata lead; confirm current repository/API licence and separate image rights before use. An open-source data licence does not grant rights to card artwork. |
| User-submitted images | Front/back photos contributed by collectors | Preferred image acquisition path, with clear upload consent, moderation, takedown, and a limited licence to host/display for CardVault features. |

## Key source findings

### Scrydex

The current docs require an account, team, API key, and a subscribed plan. API requests consume credits; overages are billed according to the plan. Do not create an account or trigger paid usage without a separate budget decision.

References:
- https://scrydex.com/docs/getting-started/authentication
- https://scrydex.com/docs/getting-started/api-credits
- https://scrydex.com/docs/getting-started/rate-limits

### Pokémon TCG API

The legacy Pokémon TCG API says new registrations are closed and existing API keys continue only through March 1, 2027. Its maintainers direct new integrations to Scrydex. Avoid building a new production dependency on the legacy API.

References:
- https://dev.pokemontcg.io/terms
- https://github.com/PokemonTCG/pokemon-tcg-data

### TCGplayer

The published API terms require an application and approval, limit use to approved purposes, and prohibit automated scraping outside the API. They also restrict redistribution and use for competitive products. Do not use this as a data source without written permission for CardVault's actual product model.

Reference:
- https://help.tcgplayer.com/hc/en-us/articles/360061115874-TCGplayer-API-Terms-Conditions

### TCG API / Spellmark

Its licensing guidance says monetized products using ordinary API endpoints require Pro or Business, and provider-sourced raw records must be removed after cancellation. Its image URLs do not confer rights to card artwork. This is not a free foundation for CardVault's long-term commercial catalog.

References:
- https://tcgapi.dev/legal/terms/
- https://tcgapi.dev/legal/licensing/

### Digimon / Bandai

Bandai's official Digimon Card Game site warns that unauthorized duplication and use of card images in websites and software is illegal and explicitly says Bandai and Toei have not granted permission to sites/apps doing so. Do not bulk-import Digimon images from unofficial mirrors.

References:
- https://world.digimoncard.com/
- https://en.digimoncard.com/

### Scryfall

Scryfall's published terms prohibit simply repackaging, republishing, or proxying its data. Its image guidelines require preserving copyright/artist information and prohibit altering card images. Treat its image endpoint as a display integration subject to its current terms, not a licence to build CardVault's own mirrored art archive.

Reference:
- https://scryfall.com/docs/api

## Implementation direction

1. Build a source registry and a human-reviewed approval record before any external ingestion.
2. Use first-party user uploads and explicitly licensed image sources as the production image path.
3. For pricing, prioritize CardVault-owned marketplace transactions and partner feeds with explicit display rights. Do not scrape sold listings.
4. Keep third-party price observations source-labelled, time-stamped, and subject to provider retention/deletion rules.
5. Use source adapters behind a provider-neutral import interface so a provider can be removed without changing CardVault's card model.
6. Do not mark existing image or price rows verified based on these research findings. Each existing record needs its own provenance review.
