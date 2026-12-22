// Dec 18 feature lane — pure logic, unit-tested in test/dec18.test.js.
// Honesty rules: unpriced cards are counted, never $0; estimates are
// labelled estimates; unknown totals stay unknown.

const num = (v) => {
  const n = Number(v?.sale_price ?? v?.price ?? v)
  return Number.isFinite(n) && n > 0 ? n : null
}
const cardIdOf = (item) => item?.card_id ?? item?.cards?.id ?? item?.id ?? null
const qtyOf = (item) => Math.max(1, Number(item?.quantity) || 1)

// ---- 2. Home collection value header ----
/**
 * Total + change. Change prefers price_history rows (real daily points):
 * compare each card's latest point vs its previous captured day, only for
 * cards present on both days. Falls back to local daily snapshots
 * (previous recorded day vs today). No basis -> change null, never faked.
 * historyRows: [{ card_id, price, captured_on }] any order.
 * snapshots: [{ date, value }] ascending.
 */
export function homeValueSummary(collection, prices, { historyRows = [], snapshots = [], today = null } = {}) {
  let total = 0
  let pricedCount = 0
  let unpricedCount = 0
  const qtyByCard = new Map()
  for (const item of collection || []) {
    const cid = cardIdOf(item)
    const qty = qtyOf(item)
    if (cid != null) qtyByCard.set(String(cid), (qtyByCard.get(String(cid)) || 0) + qty)
    const p = num(prices?.[item?.id]) ?? num(prices?.[cid])
    if (p == null) unpricedCount += qty
    else { total += p * qty; pricedCount += qty }
  }

  // price_history basis
  const byCard = new Map()
  for (const row of historyRows || []) {
    const price = num(row?.price)
    if (row?.card_id == null || price == null || !row?.captured_on) continue
    const key = String(row.card_id)
    if (!byCard.has(key)) byCard.set(key, new Map())
    byCard.get(key).set(String(row.captured_on), price) // one point per day
  }
  let histChange = 0
  let histCards = 0
  let histBase = 0
  for (const [cid, days] of byCard) {
    const qty = qtyByCard.get(cid)
    if (!qty) continue
    const dates = [...days.keys()].sort()
    if (dates.length < 2) continue
    const latest = days.get(dates.at(-1))
    const prev = days.get(dates.at(-2))
    histChange += (latest - prev) * qty
    histBase += prev * qty
    histCards += qty
  }
  if (histCards > 0 && histBase > 0) {
    return {
      total, pricedCount, unpricedCount,
      change: histChange, changePct: (histChange / histBase) * 100,
      changeBasis: 'price-history', changeCards: histCards,
    }
  }

  // local snapshot basis: last snapshot before today vs current total
  const prior = (snapshots || []).filter((s) => s && Number.isFinite(Number(s.value)) && (!today || s.date < today))
  if (prior.length && pricedCount > 0) {
    const base = Number(prior.at(-1).value)
    if (base > 0) {
      return {
        total, pricedCount, unpricedCount,
        change: total - base, changePct: ((total - base) / base) * 100,
        changeBasis: 'snapshot', changeCards: pricedCount, changeSince: prior.at(-1).date,
      }
    }
  }
  return { total, pricedCount, unpricedCount, change: null, changePct: null, changeBasis: null, changeCards: 0 }
}

// ---- 3. Explore category chips ----
export function categoryChip(cat) {
  const count = Number(cat?.count)
  return {
    slug: cat?.slug,
    name: cat?.name || cat?.slug || 'Category',
    count: Number.isFinite(count) && count >= 0 ? count : null,
    label: Number.isFinite(count) && count >= 0 ? count.toLocaleString('en-US') : '…',
  }
}

// ---- 4. Bulk scan (binder grid crops + multi-photo queue) ----
export const BULK_MAX_CELLS = 12
/** Grid crop rectangles with overlap so card edges survive the cut. */
export function gridCells(width, height, cols, rows, overlap = 0.08) {
  const c = Math.max(1, Math.min(4, Math.floor(cols) || 1))
  const r = Math.max(1, Math.min(4, Math.floor(rows) || 1))
  const cellW = width / c
  const cellH = height / r
  const padX = cellW * overlap
  const padY = cellH * overlap
  const cells = []
  for (let row = 0; row < r; row += 1) {
    for (let col = 0; col < c; col += 1) {
      const x = Math.max(0, Math.round(col * cellW - padX))
      const y = Math.max(0, Math.round(row * cellH - padY))
      cells.push({
        index: cells.length, row, col, x, y,
        width: Math.min(width - x, Math.round(cellW + padX * 2)),
        height: Math.min(height - y, Math.round(cellH + padY * 2)),
      })
    }
  }
  return cells.slice(0, BULK_MAX_CELLS)
}

/** Dedupe bulk results by card, keep the most confident hit per card. */
export function dedupeBulkResults(results) {
  const byCard = new Map()
  const unidentified = []
  for (const r of results || []) {
    if (!r?.card?.id) { unidentified.push(r); continue }
    const key = String(r.card.id)
    const prev = byCard.get(key)
    if (!prev || (r.confidence ?? 0) > (prev.confidence ?? 0)) byCard.set(key, r)
  }
  return { identified: [...byCard.values()], unidentified }
}

export function bulkSummary(results) {
  const { identified, unidentified } = dedupeBulkResults(results)
  let totalValue = 0
  let priced = 0
  for (const r of identified) {
    const p = num(r.price)
    if (p != null) { totalValue += p; priced += 1 }
  }
  return {
    identifiedCount: identified.length,
    unidentifiedCount: unidentified.length,
    totalValue, pricedCount: priced,
    unpricedCount: identified.length - priced,
  }
}

// ---- 5. Graded value slider ----
// Heuristic multipliers vs raw when no recorded graded sale exists.
// Deliberately conservative; UI labels these as estimates, not sales.
export const GRADE_MULTIPLIERS = [
  [6, 0.8], [7, 1.0], [8, 1.3], [8.5, 1.55], [9, 1.9], [9.5, 2.6], [10, 3.8],
]
export function gradeMultiplier(grade) {
  const g = Number(grade)
  if (!Number.isFinite(g)) return null
  const pts = GRADE_MULTIPLIERS
  if (g <= pts[0][0]) return pts[0][1]
  if (g >= pts.at(-1)[0]) return pts.at(-1)[1]
  for (let i = 1; i < pts.length; i += 1) {
    if (g <= pts[i][0]) {
      const [g0, m0] = pts[i - 1]
      const [g1, m1] = pts[i]
      return m0 + ((m1 - m0) * (g - g0)) / (g1 - g0)
    }
  }
  return pts.at(-1)[1]
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/**
 * Value at a PSA grade. Recorded graded sales at that exact grade win
 * (median, basis 'recorded'); otherwise raw × heuristic multiplier
 * (basis 'estimate'). No raw price and no graded sale -> value null.
 */
export function gradedValueEstimate({ rawPrice, grade, sales = [] } = {}) {
  const raw = num(rawPrice)
  const g = Number(grade)
  const recorded = (sales || [])
    .filter((s) => String(s?.grade_company || '').toUpperCase() === 'PSA' && Number(s?.grade) === g)
    .map((s) => num(s?.sale_price))
    .filter((p) => p != null)
  if (recorded.length) {
    return { value: median(recorded), basis: 'recorded', sampleCount: recorded.length, multiplier: raw ? median(recorded) / raw : null }
  }
  const multiplier = gradeMultiplier(g)
  if (raw == null || multiplier == null) return { value: null, basis: null, sampleCount: 0, multiplier }
  return { value: raw * multiplier, basis: 'estimate', sampleCount: 0, multiplier }
}

// ---- 6. Wishlist price-drop alerts ----
/**
 * Alerts to create so every wishlist card is watched for a drop.
 * Skips cards already watched (any existing alert for the card) and
 * cards with no current price (no honest baseline). Baseline is the
 * current latest price; direction 'below', thresholdPct drop.
 */
export function wishlistDropAlertInputs(wishlist, existingAlerts, prices, thresholdPct = 10) {
  const watched = new Set((existingAlerts || []).map((a) => String(a.cardId)))
  const out = []
  const skippedNoPrice = []
  for (const w of wishlist || []) {
    const cardId = w?.cardId ?? w?.card_id ?? w?.id
    if (cardId == null || watched.has(String(cardId))) continue
    const baseline = num(prices?.[cardId])
    if (baseline == null) { skippedNoPrice.push(cardId); continue }
    out.push({
      cardId,
      name: [w.cardNumber != null ? `#${w.cardNumber}` : '', w.name || ''].filter(Boolean).join(' ') || `Card ${cardId}`,
      thresholdPct,
      direction: 'below',
      baselinePrice: baseline,
      source: 'wishlist-drop',
    })
  }
  return { inputs: out, skippedNoPrice }
}

// ---- 7. Set completion heat map rings ----
export function heatTier(pct) {
  if (pct == null || !Number.isFinite(Number(pct))) return 'unknown'
  const p = Number(pct)
  if (p >= 100) return 'complete'
  if (p >= 75) return 'hot'
  if (p >= 40) return 'warm'
  if (p > 0) return 'cool'
  return 'cold'
}
/** SVG ring geometry: circumference + dash offset for a pct (null -> empty). */
export function ringGeometry(pct, radius = 26) {
  const circumference = 2 * Math.PI * radius
  const clamped = pct == null || !Number.isFinite(Number(pct)) ? 0 : Math.max(0, Math.min(100, Number(pct)))
  return { circumference, dashOffset: circumference * (1 - clamped / 100), pct: clamped }
}
/** Closest-to-complete first, unknown totals last, capped for display. */
export function heatMapGroups(groups, limit = 8) {
  return [...(groups || [])]
    .sort((a, b) => {
      if (a.pct == null && b.pct != null) return 1
      if (a.pct != null && b.pct == null) return -1
      if (a.pct != null && b.pct != null && b.pct !== a.pct) return b.pct - a.pct
      return (a.missingCount ?? Infinity) - (b.missingCount ?? Infinity)
    })
    .slice(0, limit)
}

// ---- 8. Trade fairness meter ----
/**
 * Two-sided value bar. Items: [{ price, quantity? }]. Unpriced items are
 * counted and excluded; verdict stays honest when a side has no prices.
 */
export function tradeFairness(giveItems, getItems) {
  const side = (items) => {
    let total = 0; let priced = 0; let unpriced = 0
    for (const it of items || []) {
      const qty = qtyOf(it)
      const p = num(it?.price ?? it)
      if (p == null) unpriced += qty
      else { total += p * qty; priced += qty }
    }
    return { total, priced, unpriced }
  }
  const give = side(giveItems)
  const get = side(getItems)
  const combined = give.total + get.total
  const giveShare = combined > 0 ? (give.total / combined) * 100 : 50
  const diff = get.total - give.total
  const base = Math.max(give.total, get.total)
  const diffPct = base > 0 ? (Math.abs(diff) / base) * 100 : null
  let verdict
  if (!give.priced || !get.priced) verdict = 'Value unknown — check prices first'
  else if (diffPct <= 10) verdict = 'Even trade'
  else if (diffPct <= 25) verdict = diff > 0 ? 'Slightly in your favor' : 'Slightly in their favor'
  else verdict = diff > 0 ? 'Heavily in your favor' : 'Heavily in their favor — add a sweetener'
  return { give, get, diff, diffPct, giveShare, getShare: 100 - giveShare, verdict }
}

// ---- Home catalog search ----
/** Strip PostgREST or()/ilike syntax characters from a search term. */
export function sanitizeSearchTerm(q) {
  return String(q || '').replace(/[%_,()*\\"]/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Merge name/number/set search groups: dedupe by id, exact card-number
 * and name-prefix matches first, then the rest in group order. */
export function mergeSearchResults(groups, term, limit = 24) {
  const t = sanitizeSearchTerm(term).toLowerCase()
  const seen = new Set(); const rows = []
  for (const g of groups || []) for (const r of g || []) {
    if (!r?.id || seen.has(r.id)) continue
    seen.add(r.id); rows.push(r)
  }
  const rank = (r) => {
    if (t && String(r.card_number || '').toLowerCase() === t) return 0
    const name = String(r.subject_name || r.name || '').toLowerCase()
    if (t && name.startsWith(t)) return 1
    if (t && name.includes(t)) return 2
    return 3
  }
  return rows.map((r, i) => [rank(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map((x) => x[2])
}
