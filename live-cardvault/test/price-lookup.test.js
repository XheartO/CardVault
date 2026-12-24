import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  shouldRequestPriceLookup, priceLookupStatusLabel,
  isPriceLookupTerminal, priceLookupPollDelay,
} from '../src/priceLookup.js'
import { parseTcgdex, parseScryfall, parseYgoprodeck, fetchLivePrice, hasStructuredPriceSource } from '../src/priceAdapters.js'

const NOW = Date.parse('2026-12-21T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000

test('lookup requested when no estimate exists', () => {
  assert.equal(shouldRequestPriceLookup({ headline: null }, NOW), true)
  assert.equal(shouldRequestPriceLookup(null, NOW), false)
})

test('lookup requested when newest observation is stale (>7d)', () => {
  assert.equal(shouldRequestPriceLookup(
    { headline: { latestAt: NOW - 8 * DAY } }, NOW), true)
  assert.equal(shouldRequestPriceLookup(
    { headline: { latestAt: NOW - 2 * DAY } }, NOW), false)
  assert.equal(shouldRequestPriceLookup(
    { headline: { latestAt: null } }, NOW), true)
})

test('status labels are honest about no_source and failure', () => {
  assert.match(priceLookupStatusLabel({ status: 'queued' }), /Refreshing/)
  assert.match(priceLookupStatusLabel({ status: 'running' }), /Checking/)
  assert.match(priceLookupStatusLabel({ status: 'no_source' }), /No live price source/)
  assert.match(priceLookupStatusLabel({ status: 'failed' }), /failed/)
  assert.equal(priceLookupStatusLabel(null), '')
})

test('terminal states and poll backoff', () => {
  assert.equal(isPriceLookupTerminal({ status: 'done' }), true)
  assert.equal(isPriceLookupTerminal({ status: 'no_source' }), true)
  assert.equal(isPriceLookupTerminal({ status: 'running' }), false)
  assert.ok(priceLookupPollDelay(0) < priceLookupPollDelay(6))
  assert.ok(priceLookupPollDelay(6) < priceLookupPollDelay(12))
})

test('scan result and card detail trigger the async lookup', () => {
  const scan = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')
  const detail = readFileSync(new URL('../src/CardDetail.jsx', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('../src/PriceEstimate.jsx', import.meta.url), 'utf8')
  assert.match(scan, /triggerLookup scanSessionId=\{session\.id\}/)
  assert.match(detail, /triggerLookup/)
  assert.match(panel, /requestPriceLookup/)
  // Server-only price writes (0037): browser polls the worker job or
  // calls the CardSight Edge Function; it never submits observations.
  assert.match(panel, /hasStructuredPriceSource/)
  assert.match(panel, /getPriceLookup/)
  assert.match(panel, /runCardSightPriceLookup/)
  assert.doesNotMatch(panel, /submitPriceLookup|fetchLivePrice/)
  const supa = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  assert.doesNotMatch(supa, /submit_price_lookup/)
  assert.equal(hasStructuredPriceSource({ category: 'pokemon', metadata: { tcgdex_card_id: 'x' } }), true)
  assert.equal(hasStructuredPriceSource({ category: 'basketball', metadata: {} }), false)
})

test('tcgdex parser is finish-exact and id-exact', () => {
  const card = { metadata: { tcgdex_card_id: 'mep-042' } }
  const payload = { id: 'mep-042', pricing: {
    tcgplayer: { holofoil: { marketPrice: 10.35 } },
    cardmarket: { trend: 6.85, 'trend-holo': 0 } } }
  const r = parseTcgdex(payload, card, { finish: 'holo' })
  assert.equal(r.observations.length, 2)
  assert.equal(r.observations[0].sale_price, 10.35)
  assert.equal(parseTcgdex(payload, card, { finish: 'holo-pokemon-center' }).observations.length, 0)
  assert.equal(parseTcgdex({ id: 'x-1' }, card, { finish: 'holo' }).outcome, 'id_mismatch')
})

test('scryfall parser maps finishes, sports fetch is honest no_source', async () => {
  const card = { metadata: { scryfall_id: 'abc' } }
  const r = parseScryfall({ id: 'abc', prices: { usd: '1', usd_foil: '3.5' } },
    card, { finish: 'foil' })
  assert.equal(r.observations[0].sale_price, 3.5)
  const sports = await fetchLivePrice(
    { category: 'basketball', metadata: {} }, { finish: 'Base' },
    async () => { throw new Error('must not fetch') })
  assert.equal(sports.status, 'no_source')
  assert.equal(sports.observations.length, 0)
})

test('ygoprodeck parser is rarity-exact and refuses ambiguous printings', async () => {
  const card = { category: 'yugioh', metadata: { ygoprodeck_id: 123, set_code: 'LOB-EN001' } }
  const payload = { data: [{ id: 123, ygoprodeck_url: 'https://example.invalid/card', card_sets: [
    { set_code: 'LOB-EN001', set_rarity: 'Ultra Rare', set_price: '10.00' },
    { set_code: 'LOB-EN001', set_rarity: 'Secret Rare', set_price: '100.00' },
    { set_code: 'MRD-EN001', set_rarity: 'Ultra Rare', set_price: '999.00' },
  ] }] }
  // Exact rarity wins, not the first printing under the set code.
  const exact = parseYgoprodeck(payload, card, { rarity: 'Secret Rare' })
  assert.equal(exact.outcome, 'ok')
  assert.equal(exact.observations.length, 1)
  assert.equal(exact.observations[0].sale_price, 100)
  // Punctuation/case in the stored rarity still matches exactly.
  assert.equal(parseYgoprodeck(payload, card, { rarity: 'ultra-rare' })
    .observations[0].sale_price, 10)
  // No rarity + several printings, unknown rarity, and duplicate rarity
  // are all ambiguous: never borrow another rarity's price.
  for (const variant of [null, {}, { rarity: 'Ghost Rare' }]) {
    const r = parseYgoprodeck(payload, card, variant)
    assert.equal(r.observations.length, 0)
    assert.equal(r.outcome, 'variant_not_priced:ambiguous_rarity')
  }
  const dup = { data: [{ id: 123, card_sets: [
    { set_code: 'LOB-EN001', set_rarity: 'Ultra Rare', set_price: '10.00' },
    { set_code: 'LOB-EN001', set_rarity: 'Ultra Rare', set_price: '12.00' },
  ] }] }
  assert.equal(parseYgoprodeck(dup, card, { rarity: 'Ultra Rare' }).outcome,
    'variant_not_priced:ambiguous_rarity')
  // A single printing under the set code prices even without a rarity.
  const single = { data: [{ id: 123, card_sets: [
    { set_code: 'LOB-EN001', set_rarity: 'Ultra Rare', set_price: '10.00' }] }] }
  assert.equal(parseYgoprodeck(single, card, null).observations[0].sale_price, 10)
  // fetchLivePrice threads the selected variant through.
  const live = await fetchLivePrice(card, { rarity: 'Secret Rare' }, async () => payload)
  assert.equal(live.status, 'done')
  assert.equal(live.observations[0].sale_price, 100)
  const liveAmbiguous = await fetchLivePrice(card, null, async () => payload)
  assert.equal(liveAmbiguous.status, 'no_source')
  assert.equal(liveAmbiguous.attempts[0].outcome, 'variant_not_priced:ambiguous_rarity')
})

test('migration 0022 keeps claim/complete worker-only', () => {
  const sql = readFileSync(
    new URL('../migrations/0022_price_lookup_queue.sql', import.meta.url), 'utf8')
  assert.match(sql, /assert_scan_worker\(\)/)
  assert.match(sql, /revoke all on function public\.claim_next_price_lookup\(\) from public, anon/)
  assert.match(sql, /revoke all on function public\.complete_price_lookup\(uuid, text, jsonb, jsonb, text\) from public, anon/)
  assert.match(sql, /enable row level security/)
})

test('CardSight runs server-side only, key never in client', () => {
  const supa = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('../src/PriceEstimate.jsx', import.meta.url), 'utf8')
  const edge = readFileSync(new URL(
    '../supabase/functions/cardsight-price-lookup/index.ts', import.meta.url), 'utf8')
  assert.match(supa, /functions\/v1\/cardsight-price-lookup/)
  assert.match(panel, /runCardSightPriceLookup/)
  assert.match(edge, /CARDSIGHT_API_KEY/)
  assert.doesNotMatch(supa + panel, /api\.cardsight\.ai|X-API-Key/)
})

test('price writers use database-valid canonical sale types', () => {
  const edge = readFileSync(new URL(
    '../supabase/functions/cardsight-price-lookup/index.ts', import.meta.url), 'utf8')
  const migration = readFileSync(new URL(
    '../migrations/0029_price_sale_type_fix.sql', import.meta.url), 'utf8')
  assert.match(edge, /\["fixed", "fixed_price"\]/)
  assert.doesNotMatch(edge, /\["fixed", "market"\]/)
  assert.match(migration, /'estimate', 'raw'/)
  assert.match(migration, /when 'market' then 'estimate'/)
  assert.match(migration, /when 'fixed' then 'fixed_price'/)
})
