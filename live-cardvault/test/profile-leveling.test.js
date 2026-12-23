import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COLLECTOR_RANKS, SELLER_RANKS, XP_EVENTS, saleXpForValue, levelProgress,
  collectorLevel, sellerLevel, normalizeCollectorProgress, emptyLocalXpState,
  applyLocalXpEvent, awardLocalXp, readLocalXpState, resetLocalXp, sellerSummary,
  sanitizeCustomization, defaultCustomization, togglePinned, SHOWCASE_MAX,
} from '../src/features/profile/leveling.js'
import {
  BADGE_DEFS, BADGE_CATEGORIES, deriveBadgeStats, evaluateBadges, badgeSummary,
} from '../src/features/profile/badges.js'

const fakeStorage = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  }
}

test('both ladders have 10 ranks, Sprout Seller -> Gem Mint Merchant, monotonic XP', () => {
  assert.equal(COLLECTOR_RANKS.length, 10)
  assert.equal(SELLER_RANKS.length, 10)
  assert.equal(SELLER_RANKS[0].name, 'Sprout Seller')
  assert.equal(SELLER_RANKS[9].name, 'Gem Mint Merchant')
  assert.equal(COLLECTOR_RANKS[0].name, 'Card Cadet')
  assert.equal(COLLECTOR_RANKS[9].name, 'Hobby Hall-of-Famer')
  for (const ladder of [COLLECTOR_RANKS, SELLER_RANKS]) {
    assert.equal(ladder[0].min_xp, 0)
    for (let i = 1; i < ladder.length; i++) assert.ok(ladder[i].min_xp > ladder[i - 1].min_xp)
  }
})

test('levelProgress resolves rank, next, pct and top rank', () => {
  const start = sellerLevel(0)
  assert.equal(start.rank.name, 'Sprout Seller')
  assert.equal(start.level, 1)
  assert.equal(start.xpToNext, 100)
  assert.equal(start.pct, 0)

  const mid = sellerLevel(200) // halfway Leaf Lister (100) -> Budding Broker (300)
  assert.equal(mid.rank.name, 'Leaf Lister')
  assert.equal(mid.next.name, 'Budding Broker')
  assert.equal(mid.pct, 50)
  assert.equal(mid.xpToNext, 100)

  const top = collectorLevel(999999)
  assert.equal(top.rank.name, 'Hobby Hall-of-Famer')
  assert.equal(top.next, null)
  assert.equal(top.pct, 100)
  assert.equal(top.xpToNext, 0)

  assert.equal(levelProgress(-50, SELLER_RANKS).xp, 0) // never negative
  assert.equal(levelProgress(10, []).rank, null)
})

test('sale XP scales by value tier and is capped', () => {
  assert.equal(saleXpForValue(10), 60)
  assert.equal(saleXpForValue(50), 100)
  assert.equal(saleXpForValue(250), 160)
  assert.equal(saleXpForValue(1000), 240)
  assert.equal(saleXpForValue(50000), 320)
  assert.equal(saleXpForValue(0), XP_EVENTS.sale_completed.xp)
})

test('normalizeCollectorProgress prefers real server data and its ladder', () => {
  const server = {
    ready: true, total_xp: 450, daily_xp: 120, collection_xp: 330,
    today: { xp: 25, checked_in: true }, streak: { current: 4, longest: 9 },
    rank: { rank_no: 3, name: 'Server Rank', min_xp: 300, flair: '⭐' },
    next_rank: { rank_no: 4, name: 'Next Server Rank', min_xp: 700 },
    ladder: COLLECTOR_RANKS, badges: [{ code: 'x', unlocked: true }],
    flair: '⭐', flair_code: 'rank:3',
  }
  const n = normalizeCollectorProgress(server, { collectionCount: 999 })
  assert.equal(n.source, 'server')
  assert.equal(n.xp, 450)
  assert.equal(n.rank.name, 'Server Rank')
  assert.equal(n.next.name, 'Next Server Rank')
  assert.equal(n.streak, 4)
  assert.equal(n.checkedIn, true)
  assert.equal(n.badges.length, 1)
})

test('normalizeCollectorProgress falls back to a labelled collection estimate', () => {
  for (const data of [null, undefined, { ready: false }]) {
    const n = normalizeCollectorProgress(data, { collectionCount: 12 })
    assert.equal(n.source, 'fallback')
    assert.equal(n.ready, false)
    assert.equal(n.xp, 120) // 12 cards x published 10 XP collection-add rate
    assert.equal(n.rank.name, 'Pack Ripper')
    assert.equal(n.ladder, COLLECTOR_RANKS)
  }
})

test('awardLocalXp persists, respects daily caps, and reports the new level', () => {
  const storage = fakeStorage()
  const first = awardLocalXp('listing_created', { storage, date: new Date('2026-12-16T10:00:00') })
  assert.equal(first.xpAwarded, 5)
  assert.equal(first.track, 'seller')
  assert.equal(first.source, 'local-demo')
  assert.equal(first.level.rank.name, 'Sprout Seller')

  // Listing cap is 25 XP/day: 5 listings earn, the 6th earns nothing.
  let last
  for (let i = 0; i < 5; i++) last = awardLocalXp('listing_created', { storage, date: new Date('2026-12-16T11:00:00') })
  assert.equal(last.xpAwarded, 0)
  assert.equal(last.reason, 'daily_cap_reached')
  assert.equal(readLocalXpState(storage).sellerXp, 25)
  assert.equal(readLocalXpState(storage).sellerListings, 5)

  // Next day the cap resets.
  const nextDay = awardLocalXp('listing_created', { storage, date: new Date('2026-12-17T09:00:00') })
  assert.equal(nextDay.xpAwarded, 5)

  resetLocalXp(storage)
  assert.equal(readLocalXpState(storage).sellerXp, 0)
})

test('seller anti-gaming: repeat buyer half XP, dispute freeze and penalty', () => {
  let s = emptyLocalXpState()
  let r = applyLocalXpEvent(s, 'sale_completed', { valueUsd: 120, buyerId: 'buyer-a' })
  assert.equal(r.xpAwarded, 160)
  s = r.state
  r = applyLocalXpEvent(s, 'sale_completed', { valueUsd: 120, buyerId: 'buyer-a' })
  assert.equal(r.xpAwarded, 80) // wash-trading guard
  assert.equal(r.reason, 'repeat_buyer_half_xp')
  s = r.state
  assert.equal(s.distinctBuyers.length, 1)
  assert.equal(s.sellerSales, 2)

  r = applyLocalXpEvent(s, 'dispute_opened')
  s = r.state
  r = applyLocalXpEvent(s, 'sale_completed', { valueUsd: 120, buyerId: 'buyer-b' })
  assert.equal(r.xpAwarded, 0)
  assert.equal(r.reason, 'seller_xp_frozen_dispute_open')

  r = applyLocalXpEvent(s, 'dispute_lost')
  assert.equal(r.xpAwarded, -200)
  s = r.state
  assert.equal(s.disputesOpen, 0)
  assert.equal(s.disputesLost, 1)
  assert.equal(s.sellerXp, 40) // 160 + 80 - 200, floored at 0

  const summary = sellerSummary(s)
  assert.equal(summary.preMarketplace, true)
  assert.equal(summary.trustBadgeHideable, false)
  assert.equal(summary.frozen, false)
})

test('unknown events award nothing; collector and seller XP never cross', () => {
  const storage = fakeStorage()
  assert.equal(awardLocalXp('nonsense', { storage }).xpAwarded, 0)
  awardLocalXp('verified_scan', { storage })
  const s = readLocalXpState(storage)
  assert.equal(s.collectorXp, 8)
  assert.equal(s.sellerXp, 0)
})

test('customization sanitizes to the iridescent palette and caps pins', () => {
  const d = sanitizeCustomization(null)
  assert.deepEqual(d, defaultCustomization())
  const c = sanitizeCustomization({
    accent: 'gold', banner: 'nope', bio: 'x'.repeat(500),
    showcaseIds: ['a', 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
    visibility: { collection: false, sellerTrust: false },
  })
  assert.equal(c.accent, 'violet') // unknown accent (incl. gold) rejected
  assert.equal(c.banner, 'void-violet')
  assert.equal(c.bio.length, 160)
  assert.equal(c.showcaseIds.length, SHOWCASE_MAX)
  assert.equal(c.visibility.collection, false)
  assert.equal('sellerTrust' in c.visibility, false) // not hideable, not stored

  assert.deepEqual(togglePinned(['a'], 'a', 6), { ids: [], changed: true, full: false })
  assert.deepEqual(togglePinned(['a', 'b'], 'c', 2), { ids: ['a', 'b'], changed: false, full: true })
  assert.deepEqual(togglePinned([], 42, 6).ids, ['42'])
})

test('badge defs cover all five categories and four rarities', () => {
  const cats = new Set(BADGE_DEFS.map((b) => b.category))
  assert.deepEqual([...cats].sort(), BADGE_CATEGORIES.map((c) => c.id).sort())
  const rarities = new Set(BADGE_DEFS.map((b) => b.rarity))
  assert.deepEqual([...rarities].sort(), ['common', 'epic', 'legendary', 'rare'])
  assert.ok(BADGE_DEFS.some((b) => b.hidden))
  assert.equal(new Set(BADGE_DEFS.map((b) => b.id)).size, BADGE_DEFS.length)
})

test('deriveBadgeStats reads real collection counts; seller stats stay honest', () => {
  const collection = [
    { id: '1', quantity: 2, grade_company: 'PSA', grade: '10', cards: { is_rookie: true, year: 1986, set_id: 's1', category_id: 'basketball' } },
    { id: '2', quantity: 1, cards: { is_rookie: false, year: 2024, set_id: 's2', category_id: 'pokemon' } },
    { id: '3', quantity: 1, grade_company: 'CGC', grade: '9', cards: { year: 1999, set_id: 's2', category_id: 'pokemon' } },
  ]
  const stats = deriveBadgeStats({
    collection,
    progress: { bestStreak: 8 },
    seller: sellerSummary(emptyLocalXpState()),
    customization: { bio: 'hi', favorite: 'MJ', goat: 'MJ', showcaseIds: ['1', '2', '3'] },
    profile: { created_at: '2026-12-01T00:00:00Z' },
  })
  assert.equal(stats.collectionCount, 4)
  assert.equal(stats.gradedCount, 3)
  assert.equal(stats.rookieCount, 2)
  assert.equal(stats.vintageCount, 2)
  assert.equal(stats.setCount, 2)
  assert.equal(stats.categoryCount, 2)
  assert.equal(stats.scans, 4)
  assert.equal(stats.scansIsProxy, true) // flagged, UI labels it
  assert.equal(stats.sellerSales, 0)
  assert.equal(stats.profileComplete, 1)
  assert.equal(stats.earlyAdopter, 1)

  const badges = evaluateBadges(stats, [])
  const byId = Object.fromEntries(badges.map((b) => [b.id, b]))
  assert.equal(byId['first-card'].unlocked, true)
  assert.equal(byId['coll-10'].unlocked, false)
  assert.equal(byId['coll-10'].progress, 4)
  assert.equal(byId['coll-10'].pct, 40)
  assert.equal(byId['streak-7'].unlocked, true)
  assert.equal(byId['first-sale'].unlocked, false) // pre-marketplace stays locked
  assert.equal(byId['showcase-curator'].unlocked, true)
  assert.equal(byId['night-owl'].hidden, true)

  const summary = badgeSummary(badges)
  assert.equal(summary.total, BADGE_DEFS.length)
  assert.equal(summary.byCategory.selling.unlocked, 0)
  assert.ok(summary.unlocked > 0)
})

test('server-unlocked badges win over local derivation', () => {
  const badges = evaluateBadges({}, [{ code: 'scan-1000', name: 'Thousand-Shot', unlocked: true, progress: 1000, threshold: 1000, flair: '🎥' }])
  const b = badges.find((x) => x.id === 'scan-1000')
  assert.equal(b.unlocked, true)
  assert.equal(b.serverUnlocked, true)
  assert.equal(b.pct, 100)
})

test('server achievement codes map onto UI badges; XP matches live rules', () => {
  const badges = evaluateBadges({}, [
    { code: 'first_find', unlocked: true, progress: 1, threshold: 1 },
    { code: 'scan_savant', unlocked: true, progress: 100, threshold: 100 },
    { code: 'collection_king', unlocked: true, progress: 100, threshold: 100 },
  ])
  const byId = Object.fromEntries(badges.map((b) => [b.id, b]))
  assert.equal(byId['first-card'].serverUnlocked, true)
  assert.equal(byId['scan-100'].serverUnlocked, true)
  assert.equal(byId['coll-100'].serverUnlocked, true)
  assert.equal(byId['first-card'].xpBonus, 0)
})

test('collector XP table matches live progression_rules (Dec 23 audit)', () => {
  assert.equal(XP_EVENTS.verified_scan.xp, 8)
  assert.equal(XP_EVENTS.verified_scan.dailyCap, 24)
  assert.equal(XP_EVENTS.collection_add.xp, 10)
  assert.equal(XP_EVENTS.collection_add.dailyCap, 40)
  assert.equal(XP_EVENTS.badge_unlock.xp, 0)
})
