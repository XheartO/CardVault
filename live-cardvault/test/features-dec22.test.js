import test from 'node:test'
import assert from 'node:assert/strict'
import { priceBadge, priceBadgeKind, ageText } from '../src/priceBadge.js'
import { summarizePriceEstimate } from '../src/priceEstimate.js'
import { addScanHistory, getScanHistory, clearScanHistory, timeAgo, HISTORY_MAX } from '../src/features/scanhistory/history.js'
import { quotaState, pauseAt, monthlyCap } from '../supabase/functions/cardsight-price-lookup/quota.js'
import { createQueue, processQueue, memoryStore, isNetworkError, backoffMs, MAX_QUEUE, MAX_ATTEMPTS } from '../src/features/offline/scanQueue.js'

const fakeStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) } }

test('price badge: sold / market / asking / mixed / estimate, never guesses', () => {
  assert.equal(priceBadgeKind({ auction: 3 }), 'sold')
  assert.equal(priceBadgeKind({ market: 2 }), 'market')
  assert.equal(priceBadgeKind({ listing: 1 }), 'asking')
  assert.equal(priceBadgeKind({ auction: 1, market: 1 }), 'mixed')
  assert.equal(priceBadgeKind({}), 'estimate')
  assert.equal(priceBadgeKind(undefined), 'estimate')
  assert.equal(ageText(0), 'today'); assert.equal(ageText(3), '3d old'); assert.equal(ageText(90), '3 mo old'); assert.equal(ageText(null), 'age unknown')
})

test('summary carries sale types so the badge can say what the price is', () => {
  const now = Date.parse('2026-12-22T00:00:00Z')
  const s = summarizePriceEstimate({
    now,
    variants: [{ id: 'v', is_default: true, variant_name: 'Base' }],
    observations: [
      { variant_id: 'v', sale_price: 10, observed_at: '2026-12-20', sale_type: 'auction', source: 'cardsight' },
      { variant_id: 'v', sale_price: 12, observed_at: '2026-12-19', sale_type: 'auction', source: 'cardsight' },
    ],
  })
  const b = priceBadge(s.headline)
  assert.equal(b.kind, 'sold')
  assert.match(b.text, /^Sold · 2d old/)
  assert.equal(priceBadge(null), null)
})

test('scan history: newest first, one per card, capped at 5, per-account', () => {
  const st = fakeStorage()
  for (let i = 1; i <= 7; i += 1) addScanHistory('u1', { cardId: `c${i}`, name: `Card ${i}`, number: i }, st, 1000 + i)
  assert.equal(getScanHistory('u1', st).length, HISTORY_MAX)
  assert.equal(getScanHistory('u1', st)[0].cardId, 'c7')
  addScanHistory('u1', { cardId: 'c5', name: 'Card 5' }, st, 5000)
  const h = getScanHistory('u1', st)
  assert.equal(h[0].cardId, 'c5'); assert.equal(h.filter((x) => x.cardId === 'c5').length, 1)
  assert.deepEqual(getScanHistory('u2', st), [])
  assert.deepEqual(addScanHistory('u1', { name: 'no id' }, st).map((x) => x.cardId), h.map((x) => x.cardId))
  clearScanHistory('u1', st); assert.deepEqual(getScanHistory('u1', st), [])
  assert.equal(timeAgo(0, 90 * 60000), '1h ago')
})

test('quota: pauses at 90% of 750, env cap parsed safely', () => {
  assert.equal(pauseAt(750), 675)
  assert.equal(quotaState({ calls: 674 }).paused, false)
  assert.equal(quotaState({ calls: 675 }).paused, true)
  assert.equal(quotaState({ calls: 100 }).level, 'ok')
  assert.equal(quotaState({ calls: 600 }).level, 'warn')
  assert.equal(quotaState({ calls: 9999 }).pct, 100)
  assert.equal(monthlyCap('abc'), 750); assert.equal(monthlyCap('1000'), 1000); assert.equal(monthlyCap(undefined), 750)
})

test('offline queue: waits when offline, scans oldest first, drops after repeated failures', async () => {
  const store = memoryStore(); const q = createQueue(store)
  await q.add({ blob: 'a', now: 1 }); await q.add({ blob: 'b', now: 2 })
  const seen = []
  let r = await processQueue({ store, isOnline: () => false, scanFn: async () => { seen.push('x') } })
  assert.equal(r.stoppedOffline, true); assert.equal(seen.length, 0); assert.equal(await q.count(), 2)
  r = await processQueue({ store, scanFn: async (it) => { if (it.blob === 'a') throw new TypeError('Failed to fetch'); seen.push(it.blob) } })
  assert.equal(r.stoppedOffline, true); assert.equal(await q.count(), 2) // network error keeps both, stops
  const done = []
  r = await processQueue({ store, scanFn: async (it) => it.blob, onResult: (it, res) => done.push(res) })
  assert.deepEqual(done, ['a', 'b']); assert.equal(await q.count(), 0)
  await q.add({ blob: 'bad', now: 9 }); const dropped = []
  for (let i = 0; i < MAX_ATTEMPTS; i += 1) await processQueue({ store, scanFn: async () => { throw new Error('bad image') }, onDropped: (it) => dropped.push(it.blob) })
  assert.deepEqual(dropped, ['bad']); assert.equal(await q.count(), 0)
})

test('offline queue: size cap and error classification', async () => {
  const store = memoryStore(); const q = createQueue(store)
  for (let i = 0; i < MAX_QUEUE; i += 1) await q.add({ blob: i, now: i })
  await assert.rejects(() => q.add({ blob: 'x' }), /queue is full/)
  assert.ok(isNetworkError(new TypeError('x'))); assert.ok(isNetworkError(new Error('Failed to fetch'))); assert.ok(!isNetworkError(new Error('rls denied')))
  assert.ok(backoffMs(1) < backoffMs(3) && backoffMs(20) === 60000)
})
