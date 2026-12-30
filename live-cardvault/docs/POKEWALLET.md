# PokéWallet Digimon / Flesh and Blood prices (Dec 30, 2026)

Exact-finish market prices for Digimon and Flesh and Blood from the
PokéWallet **free tier** (100 requests/hour, 1,000/day, no credit card),
**single-card endpoint only** (`GET /{dgm|fab}/cards/:id`, plus one
`/search` call to resolve an ID when the catalog card has no
`metadata.pokewallet_id`). Set-wide prices/analytics are Ultra-plan
(€29/month) endpoints and are never called — nothing here spends money.

## State: built, gated disabled (no key yet)

No PokéWallet API key exists in connectors/env as of Dec 30, 2026, so
the `pokewallet-price-lookup` Edge Function returns
`503 not_configured` and makes **zero** PokéWallet calls. Digimon/FaB
scans behave exactly as before (CardSight fallback, stored
observations, or honest Price pending). No account was created.

## Travis: turn it on (free, ~2 minutes)

1. Sign up free at https://pokewallet.io (no credit card; free tier
   forever). Docs: https://pokewallet.io/api-docs/digimon and
   https://pokewallet.io/api-docs/flesh-and-blood
2. In the PokéWallet dashboard, generate an API key (`pk_live_…`).
3. In Supabase → Edge Functions → `pokewallet-price-lookup` → Secrets,
   add `POKEWALLET_API_KEY` with that value. **Never paste the key in
   chat, the client, or the repo** — function secret only, same as
   `CARDSIGHT_API_KEY`.
4. Deploy the function if it is not deployed yet
   (`supabase functions deploy pokewallet-price-lookup`), then scan a
   Digimon or FaB card: the price panel enqueues the usual lookup job
   and this function prices the exact selected finish.

That's it — no code change needed when the key lands.

## How it prices (honesty rules)

- **Exact card**: name + card number + set must all match
  (PokéWallet's trailing rarity letter, e.g. `BT2-097 C`, is
  normalized). Sealed products never match; ambiguous exact matches
  complete `no_source` instead of picking a winner.
- **Exact finish**: TCGplayer USD `market_price` for the
  `sub_type_name` equal to the selected variant's finish
  (Normal/Foil/Rainbow Foil/Cold Foil/…). Cardmarket EUR `trend` only
  for its exact `normal`/`foil` — a Rainbow Foil never borrows the
  plain Foil or Normal price. Unpriced finish = Price pending.
- **Labelled market data**: observations are `sale_type='estimate'`,
  `is_verified=false`, sources `pokewallet:tcgplayer` /
  `pokewallet:cardmarket`, shown as asking/market (not completed
  sales) with "Data by PokéWallet" attribution (their terms).
- **Cache**: 12h job dedupe (migration 0022) + daily
  `source_record_id` dedupe in `price_observations` + a warm-isolate
  cache (12h positive / 1h negative).
- **Rate limit**: ≤1 req/sec pacing and a 90/hour in-isolate budget
  under the 100/hour free cap; a 429 blocks further calls until
  `Retry-After` and completes the job `failed` (honest pending, no
  retry storm). At most 2 calls per job, usually 1.
- Invite-only beta gate and job-ownership checks mirror CardSight;
  the browser never sees the key and never submits observations.

## Files

- `supabase/functions/pokewallet-price-lookup/pokewallet.js` — pure
  matching/finish/cache/rate-limit logic (shared, tested).
- `supabase/functions/pokewallet-price-lookup/index.ts` — Edge
  Function (auth, job, observation writes).
- `src/priceAdapters.js` re-exports `isPokeWalletCategory` routing;
  `src/PriceEstimate.jsx` routes Digimon/FaB jobs here first and
  falls back to CardSight only while unconfigured.
- `test/pokewallet.test.js` — exact-finish, ambiguity, gated-off,
  cache, and rate-limit tests.
