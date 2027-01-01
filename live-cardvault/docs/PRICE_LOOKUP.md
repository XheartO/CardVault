# Async scan-triggered price lookup (Dec 21, 2026)

Decision (Travis: "You decide"): prototype scan-triggered pricing with
structured, lawful sources first. **No hidden Google search and no eBay
scraping as a production dependency** — search results mix asks with
sales, break without notice, and violate source terms.

## Flow

1. Scan identifies the card/variant and returns immediately (unchanged
   latency). The stored estimate renders from `price_observations`.
2. If the estimate is missing or its newest observation is >7 days old,
   the price panel calls `request_price_lookup(card, variant, session)`
   (migration 0022). In-flight and <12h completed jobs dedupe server-side.
3. `cardvault-price-lookup.service` (own tiny worker, never blocks
   scanning) claims the job via worker-only `claim_next_price_lookup()`.
   **VM egress caveat (verified Dec 21):** this VM's systemd proxy only
   reaches Supabase — adapter fetches ReadTimeout in service (~41s/job)
   while the same call takes ~2s from an authenticated shell. So the
   service is installed but disabled here, and the Preview app fetches
   the structured source from the member's browser instead (these APIs
   send CORS headers), submitting via `submit_price_lookup`
   (migration 0023: owner-only, source whitelist, bounds, outlier
   guard, dedupe, unverified). On Oracle the worker path becomes
   primary with no app change beyond dropping the client fetch.
4. Adapters query by **exact external ID** only; the returned ID must
   match before any price is trusted. Stamped/pattern finishes the
   source does not price separately return `variant_not_priced` instead
   of borrowing the plain finish's price.
5. `complete_price_lookup()` (worker-only, source whitelist + price
   bounds + dedupe on card/source/record) caches observations as
   `sale_type='market'`, `is_verified=false`.
6. The panel shows queued/running/done/no_source/failed status, then
   refetches observations and re-renders median/range/confidence/source/
   freshness. `no_source` and `failed` keep the stored estimate visible
   with an honest label.

## Sources live now (no key, structured)

| Category | Source | Exact key | Coverage |
|---|---|---|---|
| Pokémon | TCGdex (TCGplayer USD + Cardmarket EUR) | `tcgdex_card_id` | 18,448 / 19,507 |
| Magic | Scryfall (USD/EUR by finish) | `scryfall_id` | 31,844 / 32,743 |
| Lorcana | Lorcast (TCGplayer USD) | `lorcast_id` | 819 / 819 |
| Yu-Gi-Oh! | YGOPRODeck set price | `ygoprodeck_id` + set code | 126 / 126 |

Total exact-ID refreshable: **51,237 / 89,430 cards (~57%)**.

## Source blocker (honest)

Sports (basketball/football/baseball/hockey/soccer), One Piece, Star
Wars, Digimon, Flesh and Blood have no lawful no-key structured sold/
market source wired yet:

- **CardSight AI** (free tier 750 calls/mo, 4 req/sec) is wired
  server-side Dec 21, 2026: the `cardsight-price-lookup` Supabase Edge
  Function holds `CARDSIGHT_API_KEY` as a function secret (never in the
  client), exact-matches the catalog card (name/number/year/release,
  reprint traps rejected), fetches `GET /v1/pricing/{card_id}?period=90d`
  (`parallel_id=null` for base), filters untagged parallels/graded/lots
  by title, caches raw auction sales first (fixed asks only as labelled
  market fallback), and completes the job. At most 2 calls per job;
  12h job cache dedupes. The worker adapter in
  `worker/price_adapters.py` mirrors this for Oracle
  (`CARDSIGHT_API_KEY` env, server only). Verified examples Dec 21:
  LeBron #127 base auction median $1.25 (25 cached sales), Jordan #57
  raw auction median $6,200 (3 clean sales); Piplup MEP 042 is not in
  CardSight's catalog, so TCGdex remains its source. Until Travis sets
  the `CARDSIGHT_API_KEY` Edge Function secret in Supabase, the
  function returns 503 `not_configured` and the app falls back
  honestly; seeded CardSight observations already price LeBron/Jordan.
- eBay sold data needs Marketplace Insights access (restricted) or an
  approved app; Browse API returns active asks, not sales. Scraping
  sold listings or Google results is explicitly not used.
- One Piece/Star Wars/FAB carry TCGplayer product IDs, but TCGplayer
  pricing needs an approved API key; TCGCSV is bulk-daily, not per-scan.
- **PokéWallet (Dec 30, 2026): Digimon + Flesh and Blood exact-finish
  prices are built on the free tier, single-card endpoint only, gated
  disabled until Travis adds the free `POKEWALLET_API_KEY` Edge
  Function secret** — see docs/POKEWALLET.md. Until then those
  categories fall back to CardSight / honest Price pending.

Until then those categories complete as `no_source` in ~1s and the UI
shows stored observations or honest Price pending. LeBron #127 (0
observations) stays Price pending; Jordan #57 keeps its stored graded/
raw observation history; Piplup MEP 042 refreshes live via TCGdex.

## Filters

- Exact external-ID match; wrong printing cannot enter.
- Finish-exact mapping (normal/holo/reverse/1st-ed; nonfoil/foil/etched).
- Outlier guard: fresh USD price >20x or <1/20 of the established
  180-day median (sample >= 3) is dropped and audited in job attempts.
- Future sold-listing adapters must pass `title_is_lot_or_graded`
  (lots, PSA/BGS/SGC/CGC slabs, reprints/proxies, damaged) before a
  title can contribute to a raw estimate.
- Currencies never mix in the estimate summary; graded references are
  never presented as raw value.

## Operations

- Unit: `~/workspace/cardvault/systemd/cardvault-price-lookup.service`
  (canonical copy; `/etc/systemd/system` is ephemeral).
- Ensure: `bash ~/workspace/cardvault/systemd/ensure-price-lookup.sh`
  — run by the same watchdog cadence as the scan worker if desired.
- Worker code: `worker/price_lookup_worker.py` + `worker/price_adapters.py`
  (+ `worker/test_price_adapters.py`).
- Jobs audit trail: `price_lookup_jobs.attempts/result/error`.


## Raw-to-PSA10 grade ladder (Dec 22, 2026)

CardSight pricing splits into `raw.records` and
`graded[] -> company -> grades[] -> records`. The Edge Function and the
worker adapter now cache graded records per exact company + grade
(auction first per grade, fixed asks only when that exact grade has no
auction sales, 8 newest per grade), so the price panel can show Raw +
PSA 1..10 with each rung priced only from its own observations. Missing
grades stay Price pending — adjacent grades, other companies, and raw
are never substituted. Collection valuation is item-specific (exact
variant + exact grade or raw, keyed by collection item). Deployed Dec 22, 2026 on Travis's promotion word. Live Jordan #57
lookup inserted 188 observations across raw and exact graded rungs.
Canonical sale types: auction sales = `auction`, fixed asks =
`fixed_price`, market snapshots = `estimate` (migration 0029); the
older `market` label violated the table check and failed fixed-ask
batches.

## Permanent pricing worker (0050, Jan 1 2027)
Priority lanes listed(10) > collection(20) > scanned(30) > manual(40).
Worker enqueues stale (>12h) exact card/variants every 15 min, batch 25
(env PRICE_REFRESH_SECONDS/BATCH), protecting CardSight/PokeWallet free
tiers. Exact-match only, no variant borrowing, honest Price pending.
VM egress caveat above still applies: service stays disabled on this VM
until egress/Oracle; browser+Edge Function path remains primary meanwhile.
