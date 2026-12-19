import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SPOTLIGHT_POOL, todaysSpotlight, phoenixDateKey } from '../src/spotlight.js'

test('spotlight pool is large and cross-category', () => {
  assert.ok(SPOTLIGHT_POOL.length >= 30)
  const cats = new Set(SPOTLIGHT_POOL.map((e) => e.category))
  for (const c of ['basketball', 'pokemon', 'magic', 'onepiece', 'star-wars']) assert.ok(cats.has(c), c)
})

test('daily rotation is stable within a day and changes across days', () => {
  const a = todaysSpotlight(new Date(2026, 11, 18, 9)).map((e) => e.label)
  const b = todaysSpotlight(new Date(2026, 11, 18, 21)).map((e) => e.label)
  const c = todaysSpotlight(new Date(2026, 11, 19, 9)).map((e) => e.label)
  assert.deepEqual(a, b)
  assert.equal(a.length, 8)
  assert.notDeepEqual(a, c)
})

test('seed date is America/Phoenix, not UTC or viewer-local', () => {
  // 2026-12-19T04:30Z is still Dec 18, 9:30pm in Phoenix.
  assert.equal(phoenixDateKey(new Date('2026-12-19T04:30:00Z')), '2026-12-18')
  assert.equal(phoenixDateKey(new Date('2026-12-19T08:00:00Z')), '2026-12-19')
  const evening = todaysSpotlight(new Date('2026-12-19T04:30:00Z')).map((e) => e.label)
  const sameDay = todaysSpotlight(new Date('2026-12-18T17:00:00Z')).map((e) => e.label)
  assert.deepEqual(evening, sameDay)
})

test('rotation is category-diverse (max 3 per category)', () => {
  for (let d = 1; d <= 28; d++) {
    const pick = todaysSpotlight(new Date(2026, 11, d))
    const per = {}
    for (const e of pick) per[e.category] = (per[e.category] || 0) + 1
    assert.ok(Math.max(...Object.values(per)) <= 3, `day ${d}`)
  }
})
