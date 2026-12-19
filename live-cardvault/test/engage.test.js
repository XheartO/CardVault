import test from 'node:test'
import assert from 'node:assert/strict'
import {
  dayKey, recordCheckIn, computeStreak, pickDailyPack, applyPackToBinder,
  emptyBinder, preferredCategories, centeringCap, estimateGrade, gradingRoi,
  duplicatesFromCollection, normalizeWishlist, tradeSuggestions,
  checklistProgress, shareFileName, loadJSON, saveJSON, KEYS,
} from '../src/features/engage/engage.js'

test('dayKey uses local calendar day', () => {
  assert.equal(dayKey(new Date(2026, 11, 16, 23, 59)), '2026-12-16')
  assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05')
})

test('streak: current counts back from today, alive from yesterday, longest tracked', () => {
  const dates = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14', '2026-12-15', '2026-12-16']
  assert.deepEqual(computeStreak(dates, '2026-12-16'),
    { current: 3, longest: 3, checkedInToday: true, totalDays: 6, lastDate: '2026-12-16' })
  const alive = computeStreak(dates, '2026-12-17')
  assert.equal(alive.current, 3); assert.equal(alive.checkedInToday, false)
  assert.equal(computeStreak(dates, '2026-12-20').current, 0)
  assert.equal(computeStreak([], '2026-12-16').current, 0)
  // duplicates / junk ignored, month boundary handled
  assert.equal(computeStreak(['2026-11-30', '2026-12-01', '2026-12-01', 'junk'], '2026-12-01').current, 2)
})

test('recordCheckIn dedupes and sorts', () => {
  assert.deepEqual(recordCheckIn(['2026-12-15'], '2026-12-16'), ['2026-12-15', '2026-12-16'])
  assert.deepEqual(recordCheckIn(['2026-12-16'], '2026-12-16'), ['2026-12-16'])
})

const pool = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1, subject_name: `Card ${i + 1}`,
  category: i % 3 === 0 ? 'pokemon' : 'basketball', is_rookie: i % 5 === 0,
}))

test('daily pack: deterministic per seed regardless of pool order, 5 unique real pool cards', () => {
  const a = pickDailyPack(pool, { seed: '2026-12-16|user-1', preferredCategories: ['pokemon'] })
  const b = pickDailyPack([...pool].reverse(), { seed: '2026-12-16|user-1', preferredCategories: ['pokemon'] })
  assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id))
  assert.equal(a.length, 5)
  assert.equal(new Set(a.map((c) => c.id)).size, 5)
  const otherDay = pickDailyPack(pool, { seed: '2026-12-17|user-1', preferredCategories: ['pokemon'] })
  assert.notDeepEqual(a.map((c) => c.id), otherDay.map((c) => c.id))
  assert.equal(pickDailyPack(pool.slice(0, 3), { seed: 'x' }).length, 3)
  assert.deepEqual(pickDailyPack([], { seed: 'x' }), [])
})

test('daily pack weighting: preferred category pulls more often across seeds', () => {
  let pokemon = 0; let total = 0
  for (let d = 1; d <= 60; d += 1) {
    const pack = pickDailyPack(pool, { seed: `2026-12-${d}|u`, preferredCategories: ['pokemon'] })
    pokemon += pack.filter((c) => c.category === 'pokemon').length
    total += pack.length
  }
  // Pokemon is 1/3 of pool but weighted 3x, so share should clear 1/2.
  assert.ok(pokemon / total > 0.5, `pokemon share ${pokemon}/${total}`)
})

test('binder: new cards kept, duplicates to XP, same day cannot re-open', () => {
  const pack = pool.slice(0, 5)
  const first = applyPackToBinder(emptyBinder(), pack, '2026-12-16')
  assert.equal(first.newCards.length, 5); assert.equal(first.xpEarned, 0)
  const again = applyPackToBinder(first.binder, pack, '2026-12-16')
  assert.equal(again.alreadyOpened, true)
  assert.equal(Object.keys(again.binder.cards).length, 5)
  const nextDay = applyPackToBinder(first.binder, [pool[0], pool[1], pool[20]], '2026-12-17')
  assert.equal(nextDay.duplicates.length, 2)
  assert.equal(nextDay.newCards.length, 1)
  assert.equal(nextDay.xpEarned, 20)
  assert.equal(nextDay.binder.xp, 20)
  assert.equal(nextDay.binder.cards[pool[0].id].count, 2)
})

test('preferredCategories ranks by owned quantity', () => {
  const coll = [
    { quantity: 1, cards: { category: 'magic' } },
    { quantity: 3, cards: { category: 'pokemon' } },
    { quantity: 1, cards: { category: 'pokemon' } },
    { quantity: 2, cards: { category: 'basketball' } },
  ]
  assert.deepEqual(preferredCategories(coll), ['pokemon', 'basketball'])
  assert.deepEqual(preferredCategories([]), [])
})

test('centering cap follows the worse axis', () => {
  assert.equal(centeringCap(50, 50), 10)
  assert.equal(centeringCap(55, 45), 10)
  assert.equal(centeringCap(60, 50), 9.5)
  assert.equal(centeringCap(50, 35), 9)
  assert.equal(centeringCap(75, 50), 7)
  assert.equal(centeringCap(85, 50), 5)
})

test('grade estimate is a range capped by the weakest factor', () => {
  const gem = estimateGrade({ leftPct: 50, topPct: 50, corners: 'pristine', edges: 'pristine', surface: 'pristine' })
  assert.equal(gem.high, 10); assert.ok(gem.low < gem.high); assert.ok(gem.confidence <= 0.85)
  const dinged = estimateGrade({ leftPct: 50, topPct: 50, corners: 'moderate', edges: 'pristine', surface: 'pristine' })
  assert.equal(dinged.high, 6.5)
  assert.equal(dinged.limitingFactor, 'Corners')
  assert.ok(dinged.confidence < gem.confidence) // disagreement lowers confidence
  assert.ok(dinged.high - dinged.low > gem.high - gem.low) // and widens range
  const offCenter = estimateGrade({ leftPct: 70, topPct: 50, corners: 'pristine', edges: 'pristine', surface: 'pristine' })
  assert.equal(offCenter.high, 8); assert.equal(offCenter.limitingFactor, 'Centering')
  for (const e of [gem, dinged, offCenter]) {
    assert.ok(e.low >= 1 && e.low <= e.mid && e.mid <= e.high && e.high <= 10)
  }
})

test('grading ROI: break-even always, verdict only with graded value', () => {
  assert.deepEqual(gradingRoi({ rawPrice: 50, fee: 25 }), { breakEven: 75, net: null, worthIt: null })
  assert.deepEqual(gradingRoi({ rawPrice: 50, fee: 25, gradedValue: 120 }), { breakEven: 75, net: 45, worthIt: true })
  assert.equal(gradingRoi({ rawPrice: 50, fee: 25, gradedValue: 60 }).worthIt, false)
  assert.equal(gradingRoi({ fee: 25 }).breakEven, null)
})

test('duplicates only from quantity > 1, price map rows or numbers', () => {
  const coll = [
    { quantity: 1, cards: { id: 1, subject_name: 'Solo' } },
    { quantity: 3, cards: { id: 2, subject_name: 'Spare' } },
    { quantity: 2, cards: { id: 3, subject_name: 'NoPrice' } },
  ]
  const dups = duplicatesFromCollection(coll, { 2: { sale_price: '40.00' } })
  assert.deepEqual(dups.map((d) => [d.card.id, d.spare, d.price]), [[2, 2, 40], [3, 1, null]])
})

test('wishlist normalization accepts ids, card_id rows, embedded cards', () => {
  const wants = normalizeWishlist([7, { card_id: 8 }, { id: 9, subject_name: 'Embedded' },
    { cards: { id: 10, subject_name: 'Joined' } }, 7, null, {}], { 8: 12 })
  assert.deepEqual(wants.map((w) => w.card.id), [7, 8, 9, 10])
  assert.equal(wants[1].price, 12)
  assert.deepEqual(normalizeWishlist(null), [])
  assert.deepEqual(normalizeWishlist({ items: [{ card_id: 1 }] }).map((w) => w.card.id), [1])
})

test('trade suggestions: balanced pairs first, lopsided excluded, unknown flagged last', () => {
  const dups = [
    { card: { id: 1, subject_name: 'Give A' }, spare: 1, price: 50 },
    { card: { id: 2, subject_name: 'Give B' }, spare: 1, price: null },
  ]
  const wants = [
    { card: { id: 3, subject_name: 'Want even' }, price: 55 },
    { card: { id: 4, subject_name: 'Want pricey' }, price: 500 },
    { card: { id: 1, subject_name: 'Self' }, price: 50 },
  ]
  const s = tradeSuggestions(dups, wants)
  assert.equal(s[0].get.card.id, 3)
  assert.equal(s[0].fairness, 'Even trade')
  assert.equal(s[0].diff, 5)
  assert.ok(!s.some((x) => x.give.card.id === 1 && x.get.card.id === 4)) // 10x excluded
  assert.ok(!s.some((x) => x.give.card.id === x.get.card.id)) // never self-trade
  assert.equal(s.at(-1).fairness, 'Value unknown — check prices first')
})

test('meetup checklist progress', () => {
  assert.deepEqual(checklistProgress({}), { done: 0, total: 7, complete: false })
  const all = Object.fromEntries(['spot', 'daytime', 'contact', 'timer', 'inspect', 'payment', 'exit'].map((k) => [k, true]))
  assert.equal(checklistProgress(all).complete, true)
})

test('storage helpers round-trip and survive junk; wishlist key is the coordinated one', () => {
  const mem = new Map()
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
  saveJSON(KEYS.binder, { xp: 30 }, storage)
  assert.deepEqual(loadJSON(KEYS.binder, null, storage), { xp: 30 })
  mem.set('bad', '{nope')
  assert.equal(loadJSON('bad', 'fallback', storage), 'fallback')
  assert.equal(KEYS.wishlist, 'iridesmint_wishlist_v1')
})

test('share filename slug', () => {
  assert.equal(shareFileName({ card_number: '57', subject_name: 'Michael Jordan' }), 'slabracadabra-57-michael-jordan.png')
  assert.equal(shareFileName(null), 'slabracadabra-unknown-card.png')
})
