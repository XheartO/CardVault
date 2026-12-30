import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  fetchPokeWalletPrice, isPokeWalletCategory, normalizeCardNumber,
  parsePokeWalletCard, pickExactPokeWalletMatch, PokeWalletGate, wantedFinish,
} from '../supabase/functions/pokewallet-price-lookup/pokewallet.js'
import { friendlyPriceSource, summarizePriceEstimate } from '../src/priceEstimate.js'

const digimon = {
  id: 'card-1', category: 'digimon', name: 'Lightning Paw',
  card_number: 'BT2-097', set_name: 'Revision Pack Cards', metadata: {},
}
const payload = {
  id: 'dgm_abc',
  card_info: {
    name: 'Lightning Paw', set_name: 'Revision Pack Cards', set_code: 'RPC',
    card_number: 'BT2-097 C', product_type: 'card', variants: ['Normal', 'Foil'],
  },
  tcgplayer: {
    url: 'https://www.tcgplayer.com/product/257742/x',
    prices: [
      { sub_type_name: 'Normal', market_price: 0.25, updated_at: '2026-12-29T00:00:00Z' },
      { sub_type_name: 'Foil', market_price: 3.5, updated_at: '2026-12-29T00:00:00Z' },
    ],
  },
  cardmarket: {
    prices: [
      { variant_type: 'normal', trend: 1.27, updated_at: '2026-12-29T00:00:00Z' },
      { variant_type: 'foil', trend: 4.1, updated_at: '2026-12-29T00:00:00Z' },
    ],
  },
}
const fab = {
  id: 'card-2', category: 'flesh-and-blood', name: 'Bravo, Showstopper',
  card_number: 'WTR001', set_name: 'Welcome to Rathe', metadata: {},
}
const fabPayload = {
  id: 'fab_xyz',
  card_info: {
    name: 'Bravo, Showstopper', set_name: 'Welcome to Rathe', set_code: 'WTR',
    card_number: 'WTR001', product_type: 'card',
    variants: ['Normal', 'Rainbow Foil', 'Cold Foil'],
  },
  tcgplayer: {
    prices: [
      { sub_type_name: 'Normal', market_price: 40 },
      { sub_type_name: 'Rainbow Foil', market_price: 120 },
      { sub_type_name: 'Cold Foil', market_price: 900 },
    ],
  },
  cardmarket: { prices: [{ variant_type: 'foil', trend: 100 }] },
}

test('routing covers Digimon and FaB spellings only', () => {
  assert.equal(isPokeWalletCategory('digimon'), true)
  assert.equal(isPokeWalletCategory('flesh-and-blood'), true)
  assert.equal(isPokeWalletCategory('fab'), true)
  assert.equal(isPokeWalletCategory('pokemon'), false)
  assert.equal(isPokeWalletCategory('basketball'), false)
})

test('exact finish: foil prices foil, never normal (and vice versa)', () => {
  const foil = parsePokeWalletCard(payload, digimon, { finish: 'Foil', is_default: false })
  assert.deepEqual(foil.observations.map((o) => [o.currency, o.sale_price]),
    [['USD', 3.5], ['EUR', 4.1]])
  const normal = parsePokeWalletCard(payload, digimon, { finish: 'Normal', is_default: true })
  assert.deepEqual(normal.observations.map((o) => o.sale_price), [0.25, 1.27])
  assert.ok(normal.observations.every((o) => o.sale_type === 'estimate'))
})

test('FaB Rainbow/Cold Foil exact; Cardmarket foil never borrowed', () => {
  const rainbow = parsePokeWalletCard(fabPayload, fab, { finish: 'Rainbow Foil' })
  assert.deepEqual(rainbow.observations.map((o) => [o.source, o.sale_price]),
    [['pokewallet:tcgplayer', 120]])
  const cold = parsePokeWalletCard(fabPayload, fab, { variant_name: 'Cold Foil' })
  assert.equal(cold.observations[0].sale_price, 900)
  // A finish PokéWallet does not price stays pending, no borrowing.
  const missing = parsePokeWalletCard(fabPayload, fab, { finish: 'Extended Art' })
  assert.equal(missing.observations.length, 0)
  assert.match(missing.outcome, /^variant_not_priced:/)
})

test('unnamed non-default variant is pending, not silently Normal', () => {
  assert.equal(wantedFinish({ is_default: false }), null)
  assert.equal(wantedFinish({ is_default: true }), 'normal')
  assert.equal(wantedFinish(null), 'normal')
  assert.equal(wantedFinish({ finish: 'nonfoil' }), 'normal')
  const r = parsePokeWalletCard(payload, digimon, { variant_name: '', is_default: false })
  assert.equal(r.observations.length, 0)
})

test('exact card identity: number rarity suffix, set, sealed, reprints', () => {
  assert.equal(normalizeCardNumber('BT2-097 C'), 'bt2097')
  assert.equal(normalizeCardNumber('WTR001'), 'wtr001')
  const wrongSet = { ...payload, card_info: { ...payload.card_info, set_name: 'Release Special Booster 1.5', set_code: 'BT01-03B' } }
  assert.equal(parsePokeWalletCard(wrongSet, digimon, { finish: 'Normal' }).outcome, 'id_mismatch')
  const sealed = { ...payload, card_info: { ...payload.card_info, product_type: 'sealed' } }
  assert.equal(parsePokeWalletCard(sealed, digimon, { finish: 'Normal' }).observations.length, 0)
  // Ambiguous exact matches are refused outright.
  const dupe = { ...payload, id: 'dgm_other' }
  assert.equal(pickExactPokeWalletMatch(digimon, [payload, dupe]).outcome, 'ambiguous_exact_match')
  assert.equal(pickExactPokeWalletMatch(digimon, [wrongSet]).outcome, 'no_exact_match')
  assert.equal(pickExactPokeWalletMatch(digimon, [wrongSet, payload]).match.id, 'dgm_abc')
})

test('gated disabled without a key: zero network calls', async () => {
  let calls = 0
  const r = await fetchPokeWalletPrice(digimon, { finish: 'Normal' }, {
    apiKey: '', fetchImpl: async () => { calls += 1; throw new Error('must not call') },
  })
  assert.equal(r.status, 'not_configured')
  assert.equal(calls, 0)
})

test('single-card only: search resolves, price read from /cards/:id', async () => {
  const urls = []
  const fetchImpl = async (url, init) => {
    urls.push(url)
    assert.equal(init.headers['X-API-Key'], 'pk_test_fake')
    const body = url.includes('/search') ? { results: [payload] } : payload
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => body }
  }
  const gate = new PokeWalletGate({ minIntervalMs: 0 })
  const r = await fetchPokeWalletPrice(digimon, { finish: 'Foil' },
    { apiKey: 'pk_test_fake', fetchImpl, gate })
  assert.equal(r.status, 'done')
  assert.equal(r.observations[0].sale_price, 3.5)
  assert.equal(urls.length, 2)
  assert.match(urls[0], /\/dgm\/search\?/)
  assert.match(urls[1], /\/dgm\/cards\/dgm_abc$/)
  assert.ok(urls.every((u) => !u.includes('/prices/') && !u.includes('ids=')))
  // Cache: repeat scan spends no quota.
  const again = await fetchPokeWalletPrice(digimon, { finish: 'Foil' },
    { apiKey: 'pk_test_fake', fetchImpl, gate })
  assert.equal(again.cached, true)
  assert.equal(urls.length, 2)
})

test('metadata pokewallet_id skips search (one call)', async () => {
  const urls = []
  const fetchImpl = async (url) => {
    urls.push(url)
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => fabPayload }
  }
  const card = { ...fab, metadata: { pokewallet_id: 'fab_xyz' } }
  const r = await fetchPokeWalletPrice(card, { finish: 'Cold Foil' },
    { apiKey: 'k', fetchImpl, gate: new PokeWalletGate({ minIntervalMs: 0 }) })
  assert.equal(r.status, 'done')
  assert.deepEqual(urls, ['https://api.pokewallet.io/fab/cards/fab_xyz'])
})

test('429 blocks further calls; hourly budget fails honest, no storm', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return { ok: false, status: 429, headers: { get: () => '3600' }, json: async () => ({}) }
  }
  const gate = new PokeWalletGate({ minIntervalMs: 0 })
  const r1 = await fetchPokeWalletPrice(digimon, { finish: 'Normal' },
    { apiKey: 'k', fetchImpl, gate })
  assert.equal(r1.status, 'failed')
  assert.match(r1.attempts.at(-1).outcome, /rate_limited/)
  const r2 = await fetchPokeWalletPrice({ ...digimon, id: 'card-9' }, { finish: 'Normal' },
    { apiKey: 'k', fetchImpl, gate })
  assert.equal(r2.status, 'failed')
  assert.equal(calls, 1) // blocked locally, quota untouched

  const tight = new PokeWalletGate({ minIntervalMs: 0, hourlyBudget: 1 })
  tight.recordCall()
  assert.equal(tight.waitMs(), -1)
})

test('observations flow into priceEstimate as labelled market data', () => {
  const { observations } = parsePokeWalletCard(payload, digimon, { finish: 'Foil' })
  const rows = observations.map((o) => ({ ...o, variant_id: 'v-foil' }))
  const summary = summarizePriceEstimate({
    observations: rows,
    variants: [{ id: 'v-foil', finish: 'Foil', is_default: false }],
    selectedVariantId: 'v-foil',
  })
  assert.equal(summary.headline.estimate, 3.5)
  assert.equal(summary.headline.basis, 'market')
  assert.deepEqual(summary.headline.sources, ['TCGplayer via PokéWallet'])
  assert.equal(friendlyPriceSource('pokewallet:cardmarket'), 'Cardmarket via PokéWallet')
  // Default variant with only foil observations stays pending.
  const pending = summarizePriceEstimate({
    observations: rows,
    variants: [
      { id: 'v-normal', finish: 'Normal', is_default: true },
      { id: 'v-foil', finish: 'Foil', is_default: false },
    ],
    selectedVariantId: 'v-normal',
  })
  assert.equal(pending.headline, null)
})

test('wiring: panel routes Digimon/FaB, key never in client', () => {
  const panel = readFileSync(new URL('../src/PriceEstimate.jsx', import.meta.url), 'utf8')
  assert.match(panel, /isPokeWalletCategory\(card\.category\)/)
  assert.match(panel, /runPokeWalletPriceLookup/)
  assert.match(panel, /Data by/)
  const supa = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  assert.match(supa, /functions\/v1\/pokewallet-price-lookup/)
  assert.doesNotMatch(supa + panel, /POKEWALLET_API_KEY|api\.pokewallet\.io/)
  const edge = readFileSync(
    new URL('../supabase/functions/pokewallet-price-lookup/index.ts', import.meta.url), 'utf8')
  assert.match(edge, /POKEWALLET_API_KEY/)
  assert.match(edge, /not_configured/)
})
