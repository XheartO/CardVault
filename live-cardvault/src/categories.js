// Pure helpers for category grouping and balanced shelves. No network, no
// React — everything here works on rows already loaded from Supabase, and
// never invents a category, set, card or count.

/** `categories.sport === 'tcg'` marks trading card games; everything else is a sport. */
export const GROUPS = [
  { key: 'sports', label: 'Sports cards' },
  { key: 'tcg', label: 'Trading card games' },
]

export function groupKeyOf(category) {
  return category && category.sport === 'tcg' ? 'tcg' : 'sports'
}

/** Sets that belong to a category, oldest first, ties by name. */
export function setsForCategory(sets, category) {
  return (sets || [])
    .filter((s) => s.category_id === category.id)
    .sort((a, b) => (a.season_start_year ?? 0) - (b.season_start_year ?? 0) || String(a.name || '').localeCompare(String(b.name || '')))
}

/**
 * Categories grouped Sports / TCG, each category carrying its own sets.
 * Categories with no sets are kept (they still exist in the catalog) but sort
 * last; ordering within a group is by set count, then name.
 */
export function groupCategories(categories, sets) {
  const out = GROUPS.map((g) => ({ ...g, categories: [] }))
  for (const c of categories || []) {
    const own = setsForCategory(sets, c)
    out.find((g) => g.key === groupKeyOf(c)).categories.push({ ...c, sets: own })
  }
  for (const g of out) {
    g.categories.sort((a, b) => b.sets.length - a.sets.length || String(a.name).localeCompare(String(b.name)))
  }
  return out.filter((g) => g.categories.length > 0)
}

/** Distinct manufacturers in a set list, for the per-category brand dropdown. */
export function manufacturersOf(sets) {
  return [...new Set((sets || []).map((s) => s.manufacturer).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

/** Distinct seasons (newest first) for the per-category season dropdown. */
export function seasonsOf(sets) {
  const seen = new Map()
  for (const s of sets || []) if (s.season) seen.set(s.season, s.season_start_year ?? 0)
  return [...seen.entries()].sort((a, b) => b[1] - a[1] || String(b[0]).localeCompare(String(a[0]))).map(([k]) => k)
}

export function filterSets(sets, { manufacturer = '', season = '' } = {}) {
  return (sets || []).filter((s) => (!manufacturer || s.manufacturer === manufacturer) && (!season || s.season === season))
}

/**
 * Take up to `n` items from each list, alternating, so neither list leads the
 * other. If one runs short the other is NOT padded past `n` — equal weight
 * matters more than filling the shelf.
 */
export function interleaveEqual(a, b, n) {
  const k = Math.min(n, a.length, b.length)
  const out = []
  for (let i = 0; i < k; i++) out.push(a[i], b[i])
  return out
}

/**
 * Round-robin across several lists (e.g. one per sport) taking at most `n`
 * items total, so a huge category (basketball) cannot crowd out small ones.
 */
export function roundRobin(lists, n) {
  const out = []
  const seen = new Set()
  let i = 0
  while (out.length < n && lists.some((l) => i < l.length)) {
    for (const l of lists) {
      if (out.length >= n) break
      const item = l[i]
      if (item && !seen.has(item.id)) { seen.add(item.id); out.push(item) }
    }
    i++
  }
  return out
}

/** Which categories a Home filter value selects. value: 'all'|'sports'|'tcg'|<category slug>. */
export function categoriesForFilter(categories, value) {
  if (!value || value === 'all') return categories
  if (value === 'sports' || value === 'tcg') return categories.filter((c) => groupKeyOf(c) === value)
  return categories.filter((c) => c.slug === value)
}

/** The five sports categories. Rookie cards are a sports concept; every
 * other catalog category (Pokémon, Magic, Yu-Gi-Oh!, Lorcana, One Piece,
 * Digimon, Flesh and Blood, Star Wars, Dragon Ball) is non-sports and
 * must never show a Rookies pane/label/filter in Explore. */
export const SPORT_CATEGORY_SLUGS = ['basketball', 'football', 'baseball', 'hockey', 'soccer']
export const NON_SPORT_CATEGORY_SLUGS = [
  'pokemon', 'magic', 'yugioh', 'lorcana', 'onepiece', 'one-piece',
  'digimon', 'flesh-and-blood', 'flesh_and_blood', 'fab',
  'star-wars', 'star_wars', 'dragon-ball', 'dragon_ball', 'dragonball',
  'dragon-ball-masters', 'dragon-ball-fusion-world', 'dragon-ball-historical-ccg',
]

export function isSportsCategory(category) {
  const slug = String(typeof category === 'string' ? category : category?.slug || '').toLowerCase()
  if (NON_SPORT_CATEGORY_SLUGS.includes(slug)) return false
  if (SPORT_CATEGORY_SLUGS.includes(slug)) return true
  // Unknown future categories: trust an explicit sport field, but a TCG
  // marker always wins. No marker means no rookie UI (fail honest).
  const sport = String(category?.sport || '').toLowerCase()
  return !!sport && sport !== 'tcg'
}

/** Explore panes for one category, in display order. Clicking a category
 * lands on its newest cards (most recently added to the catalog — the
 * honest, reliable ordering we have; no invented "trending" ranking).
 * Sets is a subcategory tab at the top, and Rookies stays sports-only. */
export function categoryPanes(category) {
  return isSportsCategory(category)
    ? [['new', 'Newest'], ['sets', 'Sets'], ['rookies', 'Rookies']]
    : [['new', 'Newest'], ['sets', 'Sets']]
}

export function defaultCategoryPane() {
  return 'new'
}
