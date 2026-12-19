import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WISHLIST_EVENT,
  getWishlist, addToWishlist, removeFromWishlist, isWishlisted,
  groupCollectionBySet, missingCards,
  collectionValue, categorySplit, moversFromSales,
  getValueSnapshots, recordValueSnapshot, chartPoints, todayKey,
  getPriceAlerts, addPriceAlert, removePriceAlert, evaluatePriceAlerts,
} from '../src/features/collection/intelligence.js'

const memStorage = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  }
}

const item = (cardId, setId, extra = {}) => ({
  id: `item-${cardId}-${Math.random()}`,
  card_id: cardId,
  quantity: extra.quantity ?? 1,
  cards: {
    id: cardId,
    set_id: setId,
    set_name: extra.setName ?? `Set ${setId}`,
    subject_name: extra.name ?? `Card ${cardId}`,
    card_number: extra.number ?? String(cardId),
    category: extra.category ?? 'basketball',
  },
})

test('wishlist: add dedupes, remove works, ids compare across types', () => {
  const s = memStorage()
  addToWishlist({ cardId: 7, name: 'A', setId: 1 }, s)
  addToWishlist({ id: '7', name: 'A again' }, s) // same card, string id
  addToWishlist({ cardId: 9, name: 'B' }, s)
  assert.equal(getWishlist(s).length, 2)
  assert.equal(isWishlisted('7', s), true)
  assert.equal(isWishlisted(8, s), false)
  removeFromWishlist(7, s)
  assert.deepEqual(getWishlist(s).map((w) => w.cardId), [9])
  addToWishlist({}, s) // no id: no-op, no crash
  assert.equal(getWishlist(s).length, 1)
})

test('wishlist: change dispatches the custom event on window', () => {
  const s = memStorage()
  const seen = []
  globalThis.window = new EventTarget()
  globalThis.window.addEventListener(WISHLIST_EVENT, (e) => seen.push(e.detail.length))
  try {
    addToWishlist({ cardId: 1 }, s)
    removeFromWishlist(1, s)
  } finally {
    delete globalThis.window
  }
  assert.deepEqual(seen, [1, 0])
})

test('set completion: unique cards only, closest-to-complete first', () => {
  const collection = [
    item(1, 'a'), item(2, 'a'), item(2, 'a', { quantity: 3 }), // duplicate copy
    item(3, 'b'),
    item(4, 'c'), item(5, 'c'), item(6, 'c'),
    item(7, null),
  ]
  const groups = groupCollectionBySet(collection, {
    sets: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }],
    totals: { a: 4, b: 10, c: 3 },
  })
  assert.deepEqual(groups.map((g) => g.setId), ['c', 'a', 'b', null])
  const a = groups.find((g) => g.setId === 'a')
  assert.equal(a.ownedCount, 2) // duplicate does not inflate completion
  assert.equal(a.itemCount, 5)
  assert.equal(a.pct, 50)
  assert.equal(a.missingCount, 2)
  assert.equal(groups[0].complete, true)
  const unknown = groups.at(-1)
  assert.equal(unknown.pct, null) // unknown total is not 0%
  assert.equal(unknown.missingCount, null)
})

test('set completion: tie on pct breaks toward fewer missing', () => {
  const collection = [item(1, 'a'), item(2, 'b'), item(3, 'b')]
  const groups = groupCollectionBySet(collection, { totals: { a: 2, b: 4 } }) // both 50%
  assert.deepEqual(groups.map((g) => g.setId), ['a', 'b'])
})

test('missingCards returns catalog rows not owned', () => {
  const setCards = [{ id: 1 }, { id: 2 }, { id: 3 }]
  assert.deepEqual(missingCards(setCards, ['1', 3]).map((c) => c.id), [2])
  assert.deepEqual(missingCards([], [1]), [])
})

test('collectionValue: quantity counts, unpriced excluded and counted', () => {
  const collection = [item(1, 'a', { quantity: 2 }), item(2, 'a'), item(3, 'a')]
  const prices = { 1: { sale_price: 10 }, 2: { sale_price: '5.50' }, 3: null }
  assert.deepEqual(collectionValue(collection, prices), { total: 25.5, pricedCount: 3, unpricedCount: 1 })
  assert.deepEqual(collectionValue([], {}), { total: 0, pricedCount: 0, unpricedCount: 0 })
})

test('categorySplit: value share by category, unpriced still counted', () => {
  const collection = [
    item(1, 'a', { category: 'basketball' }),
    item(2, 'b', { category: 'pokemon' }),
    item(3, 'b', { category: 'pokemon' }),
  ]
  const rows = categorySplit(collection, { 1: { sale_price: 75 }, 2: { sale_price: 25 } })
  assert.equal(rows[0].category, 'basketball')
  assert.equal(rows[0].pct, 75)
  assert.equal(rows[1].count, 2)
  assert.equal(rows[1].pricedCount, 1)
})

test('moversFromSales: needs two sales, splits gainers and losers', () => {
  const collection = [item(1, 'a', { name: 'Up' }), item(2, 'a', { name: 'Down' }), item(3, 'a', { name: 'OneSale' })]
  const sales = {
    1: [{ sale_price: 120 }, { sale_price: 100 }],
    2: [{ sale_price: 40 }, { sale_price: 50 }],
    3: [{ sale_price: 999 }],
  }
  const { gainers, losers } = moversFromSales(collection, sales)
  assert.deepEqual(gainers.map((g) => [g.name, g.changePct]), [['Up', 20]])
  assert.deepEqual(losers.map((l) => [l.name, l.changePct]), [['Down', -20]])
})

test('value snapshots: one honest point per day, sorted, never seeded', () => {
  const s = memStorage()
  assert.deepEqual(getValueSnapshots(s), [])
  recordValueSnapshot({ date: '2026-12-16', value: 100, pricedCount: 2 }, s)
  recordValueSnapshot({ date: '2026-12-15', value: 90 }, s)
  recordValueSnapshot({ date: '2026-12-16', value: 110, pricedCount: 3 }, s) // same day refreshes
  const snaps = getValueSnapshots(s)
  assert.deepEqual(snaps.map((x) => [x.date, x.value]), [['2026-12-15', 90], ['2026-12-16', 110]])
  recordValueSnapshot({ date: '2026-12-17', value: NaN }, s) // rejected
  assert.equal(getValueSnapshots(s).length, 2)
  assert.match(todayKey(new Date(2026, 0, 5)), /^2026-01-05$/)
})

test('chartPoints: empty, single, flat, and normal series', () => {
  assert.deepEqual(chartPoints([]).points, [])
  const one = chartPoints([{ date: '2026-12-16', value: 50 }], { width: 320, height: 120 })
  assert.equal(one.points.length, 1)
  assert.equal(one.points[0].x, 160)
  assert.equal(one.area, '')
  const flat = chartPoints([{ date: 'a', value: 50 }, { date: 'b', value: 50 }], { width: 320, height: 120, padding: 10 })
  assert.equal(flat.points[0].y, flat.points[1].y)
  assert.equal(flat.points[0].y, 60) // mid-chart, not an edge
  const up = chartPoints([{ date: 'a', value: 10 }, { date: 'b', value: 20 }], { width: 320, height: 120, padding: 10 })
  assert.ok(up.points[1].y < up.points[0].y) // higher value draws higher
  assert.ok(up.area.startsWith('M '))
  assert.equal(up.min, 10)
  assert.equal(up.max, 20)
})

test('price alerts: pct threshold both directions, baseline required', () => {
  const s = memStorage()
  const up = addPriceAlert({ cardId: 1, name: 'Up', thresholdPct: 10, baselinePrice: 100 }, s)
  addPriceAlert({ cardId: 2, name: 'DownOnly', thresholdPct: 10, direction: 'below', baselinePrice: 100 }, s)
  addPriceAlert({ cardId: 3, name: 'NoBase', thresholdPct: 10 }, s)
  const evaluated = evaluatePriceAlerts(getPriceAlerts(s), {
    1: { sale_price: 115 },
    2: { sale_price: 115 }, // rose, but alert is below-only
    3: { sale_price: 115 },
  })
  assert.equal(evaluated.find((a) => a.id === up.id).status, 'triggered')
  assert.equal(evaluated[1].status, 'watching')
  assert.equal(evaluated[2].status, 'needs-baseline')
  removePriceAlert(up.id, s)
  assert.equal(getPriceAlerts(s).length, 2)
})

test('price alerts: target price, no-price state, input validation', () => {
  const s = memStorage()
  addPriceAlert({ cardId: '42', name: 'Target', targetPrice: 50 }, s) // default: at-or-below
  addPriceAlert({ cardId: 43, name: 'Ghost', targetPrice: 50, direction: 'above' }, s)
  const [target, ghost] = evaluatePriceAlerts(getPriceAlerts(s), { 42: { sale_price: 50 } })
  assert.equal(target.cardId, 42) // numeric id normalized
  assert.equal(target.status, 'triggered')
  assert.equal(ghost.status, 'no-price')
  assert.equal(ghost.currentPrice, null) // never faked as $0
  assert.throws(() => addPriceAlert({ cardId: 1 }, s), /threshold/)
  assert.throws(() => addPriceAlert({ thresholdPct: 5 }, s), /card/i)
})
