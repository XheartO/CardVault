import test from 'node:test'
import assert from 'node:assert/strict'
import {
  homeValueSummary, categoryChip, gridCells, dedupeBulkResults, bulkSummary,
  gradeMultiplier, gradedValueEstimate, wishlistDropAlertInputs,
  heatTier, ringGeometry, heatMapGroups, tradeFairness, sanitizeSearchTerm, mergeSearchResults,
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
    snapshots: [{ date: '2026-12-17', value: 200 }, { date: '2026-12-18', value: 250 }],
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
