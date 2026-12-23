// IridesMint accolade wall — badge definitions + pure evaluation.
//
// Categories and rarity tiers per profile-customization-brief.md (Dec 15
// 2026): scanning / collecting / selling / community / seasonal, with
// common/rare/epic/legendary iridescent treatments and hidden badges.
//
// Honesty rules:
//  - Progress is derived from real counts where we have them (collection
//    props, server progress badges, profile age).
//  - Selling badges read the local/demo seller state and stay locked at 0
//    until the marketplace exists — they are labelled pre-marketplace in UI.
//  - A server-unlocked badge (progress.badges) always counts as unlocked,
//    even if the local derivation can't see the underlying count.

export const BADGE_CATEGORIES = [
  { id: 'scanning', name: 'Scanning', icon: '📸' },
  { id: 'collecting', name: 'Collecting', icon: '🃏' },
  { id: 'selling', name: 'Selling', icon: '🛍️' },
  { id: 'community', name: 'Community', icon: '🤝' },
  { id: 'seasonal', name: 'Seasonal', icon: '🍂' },
]

export const RARITIES = {
  common: { id: 'common', name: 'Common', xpBonus: 0 },
  rare: { id: 'rare', name: 'Rare', xpBonus: 25 },
  epic: { id: 'epic', name: 'Epic', xpBonus: 75 },
  legendary: { id: 'legendary', name: 'Legendary', xpBonus: 200 },
}

// metric: key into the stats object from deriveBadgeStats().
// serverCodes: progress.badges codes that also unlock this badge, if the
// server ever names them differently — matching is by code or exact name.
export const BADGE_DEFS = [
  // Scanning — verified scans only. `scans` comes from server stats when
  // available; until then saved collection cards are the visible proxy and
  // the UI says so.
  { id: 'first-scan', serverCodes: ['first_scan'], category: 'scanning', name: 'First Scan', icon: '📸', rarity: 'common', metric: 'scans', threshold: 1, description: 'Verify your first card scan.' },
  { id: 'scan-25', category: 'scanning', name: 'Sharp Eye', icon: '👁️', rarity: 'common', metric: 'scans', threshold: 25, description: '25 verified scans.' },
  { id: 'scan-100', serverCodes: ['scan_savant'], category: 'scanning', name: 'Scan Century', icon: '💯', rarity: 'rare', metric: 'scans', threshold: 100, description: '100 verified scans.' },
  { id: 'scan-1000', category: 'scanning', name: 'Thousand-Shot', icon: '🎥', rarity: 'epic', metric: 'scans', threshold: 1000, description: '1,000 verified scans.' },
  { id: 'slab-scanner', category: 'scanning', name: 'Slab Scanner', icon: '🧊', rarity: 'rare', metric: 'gradedCount', threshold: 5, description: 'Save 5 graded slabs to your collection.' },
  { id: 'streak-7', serverCodes: ['streak_seeker','week_warrior'], category: 'scanning', name: 'Week Strong', icon: '🔥', rarity: 'rare', metric: 'bestStreak', threshold: 7, description: 'Reach a 7-day check-in streak.' },
  { id: 'streak-30', serverCodes: ['streak_supreme','monthly_master'], category: 'scanning', name: 'Month of Mint', icon: '🌙', rarity: 'epic', metric: 'bestStreak', threshold: 30, description: 'Reach a 30-day check-in streak.' },

  // Collecting — derived directly from the collection prop.
  { id: 'first-card', serverCodes: ['first_find'], category: 'collecting', name: 'First Card', icon: '🌱', rarity: 'common', metric: 'collectionCount', threshold: 1, description: 'Save your first card.' },
  { id: 'coll-10', serverCodes: ['binder_beginnings'], category: 'collecting', name: 'Binder Starter', icon: '📒', rarity: 'common', metric: 'collectionCount', threshold: 10, description: '10 cards in your collection.' },
  { id: 'coll-50', serverCodes: ['collection_climber'], category: 'collecting', name: 'Shelf Builder', icon: '🗄️', rarity: 'rare', metric: 'collectionCount', threshold: 50, description: '50 cards in your collection.' },
  { id: 'coll-100', serverCodes: ['collection_king'], category: 'collecting', name: 'Century Vault', icon: '🏦', rarity: 'epic', metric: 'collectionCount', threshold: 100, description: '100 cards in your collection.' },
  { id: 'coll-500', serverCodes: ['collection_legend'], category: 'collecting', name: 'The Vault', icon: '👑', rarity: 'legendary', metric: 'collectionCount', threshold: 500, description: '500 cards in your collection.' },
  { id: 'rookie-hunter', category: 'collecting', name: 'Rookie Hunter', icon: '⭐', rarity: 'rare', metric: 'rookieCount', threshold: 10, description: 'Own 10 rookie cards.' },
  { id: 'vintage-hunter', category: 'collecting', name: 'Vintage Hunter', icon: '🕰️', rarity: 'epic', metric: 'vintageCount', threshold: 5, description: 'Own 5 cards from before 1990.' },
  { id: 'category-master', category: 'collecting', name: 'Category Master', icon: '🌈', rarity: 'epic', metric: 'categoryCount', threshold: 4, description: 'Collect across 4 card categories.' },
  { id: 'set-explorer', category: 'collecting', name: 'Set Explorer', icon: '🧭', rarity: 'rare', metric: 'setCount', threshold: 10, description: 'Own cards from 10 different sets.' },
  { id: 'graded-25', category: 'collecting', name: 'Slab Wall', icon: '🧱', rarity: 'epic', metric: 'gradedCount', threshold: 25, description: 'Own 25 graded cards.' },

  // Selling — pre-marketplace; locked until real sales exist.
  { id: 'first-sale', category: 'selling', name: 'First Sale', icon: '🎉', rarity: 'common', metric: 'sellerSales', threshold: 1, description: 'Complete your first marketplace sale.' },
  { id: 'sales-10', category: 'selling', name: 'Getting Rolling', icon: '🛞', rarity: 'rare', metric: 'sellerSales', threshold: 10, description: '10 completed sales.' },
  { id: 'sales-50', category: 'selling', name: 'Shop Keeper', icon: '🏪', rarity: 'epic', metric: 'sellerSales', threshold: 50, description: '50 completed sales.' },
  { id: 'sales-100', category: 'selling', name: 'Century Seller', icon: '💎', rarity: 'legendary', metric: 'sellerSales', threshold: 100, description: '100 completed sales.' },
  { id: 'fast-shipper', category: 'selling', name: 'Fast Shipper', icon: '🚀', rarity: 'rare', metric: 'fastShips', threshold: 10, description: 'Ship 10 sales within 24 hours.' },
  { id: 'five-star', category: 'selling', name: 'Five-Star Favorite', icon: '🌟', rarity: 'epic', metric: 'fiveStarRatings', threshold: 10, description: 'Earn 10 five-star buyer ratings.' },
  { id: 'zero-dispute', category: 'selling', name: 'Clean Record', icon: '🕊️', rarity: 'legendary', metric: 'cleanSales', threshold: 25, description: '25 completed sales with zero lost disputes.' },

  // Community
  { id: 'early-adopter', category: 'community', name: 'Early Adopter', icon: '🌅', rarity: 'rare', metric: 'earlyAdopter', threshold: 1, description: 'Joined IridesMint in its first season.' },
  { id: 'profile-complete', category: 'community', name: 'Identity Minted', icon: '🪪', rarity: 'common', metric: 'profileComplete', threshold: 1, description: 'Fill in your bio, favorite, and GOAT pick.' },
  { id: 'showcase-curator', category: 'community', name: 'Showcase Curator', icon: '🖼️', rarity: 'common', metric: 'showcaseCount', threshold: 3, description: 'Pin 3 cards to your showcase shelf.' },
  { id: 'helpful-reviewer', category: 'community', name: 'Helpful Reviewer', icon: '💬', rarity: 'rare', metric: 'helpfulReviews', threshold: 10, description: '10 reviews marked helpful by other collectors.' },
  { id: 'founding-og', category: 'community', name: 'Founding OG', icon: '🍃', rarity: 'legendary', metric: 'foundingOg', threshold: 1, description: 'Started in season zero — here from the beginning.' },
  { id: 'beta-tester', category: 'community', name: 'Beta Insignia', icon: '🧪', rarity: 'epic', metric: 'betaTester', threshold: 1, description: 'Closed-beta tester who helped test IridesMint before launch.' },
  { id: 'founder', category: 'community', name: 'Founder', icon: '👑', rarity: 'legendary', metric: 'founder', threshold: 1, hidden: true, description: 'Creator of IridesMint. One-of-one, server-granted.' },

  // Seasonal / hidden — dated, limited-time, or secret.
  { id: 'launch-season', category: 'seasonal', name: 'Launch Season', icon: '🍃', rarity: 'rare', metric: 'launchSeason', threshold: 1, description: 'Collected during the IridesMint launch season.' },
  { id: 'mint-festival', category: 'seasonal', name: 'Mint Festival', icon: '🎪', rarity: 'epic', metric: 'mintFestival', threshold: 1, description: 'Took part in a Mint Festival event.' },
  { id: 'night-owl', category: 'seasonal', name: 'Night Owl', icon: '🦉', rarity: 'rare', metric: 'nightScans', threshold: 5, hidden: true, description: 'Some cards only come out after dark…' },
]

const num = (v) => Math.max(0, Math.floor(Number(v) || 0))

/**
 * Derive badge stats from real inputs.
 * collection: collection_items rows ({ id, card_id, quantity, grade_company,
 *   grade, cards: { is_rookie, year, set_id, category_id } }) — public-row
 *   shapes ({ collection_item_id, ... }) also tolerated.
 * progress: normalized collector progress (see leveling.js) or raw server data.
 * seller: sellerSummary() / local XP state.
 * customization, profile: for community badges.
 */
export function deriveBadgeStats({ collection = [], progress = null, seller = null, customization = null, profile = null } = {}) {
  const items = Array.isArray(collection) ? collection : []
  let collectionCount = 0
  let gradedCount = 0
  let rookieCount = 0
  let vintageCount = 0
  const sets = new Set()
  const categories = new Set()
  for (const it of items) {
    const qty = Math.max(1, num(it?.quantity) || 1)
    collectionCount += qty
    const card = it?.cards || it || {}
    if ((it?.grade_company && it?.grade) || it?.is_graded) gradedCount += qty
    if (card.is_rookie) rookieCount += qty
    const year = Number(card.year || card.season_start_year) || null
    if (year && year < 1990) vintageCount += qty
    if (card.set_id) sets.add(String(card.set_id))
    else if (it?.set_name || card.set_name) sets.add(String(it?.set_name || card.set_name))
    if (card.category_id) categories.add(String(card.category_id))
    else if (card.category) categories.add(String(card.category))
  }

  const serverScans = progress?.scanCount ?? progress?.scan_count ?? progress?.stats?.scans
  const scansKnown = serverScans !== undefined && serverScans !== null
  const sellerSales = num(seller?.sales ?? seller?.sellerSales)
  const disputesLost = num(seller?.disputesLost)
  const created = profile?.created_at ? new Date(profile.created_at) : null
  // "First season" = joined before the marketplace era; anyone with an
  // account today qualifies, which is exactly the point of the badge.
  const earlyAdopter = created && !Number.isNaN(created.getTime()) ? 1 : 0
  const profileComplete = customization?.bio && customization?.favorite && customization?.goat ? 1 : 0

  return {
    collectionCount,
    uniqueCards: items.length,
    gradedCount,
    rookieCount,
    vintageCount,
    setCount: sets.size,
    categoryCount: categories.size,
    // Proxy flagged so the UI can say "based on saved cards" honestly.
    scans: scansKnown ? num(serverScans) : collectionCount,
    scansIsProxy: !scansKnown,
    bestStreak: num(progress?.bestStreak ?? progress?.streak?.longest),
    sellerSales,
    fastShips: num(seller?.fastShips),
    fiveStarRatings: num(seller?.fiveStarRatings),
    cleanSales: disputesLost > 0 ? 0 : sellerSales,
    earlyAdopter,
    launchSeason: earlyAdopter,
    profileComplete,
    showcaseCount: (customization?.showcaseIds || []).length,
    helpfulReviews: 0, // no reviews backend yet
    foundingOg: profile?.is_og ? 1 : 0, // server-granted season-zero flag (0018)
    betaTester: profile?.is_beta_tester ? 1 : 0, // server-granted closed-beta flag (0018)
    founder: profile?.is_founder ? 1 : 0, // one-of-one server-granted Founder flag (0021)
    mintFestival: 0, // no seasonal events have run yet
    nightScans: 0, // hidden; needs scan timestamps from the server
  }
}

/**
 * Evaluate every badge against stats. Server badges (progress.badges:
 * [{ code, name, unlocked, progress, threshold, flair }]) merge in: a
 * server unlock wins, and server progress fills gaps local stats can't see.
 */
export function evaluateBadges(stats = {}, serverBadges = []) {
  const server = Array.isArray(serverBadges) ? serverBadges : []
  const byKey = new Map()
  for (const b of server) {
    if (b?.code) byKey.set(String(b.code), b)
    if (b?.name) byKey.set(String(b.name).toLowerCase(), b)
  }
  return BADGE_DEFS.map((def) => {
    const srv = byKey.get(def.id) || byKey.get(def.name.toLowerCase())
      || (def.serverCodes || []).map((c) => byKey.get(c)).find(Boolean) || null
    const localProgress = num(stats[def.metric])
    const progress = Math.min(def.threshold, Math.max(localProgress, srv ? num(srv.progress) : 0))
    const unlocked = progress >= def.threshold || !!srv?.unlocked
    return {
      ...def,
      icon: srv?.flair && unlocked ? srv.flair : def.icon,
      progress: unlocked ? def.threshold : progress,
      pct: def.threshold > 0 ? Math.round(((unlocked ? def.threshold : progress) / def.threshold) * 100) : 100,
      unlocked,
      serverUnlocked: !!srv?.unlocked,
      xpBonus: 0, // live progression_achievements bonus_xp = 0 (Dec 23 audit)
    }
  })
}

export function badgeSummary(badges = []) {
  const byCategory = {}
  for (const c of BADGE_CATEGORIES) byCategory[c.id] = { ...c, total: 0, unlocked: 0 }
  let unlocked = 0
  for (const b of badges) {
    if (byCategory[b.category]) {
      byCategory[b.category].total += 1
      if (b.unlocked) byCategory[b.category].unlocked += 1
    }
    if (b.unlocked) unlocked += 1
  }
  return { total: badges.length, unlocked, byCategory }
}
