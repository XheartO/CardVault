// Engagement lane — pure logic (no React, no Supabase, no DOM).
// Everything here is deterministic and unit-tested in test/engage.test.js.
// Local-only state lives in localStorage under the keys below; the one
// coordinated key owned by another lane is the wishlist.

export const KEYS = {
  checkins: 'iridesmint_engage_checkins', // string[] of YYYY-MM-DD (check-in + pack opens)
  scanDates: 'iridesmint_scan_dates', // string[] YYYY-MM-DD, if a scan lane ever writes it
  binder: 'iridesmint_virtual_binder', // { cards, xp, packs }
  meetup: 'iridesmint_meetup_safety', // { checked, contactName, contactPhone, spot }
  wishlist: 'iridesmint_wishlist_v1', // owned elsewhere; we only read it
}

export const VIRTUAL_DUP_XP = 10 // virtual-binder XP per duplicate pull (not account XP)
export const PACK_SIZE = 5

// ---------- storage helpers (storage injectable for tests) ----------
export function loadJSON(key, fallback, storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!s) return fallback
    const raw = s.getItem(key)
    return raw == null ? fallback : JSON.parse(raw)
  } catch { return fallback }
}
export function saveJSON(key, value, storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (s) s.setItem(key, JSON.stringify(value))
    return true
  } catch { return false }
}

// ---------- dates & streaks ----------
/** Local calendar day key, YYYY-MM-DD. */
export function dayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const DAY_MS = 86400000
function dayNum(key) {
  const [y, m, d] = String(key).split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}
export function normalizeDates(dates) {
  return [...new Set((dates || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))))].sort()
}
/** Add today (or a given day) to a check-in list. Returns a new sorted list. */
export function recordCheckIn(dates, today = dayKey()) {
  return normalizeDates([...(dates || []), today])
}
/**
 * Streak from a set of active days. Current streak counts back from today,
 * or from yesterday if today hasn't happened yet (streak still alive).
 */
export function computeStreak(dates, today = dayKey()) {
  const days = normalizeDates(dates)
  const set = new Set(days.map(dayNum))
  const t = dayNum(today)
  const checkedInToday = set.has(t)
  let current = 0
  let cursor = checkedInToday ? t : t - 1
  while (set.has(cursor)) { current += 1; cursor -= 1 }
  let longest = 0; let run = 0; let prev = null
  for (const d of days) {
    const n = dayNum(d)
    run = prev !== null && n === prev + 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = n
  }
  return { current, longest, checkedInToday, totalDays: days.length, lastDate: days.at(-1) || null }
}

// ---------- deterministic RNG + daily pack ----------
export function hashSeed(str) {
  let h = 0x811c9dc5
  for (let i = 0; i < String(str).length; i += 1) {
    h ^= String(str).charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}
export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** Weight for a catalog card in the daily pack: your categories and rookies pull more often. */
export function packWeight(card, preferredCategories = []) {
  let w = 1
  if (card?.is_rookie) w *= 2
  if (card?.category && preferredCategories.includes(card.category)) w *= 3
  return w
}
/**
 * Deterministic weighted draw without replacement (Efraimidis–Spirakis).
 * Same pool (any order) + same seed => same pack, so a day's pack is stable
 * per user. Seed convention: `${dayKey}|${userId}`.
 */
export function pickDailyPack(pool, { seed = '', count = PACK_SIZE, preferredCategories = [] } = {}) {
  const seen = new Set()
  const uniq = (pool || []).filter((c) => c && c.id != null && !seen.has(c.id) && seen.add(c.id))
  const sorted = [...uniq].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  const rng = mulberry32(hashSeed(seed))
  return sorted
    .map((card) => ({ card, key: Math.pow(rng(), 1 / packWeight(card, preferredCategories)) }))
    .sort((a, b) => b.key - a.key)
    .slice(0, Math.max(0, count))
    .map((x) => x.card)
}
export function emptyBinder() { return { cards: {}, xp: 0, packs: {} } }
/**
 * Fold an opened pack into the virtual binder. New cards are kept;
 * duplicates convert to virtual-binder XP. Pure: returns a new binder.
 * binder.cards: { [cardId]: { card, count, firstSeen } }
 * binder.packs: { [dayKey]: cardId[] } — also the "already opened today" record.
 */
export function applyPackToBinder(binder, pack, today = dayKey()) {
  const next = {
    cards: { ...(binder?.cards || {}) },
    xp: binder?.xp || 0,
    packs: { ...(binder?.packs || {}) },
  }
  if (next.packs[today]) return { binder: next, alreadyOpened: true, newCards: [], duplicates: [], xpEarned: 0 }
  const newCards = []; const duplicates = []
  for (const card of pack || []) {
    const existing = next.cards[card.id]
    if (existing) {
      next.cards[card.id] = { ...existing, count: existing.count + 1 }
      duplicates.push(card)
    } else {
      next.cards[card.id] = { card, count: 1, firstSeen: today }
      newCards.push(card)
    }
  }
  const xpEarned = duplicates.length * VIRTUAL_DUP_XP
  next.xp += xpEarned
  next.packs[today] = (pack || []).map((c) => c.id)
  return { binder: next, alreadyOpened: false, newCards, duplicates, xpEarned }
}
/** Categories the user actually collects, most-owned first. */
export function preferredCategories(collection, limit = 2) {
  const counts = new Map()
  for (const it of collection || []) {
    const cat = it?.cards?.category || it?.category
    if (cat) counts.set(cat, (counts.get(cat) || 0) + (it.quantity || 1))
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c)
}

// ---------- grading estimator ----------
export const CONDITION_LEVELS = [
  { value: 'pristine', label: 'Pristine — no visible flaws', cap: 10 },
  { value: 'sharp', label: 'Sharp — a whisper of wear', cap: 9 },
  { value: 'light', label: 'Light wear — visible up close', cap: 8 },
  { value: 'moderate', label: 'Moderate wear — obvious', cap: 6.5 },
  { value: 'heavy', label: 'Heavy wear / damage', cap: 4 },
]
const capOf = (v) => CONDITION_LEVELS.find((l) => l.value === v)?.cap ?? 9
/** Centering cap from the worse axis. leftPct/topPct are the left/top share (50 = dead center). */
export function centeringCap(leftPct, topPct) {
  const dev = Math.max(Math.abs(leftPct - 50), Math.abs(topPct - 50)) // 0..50
  if (dev <= 5) return 10 // 55/45 or better
  if (dev <= 10) return 9.5 // 60/40
  if (dev <= 15) return 9 // 65/35
  if (dev <= 20) return 8 // 70/30
  if (dev <= 25) return 7 // 75/25
  if (dev <= 30) return 6 // 80/20
  return 5
}
const roundHalf = (n) => Math.round(n * 2) / 2
/**
 * Estimated grade RANGE from user-judged inputs. This is a heuristic, not a
 * grader: the weakest factor caps the top of the range, disagreement between
 * factors widens it and lowers confidence. Never a promised grade.
 * Input: { leftPct, topPct, corners, edges, surface } (condition level values)
 */
export function estimateGrade({ leftPct = 50, topPct = 50, corners = 'sharp', edges = 'sharp', surface = 'sharp' } = {}) {
  const factors = [
    { name: 'Centering', cap: centeringCap(leftPct, topPct) },
    { name: 'Corners', cap: capOf(corners) },
    { name: 'Edges', cap: capOf(edges) },
    { name: 'Surface', cap: capOf(surface) },
  ]
  const caps = factors.map((f) => f.cap)
  const high = Math.min(...caps)
  const spread = Math.max(...caps) - high
  // Range widens when factors disagree; floor of half a grade of uncertainty.
  const width = Math.min(3, 0.5 + spread * 0.35)
  const low = Math.max(1, roundHalf(high - width))
  const highR = Math.max(low, roundHalf(high))
  const confidence = Math.max(0.2, Math.min(0.85, 0.85 - spread * 0.09 - (highR - low) * 0.08))
  return {
    low, high: highR, mid: roundHalf((low + highR) / 2),
    confidence: Math.round(confidence * 100) / 100,
    confidenceLabel: confidence >= 0.65 ? 'moderate' : confidence >= 0.45 ? 'low-moderate' : 'low',
    limitingFactor: factors.find((f) => f.cap === high)?.name || null,
    factors,
  }
}
/**
 * Rough "worth grading?" math. gradedValue is the user's expected value at
 * the estimated grade; without it we can't judge ROI, so we only report the
 * break-even graded value needed to cover raw + fee + shipping.
 */
export function gradingRoi({ rawPrice, gradedValue, fee = 25, shipping = 0 } = {}) {
  const raw = Number(rawPrice); const f = Number(fee) || 0; const ship = Number(shipping) || 0
  const graded = Number(gradedValue)
  const breakEven = Number.isFinite(raw) ? raw + f + ship : null
  if (!Number.isFinite(graded) || graded <= 0 || breakEven == null) {
    return { breakEven, net: null, worthIt: null }
  }
  const net = graded - breakEven
  return { breakEven, net, worthIt: net > 0 }
}

// ---------- trade matching (local preview; live matching is marketplace Phase 2) ----------
const priceOf = (id, priceMap) => {
  const p = priceMap?.[id]
  const n = Number(typeof p === 'object' && p !== null ? p.sale_price : p)
  return Number.isFinite(n) && n > 0 ? n : null
}
/** Collection rows with a spare copy (quantity > 1). Card row is it.cards. */
export function duplicatesFromCollection(collection, priceMap = {}) {
  const out = []
  for (const it of collection || []) {
    const card = it?.cards || it
    const qty = Number(it?.quantity) || 1
    if (!card?.id || qty <= 1) continue
    out.push({ card, spare: qty - 1, quantity: qty, price: priceOf(card.id, priceMap) })
  }
  return out
}
/**
 * Normalize whatever the wishlist lane stored under 'iridesmint_wishlist':
 * ids, { card_id }, { id }, or rows with an embedded card ({ cards } / { card }).
 */
export function normalizeWishlist(raw, priceMap = {}) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
  const out = []; const seen = new Set()
  for (const w of list) {
    const card = w?.cards || w?.card || (w && typeof w === 'object' && (w.subject_name || w.name) ? w : null)
    const id = card?.id ?? w?.cardId ?? w?.card_id ?? w?.id ?? (typeof w === 'string' || typeof w === 'number' ? w : null)
    if (id == null || seen.has(id)) continue
    seen.add(id)
    out.push({ card: card || { id }, price: priceOf(id, priceMap) ?? (Number(w?.price) > 0 ? Number(w.price) : null) })
  }
  return out
}
/**
 * Value-balanced 1-for-1 suggestions: your spare duplicate vs a wishlist card.
 * Pairs with both prices known rank by closeness of value; unknown-price
 * pairs are kept but flagged and ranked last. Already-owned wishlist cards
 * (in collection with quantity >= 1 and not a spare-only match) still show —
 * the wishlist is the user's call — but a card never trades for itself.
 */
export function tradeSuggestions(duplicates, wishlist, { maxRatio = 1.6, limit = 12 } = {}) {
  const out = []
  for (const dup of duplicates || []) {
    for (const want of wishlist || []) {
      if (!dup.card?.id || !want.card?.id || dup.card.id === want.card.id) continue
      const a = dup.price; const b = want.price
      if (a != null && b != null) {
        const ratio = Math.max(a, b) / Math.min(a, b)
        if (ratio > maxRatio) continue
        out.push({
          give: dup, get: want, giveValue: a, getValue: b,
          diff: Math.round((b - a) * 100) / 100, ratio,
          fairness: ratio <= 1.15 ? 'Even trade' : ratio <= 1.35 ? 'Close' : 'Lopsided — add a sweetener',
          score: 1 / ratio,
        })
      } else {
        out.push({
          give: dup, get: want, giveValue: a, getValue: b, diff: null, ratio: null,
          fairness: 'Value unknown — check prices first', score: 0,
        })
      }
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit)
}

// ---------- local meetup safety ----------
export const MEETUP_SPOTS = [
  { type: 'Police safe-exchange zone', detail: 'Many stations have a marked, camera-watched exchange spot in the lobby or parking lot. Best first choice.' },
  { type: 'Local card shop', detail: 'Staff and other collectors around, and they can sanity-check the card. Ask first if they mind.' },
  { type: 'Bank lobby / branch', detail: 'Cameras, staff, and you can deposit cash on the spot instead of carrying it home.' },
  { type: 'Busy public place, daytime', detail: 'Coffee shop, mall food court, library entrance — somewhere with people and cameras, never a home address.' },
]
export const MEETUP_CHECKLIST = [
  { id: 'spot', label: 'Picked a public spot (safe-exchange zone or card shop)' },
  { id: 'daytime', label: 'Meeting in daylight / business hours' },
  { id: 'contact', label: 'Told a trusted contact where and when, and who I am meeting' },
  { id: 'timer', label: 'Started the check-in timer below' },
  { id: 'inspect', label: 'Will inspect the card in hand before paying / handing over' },
  { id: 'payment', label: 'Payment method agreed (cash counted in person, or instant transfer confirmed received)' },
  { id: 'exit', label: 'I can walk away — no pressure, no following to a second location' },
]
export const MEETUP_RED_FLAGS = [
  'Wants to move to a private home, car, or second location',
  'Price is far below market and they are rushing you',
  'Refuses a public spot or a safe-exchange zone',
  'Asks you to pay in advance, gift cards, or a "holding deposit"',
  'Profile is brand new, no history, and the story keeps changing',
  'Brings extra people you were not told about',
]
export function checklistProgress(checked, items = MEETUP_CHECKLIST) {
  const done = items.filter((i) => checked?.[i.id]).length
  return { done, total: items.length, complete: done === items.length }
}

// ---------- share card helpers ----------
export function cardDisplayName(card) {
  if (!card) return 'Unknown card'
  const name = card.subject_name || card.name || 'Unknown card'
  return card.card_number ? `#${card.card_number} ${name}` : name
}
export function shareFileName(card) {
  const slug = cardDisplayName(card).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `slabracadabra-${slug || 'card'}.png`
}
