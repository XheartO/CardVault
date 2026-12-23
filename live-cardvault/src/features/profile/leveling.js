// IridesMint dual leveling — pure logic, no React, no network.
//
// Two tracks on one profile (dual-leveling-design-brief.md, Dec 15 2026):
//   collector — server-authoritative today (getMyProgress / progress_sync).
//               The ladder below is only a fallback/preview shape; when the
//               server returns its own ladder, that always wins.
//   seller    — pre-marketplace. There is no seller backend yet, so seller XP
//               here is a local/demo model only: it previews how ranks will
//               be earned from completed, dispute-free sales once the
//               marketplace launches. Nothing in this file may be presented
//               as real seller trust until a server engine backs it.

export const COLLECTOR_RANKS = [
  { rank_no: 1, name: 'Card Cadet', min_xp: 0, flair: '🌱' },
  { rank_no: 2, name: 'Pack Ripper', min_xp: 100, flair: '✨' },
  { rank_no: 3, name: 'Binder Builder', min_xp: 300, flair: '📒' },
  { rank_no: 4, name: 'Set Chaser', min_xp: 700, flair: '🎯' },
  { rank_no: 5, name: 'Slab Scout', min_xp: 1500, flair: '🔍' },
  { rank_no: 6, name: 'Vault Keeper', min_xp: 3000, flair: '🗝️' },
  { rank_no: 7, name: 'Grail Hunter', min_xp: 5500, flair: '🏆' },
  { rank_no: 8, name: 'Mint Mastermind', min_xp: 9000, flair: '💎' },
  { rank_no: 9, name: 'Iridescent Icon', min_xp: 14000, flair: '🌈' },
  { rank_no: 10, name: 'Hobby Hall-of-Famer', min_xp: 22000, flair: '👑' },
]

// Seller ranks mirror the collector ladder's shape (10 ranks, same XP curve)
// so the two tracks feel like one system, but XP never crosses tracks:
// collector grinding must not inflate seller trust, or vice versa.
export const SELLER_RANKS = [
  { rank_no: 1, name: 'Sprout Seller', min_xp: 0, flair: '🌱' },
  { rank_no: 2, name: 'Leaf Lister', min_xp: 100, flair: '🍃' },
  { rank_no: 3, name: 'Budding Broker', min_xp: 300, flair: '🌿' },
  { rank_no: 4, name: 'Trusted Trader', min_xp: 700, flair: '🤝' },
  { rank_no: 5, name: 'Reliable Retailer', min_xp: 1500, flair: '📦' },
  { rank_no: 6, name: 'Shining Shipper', min_xp: 3000, flair: '🚀' },
  { rank_no: 7, name: 'Pristine Purveyor', min_xp: 5500, flair: '✨' },
  { rank_no: 8, name: 'Iridescent Dealer', min_xp: 9000, flair: '🌈' },
  { rank_no: 9, name: 'Mint Merchant', min_xp: 14000, flair: '💎' },
  { rank_no: 10, name: 'Gem Mint Merchant', min_xp: 22000, flair: '👑' },
]

// XP earning table. `dailyCap` is the anti-spam ceiling per local day;
// `note` is the honest rule shown in the UI earning guide.
export const XP_EVENTS = {
  // Collector track (server awards these today; local awards are preview only)
  daily_checkin: { track: 'collector', label: 'Daily check-in', xp: 10, dailyCap: 10, note: 'Once a day — streaks multiply the fun, not the grind.' },
  verified_scan: { track: 'collector', label: 'Verified scan', xp: 8, dailyCap: 24, note: 'Point, shoot, it just knows. Verified identifications only.' },
  collection_add: { track: 'collector', label: 'Add a card to your collection', xp: 10, dailyCap: 40, note: 'Each saved card counts once.' },
  streak_milestone: { track: 'collector', label: '7-day streak milestone', xp: 50, dailyCap: 50, note: 'Awarded when a streak hits a multiple of 7 days.' },
  badge_unlock: { track: 'collector', label: 'Badge unlocked', xp: 0, dailyCap: null, note: 'Badges are recognition only — no bonus XP (server bonus_xp is 0).' },
  // Seller track (pre-marketplace model; earned from sales at launch)
  listing_created: { track: 'seller', label: 'List a card (verified scan + photos)', xp: 5, dailyCap: 25, note: 'Small XP, daily cap — listing spam earns nothing.' },
  sale_completed: { track: 'seller', label: 'Completed sale (buyer confirms / payout clears)', xp: 100, dailyCap: null, note: 'Main seller XP source, scaled by value tier with caps. Distinct buyers only — wash trading earns nothing.' },
  shipped_fast: { track: 'seller', label: 'Ship within 24 hours', xp: 25, dailyCap: null, note: 'Bonus per sale shipped within a day.' },
  rating_five_star: { track: 'seller', label: '5-star buyer rating', xp: 20, dailyCap: null, note: 'Ratings below the trust threshold earn no XP.' },
  first_sale: { track: 'seller', label: 'First sale milestone', xp: 100, dailyCap: null, note: 'One-time milestone bonus.' },
  dispute_lost: { track: 'seller', label: 'Dispute lost', xp: -200, dailyCap: null, note: 'XP penalty plus a flag on the seller badge. XP freezes while a dispute is open.' },
}

export const XP_TABLE = Object.entries(XP_EVENTS).map(([event, def]) => ({ event, ...def }))

/** Seller sale XP by value tier, capped so one whale sale can't buy trust. */
export function saleXpForValue(valueUsd) {
  const v = Number(valueUsd) || 0
  if (v <= 0) return XP_EVENTS.sale_completed.xp
  if (v < 25) return 60
  if (v < 100) return 100
  if (v < 500) return 160
  if (v < 2000) return 240
  return 320 // hard cap per sale
}

const clampXp = (n) => Math.max(0, Math.floor(Number(n) || 0))

/** Rank + progress toward the next rank for an XP total on a ladder. */
export function levelProgress(xp, ladder) {
  const total = clampXp(xp)
  const ranks = [...(ladder || [])].sort((a, b) => a.min_xp - b.min_xp)
  if (!ranks.length) return { xp: total, rank: null, next: null, pct: 0, xpToNext: 0, level: 0, maxLevel: 0 }
  let rank = ranks[0]
  for (const r of ranks) if (total >= r.min_xp) rank = r
  const next = ranks.find((r) => r.min_xp > total) || null
  const span = next ? next.min_xp - rank.min_xp : 0
  const pct = next && span > 0 ? Math.max(0, Math.min(100, Math.round(((total - rank.min_xp) / span) * 100))) : 100
  return {
    xp: total,
    rank,
    next,
    pct,
    xpToNext: next ? next.min_xp - total : 0,
    level: rank.rank_no,
    maxLevel: ranks[ranks.length - 1].rank_no,
  }
}

export const collectorLevel = (xp, ladder = COLLECTOR_RANKS) => levelProgress(xp, ladder)
export const sellerLevel = (xp) => levelProgress(xp, SELLER_RANKS)

/**
 * Normalize a getMyProgress() payload into the shape ProfileHub renders.
 * `source` is 'server' only when the payload is real and ready; otherwise
 * 'fallback' with a clearly-labelled estimate from the collection size so
 * the layout still shows the XP track without inventing server numbers.
 */
export function normalizeCollectorProgress(data, { collectionCount = 0 } = {}) {
  if (data && data.ready) {
    const ladder = (data.ladder && data.ladder.length ? data.ladder : COLLECTOR_RANKS)
    const prog = levelProgress(data.total_xp, ladder)
    return {
      source: 'server',
      ready: true,
      xp: clampXp(data.total_xp),
      dailyXp: clampXp(data.daily_xp),
      collectionXp: clampXp(data.collection_xp),
      todayXp: clampXp(data.today?.xp),
      checkedIn: !!data.today?.checked_in,
      streak: clampXp(data.streak?.current),
      bestStreak: clampXp(data.streak?.longest),
      flair: data.flair || null,
      flairCode: data.flair_code || null,
      badges: data.badges || [],
      ladder,
      // Prefer the server's own rank/next when present.
      rank: data.rank || prog.rank,
      next: data.next_rank !== undefined ? data.next_rank : prog.next,
      pct: prog.pct,
      xpToNext: prog.xpToNext,
      level: (data.rank || prog.rank)?.rank_no || prog.level,
      maxLevel: prog.maxLevel,
    }
  }
  // Fallback estimate: collection adds only (10 XP each, the published rate).
  // Labelled as an estimate everywhere it is shown — never as server XP.
  const estimate = clampXp(collectionCount) * XP_EVENTS.collection_add.xp
  const prog = levelProgress(estimate, COLLECTOR_RANKS)
  return {
    source: 'fallback',
    ready: false,
    xp: estimate,
    dailyXp: 0,
    collectionXp: estimate,
    todayXp: 0,
    checkedIn: false,
    streak: 0,
    bestStreak: 0,
    flair: null,
    flairCode: null,
    badges: data?.badges || [],
    ladder: COLLECTOR_RANKS,
    rank: prog.rank,
    next: prog.next,
    pct: prog.pct,
    xpToNext: prog.xpToNext,
    level: prog.level,
    maxLevel: prog.maxLevel,
  }
}

// ---- Local/demo XP state -------------------------------------------------
// Used for the seller track (no backend yet) and as an XP-event preview hook
// other lanes can call. Persisted per device; `storage` is injectable so the
// logic is node-testable without a browser.

export const LOCAL_XP_KEY = 'iridesmint.profile.localXp.v1'
export const CUSTOMIZATION_KEY = 'iridesmint.profile.customization.v1'

function defaultStorage() {
  try { return globalThis.localStorage || null } catch { return null }
}

export function emptyLocalXpState() {
  return {
    collectorXp: 0,
    sellerXp: 0,
    sellerSales: 0,
    sellerListings: 0,
    fastShips: 0,
    fiveStarRatings: 0,
    disputesOpen: 0,
    disputesLost: 0,
    distinctBuyers: [],
    daily: {}, // { 'YYYY-MM-DD': { event: xpAwardedThatDay } }
    log: [], // most recent first, capped
  }
}

export function readLocalXpState(storage = defaultStorage()) {
  if (!storage) return emptyLocalXpState()
  try {
    const raw = storage.getItem(LOCAL_XP_KEY)
    if (!raw) return emptyLocalXpState()
    return { ...emptyLocalXpState(), ...JSON.parse(raw) }
  } catch { return emptyLocalXpState() }
}

function writeLocalXpState(state, storage) {
  if (!storage) return
  try { storage.setItem(LOCAL_XP_KEY, JSON.stringify(state)) } catch { /* private mode etc. — demo state just won't persist */ }
}

export function resetLocalXp(storage = defaultStorage()) {
  const fresh = emptyLocalXpState()
  writeLocalXpState(fresh, storage)
  return fresh
}

const dayKey = (date) => {
  const d = date instanceof Date ? date : new Date(date || Date.now())
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Pure transition: apply one XP event to a local state.
 * opts: { valueUsd, buyerId, date }
 * Returns { state, xpAwarded, reason } — xpAwarded 0 with a reason when a
 * cap, freeze, or anti-gaming rule blocks the award.
 */
export function applyLocalXpEvent(prev, event, opts = {}) {
  const def = XP_EVENTS[event]
  const state = { ...emptyLocalXpState(), ...prev, daily: { ...(prev?.daily || {}) }, distinctBuyers: [...(prev?.distinctBuyers || [])], log: [...(prev?.log || [])] }
  // Dispute bookkeeping first: an open dispute freezes seller XP.
  // (dispute_opened/resolved carry no XP of their own, so they are not in
  // XP_EVENTS — handle them before the unknown-event check.)
  if (event === 'dispute_opened') {
    state.disputesOpen += 1
    return { state, xpAwarded: 0, reason: 'dispute_opened_xp_frozen' }
  }
  if (event === 'dispute_resolved') {
    state.disputesOpen = Math.max(0, state.disputesOpen - 1)
    return { state, xpAwarded: 0, reason: 'dispute_resolved' }
  }
  if (!def) return { state, xpAwarded: 0, reason: 'unknown_event' }
  if (def.track === 'seller' && state.disputesOpen > 0 && event !== 'dispute_lost') {
    return { state, xpAwarded: 0, reason: 'seller_xp_frozen_dispute_open' }
  }

  let xp = event === 'sale_completed' ? saleXpForValue(opts.valueUsd) : def.xp

  // Anti-wash-trading: a repeat sale to the same buyer earns half, and the
  // distinct-buyer count (what trust badges read) only grows once per buyer.
  let repeatBuyer = false
  if (event === 'sale_completed' && opts.buyerId) {
    repeatBuyer = state.distinctBuyers.includes(String(opts.buyerId))
    if (repeatBuyer) xp = Math.floor(xp / 2)
  }
  if (event === 'first_sale' && state.sellerSales > 1) {
    return { state, xpAwarded: 0, reason: 'milestone_already_earned' }
  }

  // Daily caps (anti-spam), tracked per local day.
  if (def.dailyCap != null && xp > 0) {
    const key = dayKey(opts.date)
    const used = state.daily[key]?.[event] || 0
    xp = Math.max(0, Math.min(xp, def.dailyCap - used))
    if (xp === 0) return { state, xpAwarded: 0, reason: 'daily_cap_reached' }
    state.daily[key] = { ...(state.daily[key] || {}), [event]: used + xp }
  }

  if (def.track === 'collector') state.collectorXp = clampXp(state.collectorXp + xp)
  else state.sellerXp = clampXp(state.sellerXp + xp)

  if (event === 'sale_completed') {
    state.sellerSales += 1
    if (opts.buyerId && !repeatBuyer) state.distinctBuyers.push(String(opts.buyerId))
  }
  if (event === 'listing_created') state.sellerListings += 1
  if (event === 'shipped_fast') state.fastShips += 1
  if (event === 'rating_five_star') state.fiveStarRatings += 1
  if (event === 'dispute_lost') {
    state.disputesLost += 1
    state.disputesOpen = Math.max(0, state.disputesOpen - 1)
  }

  state.log = [{ event, xp, at: (opts.date instanceof Date ? opts.date : new Date(opts.date || Date.now())).toISOString() }, ...state.log].slice(0, 30)
  return { state, xpAwarded: xp, reason: repeatBuyer ? 'repeat_buyer_half_xp' : 'awarded' }
}

/**
 * XP earning hook for other lanes: awardLocalXp('verified_scan'),
 * awardLocalXp('sale_completed', { valueUsd: 120, buyerId }).
 * Local/demo only — collector XP of record is server-awarded, and seller XP
 * becomes real only when the marketplace backend lands. Returns the award
 * plus the new track level so callers can toast "+15 XP · Level 3".
 */
export function awardLocalXp(event, opts = {}) {
  const storage = opts.storage !== undefined ? opts.storage : defaultStorage()
  const { state, xpAwarded, reason } = applyLocalXpEvent(readLocalXpState(storage), event, opts)
  writeLocalXpState(state, storage)
  const def = XP_EVENTS[event]
  const track = def?.track || null
  const totalXp = track === 'seller' ? state.sellerXp : state.collectorXp
  const level = track === 'seller' ? sellerLevel(totalXp) : collectorLevel(totalXp)
  return { event, track, xpAwarded, reason, totalXp, level, source: 'local-demo', state }
}

/** Seller summary for the profile header / trust badge. Always labelled. */
export function sellerSummary(state = emptyLocalXpState()) {
  const prog = sellerLevel(state.sellerXp)
  return {
    source: 'local-demo',
    preMarketplace: true,
    xp: clampXp(state.sellerXp),
    ...prog,
    sales: state.sellerSales || 0,
    listings: state.sellerListings || 0,
    fastShips: state.fastShips || 0,
    fiveStarRatings: state.fiveStarRatings || 0,
    distinctBuyers: (state.distinctBuyers || []).length,
    disputesOpen: state.disputesOpen || 0,
    disputesLost: state.disputesLost || 0,
    frozen: (state.disputesOpen || 0) > 0,
    // Trust badge can never be hidden once selling (profile brief).
    trustBadgeHideable: false,
  }
}

// ---- Profile customization model ------------------------------------------

export const PROFILE_ACCENTS = [
  { id: 'violet', name: 'Iridescent Violet', color: '#8b5cf6' },
  { id: 'mint', name: 'Mint Leaf', color: '#2dd4bf' },
  { id: 'aurora', name: 'Aurora Teal', color: '#22d3ee' },
  { id: 'orchid', name: 'Orchid Pink', color: '#e879f9' },
  { id: 'sapphire', name: 'Sapphire', color: '#60a5fa' },
  { id: 'emerald', name: 'Emerald', color: '#34d399' },
  { id: 'sunset', name: 'Sunset Coral', color: '#fb7185' },
  { id: 'lavender', name: 'Lavender Mist', color: '#a78bfa' },
]

// Banner gradients stay in the black/purple iridescent family — no gold.
export const PROFILE_BANNERS = [
  { id: 'void-violet', name: 'Void Violet', css: 'linear-gradient(135deg,#12081f 0%,#2e1065 55%,#4c1d95 100%)' },
  { id: 'mint-aurora', name: 'Mint Aurora', css: 'linear-gradient(135deg,#06231f 0%,#134e4a 45%,#2e1065 100%)' },
  { id: 'orchid-night', name: 'Orchid Night', css: 'linear-gradient(135deg,#1b0724 0%,#581c87 55%,#86198f 100%)' },
  { id: 'deep-space', name: 'Deep Space', css: 'linear-gradient(135deg,#05050a 0%,#1e1b4b 60%,#312e81 100%)' },
  { id: 'iridescent', name: 'Full Iridescent', css: 'linear-gradient(120deg,#2e1065 0%,#0f766e 35%,#7e22ce 65%,#155e75 100%)' },
  { id: 'emerald-leaf', name: 'Emerald Leaf', css: 'linear-gradient(135deg,#04150f 0%,#065f46 55%,#1e1b4b 100%)' },
]

export const SHOWCASE_MAX = 6
export const PINNED_BADGES_MAX = 3

export function defaultCustomization() {
  return {
    accent: 'violet',
    banner: 'void-violet',
    bio: '',
    favorite: '', // favorite team / player / Pokémon
    goat: '', // GOAT pick
    showcaseIds: [], // collection item ids, ordered
    pinnedBadgeIds: [],
    visibility: { collection: true, showcase: true, badges: true, wishlist: true },
    // sellerTrust is intentionally absent: it is not hideable, ever.
  }
}

const cleanText = (v, max) => String(v || '').slice(0, max)

export function sanitizeCustomization(raw) {
  const d = defaultCustomization()
  if (!raw || typeof raw !== 'object') return d
  return {
    accent: PROFILE_ACCENTS.some((a) => a.id === raw.accent) ? raw.accent : d.accent,
    banner: PROFILE_BANNERS.some((b) => b.id === raw.banner) ? raw.banner : d.banner,
    bio: cleanText(raw.bio, 160),
    favorite: cleanText(raw.favorite, 60),
    goat: cleanText(raw.goat, 60),
    showcaseIds: [...new Set((raw.showcaseIds || []).filter(Boolean).map(String))].slice(0, SHOWCASE_MAX),
    pinnedBadgeIds: [...new Set((raw.pinnedBadgeIds || []).filter(Boolean).map(String))].slice(0, PINNED_BADGES_MAX),
    visibility: {
      collection: raw.visibility?.collection !== false,
      showcase: raw.visibility?.showcase !== false,
      badges: raw.visibility?.badges !== false,
      wishlist: raw.visibility?.wishlist !== false,
    },
  }
}

export function readCustomization(storage = defaultStorage()) {
  if (!storage) return defaultCustomization()
  try {
    const raw = storage.getItem(CUSTOMIZATION_KEY)
    return sanitizeCustomization(raw ? JSON.parse(raw) : null)
  } catch { return defaultCustomization() }
}

export function writeCustomization(custom, storage = defaultStorage()) {
  const clean = sanitizeCustomization(custom)
  if (storage) {
    try { storage.setItem(CUSTOMIZATION_KEY, JSON.stringify(clean)) } catch { /* non-fatal */ }
  }
  return clean
}

/** Toggle an id in a capped ordered list (showcase shelf / pinned badges). */
export function togglePinned(list, id, max) {
  const ids = (list || []).map(String)
  const key = String(id)
  if (ids.includes(key)) return { ids: ids.filter((x) => x !== key), changed: true, full: false }
  if (ids.length >= max) return { ids, changed: false, full: true }
  return { ids: [...ids, key], changed: true, full: false }
}

export const accentById = (id) => PROFILE_ACCENTS.find((a) => a.id === id) || PROFILE_ACCENTS[0]
export const bannerById = (id) => PROFILE_BANNERS.find((b) => b.id === id) || PROFILE_BANNERS[0]
