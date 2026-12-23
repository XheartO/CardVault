import test from 'node:test'
import assert from 'node:assert/strict'
import {
  homeValueSummary, categoryChip, gridCells, dedupeBulkResults, bulkSummary,
  gradeMultiplier, gradedValueEstimate, wishlistDropAlertInputs,
  heatTier, ringGeometry, heatMapGroups, tradeFairness, sanitizeSearchTerm, mergeSearchResults, snapshotDelta,
} from '../src/features/dec18/dec18.js'

const coll = [
  { card_id: 1, quantity: 2, cards: { id: 1 } },
  { card_id: 2, quantity: 1, cards: { id: 2 } },
  { card_id: 3, quantity: 1, cards: { id: 3 } },
]
const prices = { 1: { sale_price: 100 }, 2: { sale_price: 50 } }

test('home value: total excludes unpriced, change from price_history', () => {
  const s = homeValueSummary(coll, prices, {
    historyRows: [
      { card_id: 1, price: 90, captured_on: '2026-12-16' },
      { card_id: 1, price: 100, captured_on: '2026-12-17' },
      { card_id: 2, price: 50, captured_on: '2026-12-17' },
    ],
    today: '2026-12-18',
  })
  assert.equal(s.total, 250)
  assert.equal(s.pricedCount, 3)
  assert.equal(s.unpricedCount, 1)
  assert.equal(s.change, 20) // (100-90) x qty 2
  assert.equal(s.changeBasis, 'price-history')
})

test('home value: snapshot fallback, and no basis means no fake change', () => {
  const s = homeValueSummary(coll, prices, {
    snapshots: [
      { date: '2026-12-17', value: 200, pricedCount: 3, unpricedCount: 1 },
      { date: '2026-12-18', value: 250, pricedCount: 3, unpricedCount: 1 },
    ],
    today: '2026-12-18',
  })
  assert.equal(s.change, 50)
  assert.equal(s.changeBasis, 'snapshot')
  const none = homeValueSummary(coll, prices, {})
  assert.equal(none.change, null)
  assert.equal(homeValueSummary([], {}, {}).total, 0)
})

test('category chip formats live counts, unknown stays ellipsis', () => {
  assert.equal(categoryChip({ slug: 'pokemon', name: 'Pokémon', count: 3581 }).label, '3,581')
  assert.equal(categoryChip({ slug: 'x', name: 'X' }).label, '…')
})

test('grid cells cover binder page with overlap, capped', () => {
  const cells = gridCells(900, 1200, 3, 3)
  assert.equal(cells.length, 9)
  assert.equal(cells[0].x, 0)
  assert.ok(cells[4].width > 300) // overlap widens inner cells
  assert.ok(cells.every((c) => c.x + c.width <= 900 && c.y + c.height <= 1200))
  assert.equal(gridCells(800, 800, 4, 4).length, 12)
})

test('bulk dedupe keeps most confident, summary values identified only', () => {
  const results = [
    { card: { id: 1 }, confidence: 0.8, price: 10 },
    { card: { id: 1 }, confidence: 0.95, price: 10 },
    { card: { id: 2 }, confidence: 0.9, price: null },
    { card: null, confidence: 0.4 },
  ]
  const { identified, unidentified } = dedupeBulkResults(results)
  assert.equal(identified.length, 2)
  assert.equal(identified[0].confidence, 0.95)
  assert.equal(unidentified.length, 1)
  const sum = bulkSummary(results)
  assert.deepEqual(
    [sum.identifiedCount, sum.unidentifiedCount, sum.totalValue, sum.unpricedCount],
    [2, 1, 10, 1],
  )
})

test('graded estimate: recorded PSA sales win, heuristic labelled otherwise', () => {
  const sales = [
    { grade_company: 'PSA', grade: '10', sale_price: 300 },
    { grade_company: 'PSA', grade: '10', sale_price: 500 },
    { grade_company: 'PSA', grade: '9', sale_price: 150 },
  ]
  const rec = gradedValueEstimate({ rawPrice: 100, grade: 10, sales })
  assert.equal(rec.value, 400)
  assert.equal(rec.basis, 'recorded')
  const est = gradedValueEstimate({ rawPrice: 100, grade: 9, sales: [] })
  assert.equal(est.value, 190)
  assert.equal(est.basis, 'estimate')
  assert.equal(gradedValueEstimate({ rawPrice: null, grade: 9 }).value, null)
  assert.ok(gradeMultiplier(9.25) > gradeMultiplier(9))
  assert.ok(gradeMultiplier(10) > gradeMultiplier(9))
})

test('wishlist drop alerts skip watched and unpriced cards', () => {
  const wishlist = [
    { cardId: 1, name: 'A', cardNumber: '1' },
    { cardId: 2, name: 'B', cardNumber: '2' },
    { cardId: 3, name: 'C', cardNumber: '3' },
  ]
  const { inputs, skippedNoPrice } = wishlistDropAlertInputs(
    wishlist, [{ cardId: 1 }], { 2: { sale_price: 80 } }, 10,
  )
  assert.equal(inputs.length, 1)
  assert.equal(inputs[0].cardId, 2)
  assert.equal(inputs[0].direction, 'below')
  assert.equal(inputs[0].baselinePrice, 80)
  assert.deepEqual(skippedNoPrice, [3])
})

test('heat map tiers, ring geometry, closest first unknown last', () => {
  assert.equal(heatTier(100), 'complete')
  assert.equal(heatTier(80), 'hot')
  assert.equal(heatTier(null), 'unknown')
  const ring = ringGeometry(50, 10)
  assert.ok(Math.abs(ring.dashOffset - ring.circumference / 2) < 1e-9)
  assert.equal(ringGeometry(null).dashOffset, ringGeometry(null).circumference)
  const groups = heatMapGroups([
    { pct: null, missingCount: null }, { pct: 40, missingCount: 6 }, { pct: 90, missingCount: 1 },
  ])
  assert.deepEqual(groups.map((g) => g.pct), [90, 40, null])
})

test('trade fairness meter: shares, verdicts, unpriced honesty', () => {
  const even = tradeFairness([{ price: 100 }], [{ price: 105 }])
  assert.equal(even.verdict, 'Even trade')
  assert.ok(Math.abs(even.giveShare + even.getShare - 100) < 1e-9)
  const lopsided = tradeFairness([{ price: 50 }], [{ price: 200 }])
  assert.match(lopsided.verdict, /your favor/)
  const unknown = tradeFairness([{ price: null }], [{ price: 10 }])
  assert.match(unknown.verdict, /unknown/)
  assert.equal(unknown.give.unpriced, 1)
})

test('home search: sanitize + merge ranks exact number/prefix, dedupes', () => {
  assert.equal(sanitizeSearchTerm('  Jordan, (57)% '), 'Jordan 57')
  const rows = mergeSearchResults([
    [{ id: 1, card_number: '138', subject_name: 'Kobe Bryant' }, { id: 2, card_number: '57', subject_name: 'Michael Jordan' }],
    [{ id: 2, card_number: '57', subject_name: 'Michael Jordan' }, { id: 3, card_number: '57', subject_name: 'Other' }],
  ], '57')
  assert.deepEqual(rows.map((r) => r.id), [2, 3, 1])
  assert.deepEqual(mergeSearchResults([[{ id: 4, subject_name: 'Charizard' }]], 'char').map((r) => r.id), [4])
})

test('trade verdict is incomplete (not a fair/unfair call) when unpriced cards are excluded', () => {
  const f = tradeFairness([{ price: 100 }, { price: null }, { price: null }, { price: null }], [{ price: 100 }])
  assert.match(f.verdict, /^Incomplete — 3 unpriced cards not counted/)
  assert.equal(f.partial, true)
  assert.equal(tradeFairness([{ price: 100 }], [{ price: 100 }]).partial, false)
})

test('snapshot change is like-for-like: adding a card is not a gain', () => {
  const snaps = [{ date: '2026-12-17', value: 200, pricedCount: 2, unpricedCount: 0 }]
  const added = homeValueSummary(
    [{ card_id: 1, quantity: 2 }, { card_id: 2, quantity: 1 }],
    { 1: { sale_price: 100 }, 2: { sale_price: 50 } },
    { snapshots: snaps, today: '2026-12-18' },
  )
  assert.equal(added.total, 250)
  assert.equal(added.change, null) // 2 priced then, 3 now
  const d = snapshotDelta([
    { date: '12-15', value: 100, pricedCount: 1, unpricedCount: 0 },
    { date: '12-16', value: 300, pricedCount: 3, unpricedCount: 0 },
    { date: '12-17', value: 330, pricedCount: 3, unpricedCount: 0 },
  ])
  assert.equal(d.delta, 30)
  assert.equal(d.days, 2)
  assert.equal(snapshotDelta([{ date: 'a', value: 1, pricedCount: 1 }, { date: 'b', value: 9, pricedCount: 2 }]), null)
})

test('price_history change ignores stale or far-apart points', () => {
  const one = [{ card_id: 1, quantity: 1 }]
  const p = { 1: { sale_price: 100 } }
  const far = homeValueSummary(one, p, {
    historyRows: [{ card_id: 1, price: 50, captured_on: '2026-10-01' }, { card_id: 1, price: 100, captured_on: '2026-12-17' }],
    today: '2026-12-18',
  })
  assert.equal(far.change, null)
  const stale = homeValueSummary(one, p, {
    historyRows: [{ card_id: 1, price: 90, captured_on: '2026-11-01' }, { card_id: 1, price: 100, captured_on: '2026-11-02' }],
    today: '2026-12-18',
  })
  assert.equal(stale.change, null)
  const ok = homeValueSummary(one, p, {
    historyRows: [{ card_id: 1, price: 90, captured_on: '2026-12-16' }, { card_id: 1, price: 100, captured_on: '2026-12-17' }],
    today: '2026-12-18',
  })
  assert.equal(ok.change, 10)
})

test('wishlist drop alerts: only drop-capable alerts count as watched', () => {
  const wl = [{ cardId: 1, name: 'A' }, { cardId: 2, name: 'B' }, { cardId: 3, name: 'C' }, { id: 99, name: 'row id only' }]
  const prices = { 1: { sale_price: 10 }, 2: { sale_price: 10 }, 3: { sale_price: 10 }, 99: { sale_price: 10 } }
  const { inputs } = wishlistDropAlertInputs(wl, [
    { cardId: 1, direction: 'above' }, { cardId: 2, direction: 'below' }, { cardId: 3, direction: 'either' },
  ], prices)
  assert.deepEqual(inputs.map((i) => i.cardId), [1]) // 2,3 already watch drops; row-id-only entry ignored
})

test('bulk dedupe records how many photos saw a card', () => {
  const { identified } = dedupeBulkResults([
    { card: { id: 1 }, confidence: 0.7 }, { card: { id: 1 }, confidence: 0.9 }, { card: { id: 1 }, confidence: 0.8 },
  ])
  assert.equal(identified[0].seen, 3)
  assert.equal(identified[0].confidence, 0.9)
})

test('grid cells: 4x4 never silently drops the bottom of the page; overlap is symmetric', () => {
  const cells = gridCells(800, 1200, 4, 4)
  assert.equal(cells.length, 12)
  assert.equal(Math.max(...cells.map((c) => c.y + c.height)), 1200) // reaches page bottom
  const flat = gridCells(900, 900, 3, 1)
  assert.equal(flat[0].width, flat[1].width - Math.round(300 * 0.08)) // edge cell has pad on one side only
})

test('graded estimate needs 2+ recorded sales; one sale falls back to labelled estimate', () => {
  const one = gradedValueEstimate({ rawPrice: 10, grade: 10, sales: [{ grade_company: 'PSA', grade: 10, sale_price: 5000 }] })
  assert.equal(one.basis, 'estimate')
  assert.equal(one.value, 38)
})

test('heat map: closest incomplete first, finished after, unknown last', () => {
  const g = heatMapGroups([
    { pct: 100, missingCount: 0 }, { pct: null }, { pct: 20, missingCount: 8 }, { pct: 70, missingCount: 3 },
  ])
  assert.deepEqual(g.map((x) => x.pct), [70, 20, 100, null])
})
