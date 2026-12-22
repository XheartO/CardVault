// Collection intelligence — pure logic + local stores (Lane B).
//
// Honesty rules baked in here:
// - Set completion counts unique catalog cards owned; quantity/duplicates
//   never inflate it. Unknown set totals stay unknown (pct: null), never 0%.
// - Value snapshots record only real, computed totals for days the app was
//   actually opened. Nothing is backfilled or seeded.
// - Price alerts evaluate only against real latest prices passed in; a card
//   with no recorded price is "no-price", never treated as $0.
//
// Storage is injectable (any { getItem, setItem } object) so tests run in
// Node without a DOM. Defaults to localStorage when available.

export const WISHLIST_KEY = 'iridesmint_wishlist_v1'
export const ALERTS_KEY = 'iridesmint_price_alerts_v1'
export const SNAPSHOTS_KEY = 'iridesmint_value_snapshots_v1'
export const WISHLIST_EVENT = 'iridesmint:wishlist-changed'
export const ALERTS_EVENT = 'iridesmint:price-alerts-changed'

const MAX_SNAPSHOTS = 730 // ~2 years of daily points

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null // private mode / blocked storage
  }
}

function readList(key, storage) {
  const store = storage || defaultStorage()
  if (!store) return []
  try {
    const parsed = JSON.parse(store.getItem(key) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeList(key, list, storage, eventName) {
  const store = storage || defaultStorage()
  if (store) {
    try { store.setItem(key, JSON.stringify(list)) } catch { /* quota/private mode: keep in-memory result */ }
  }
  if (eventName && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(eventName, { detail: list }))
    } catch { /* non-DOM window stub */ }
  }
  return list
}

const sameId = (a, b) => a != null && b != null && String(a) === String(b)

// ---- Collection item shape helpers ----
// Items come from getCollection(): { id, card_id, quantity, cards: {...} }.
// Flat catalog rows ({ id, set_id, ... }) are also tolerated.

export function cardOf(item) {
  return item?.cards || item || {}
}

export function cardIdOf(item) {
  return item?.card_id ?? item?.cards?.id ?? item?.id ?? null
}

export function priceOf(prices, cardId) {
  const row = prices?.[cardId]
  const n = Number(row?.sale_price ?? row?.price ?? row)
  return Number.isFinite(n) && n > 0 ? n : null
}

// ---- Wishlist store ----
// Entry: { cardId, name, setId, setName, cardNumber, source, addedAt }

export function getWishlist(storage) {
  return readList(WISHLIST_KEY, storage).filter((e) => e && e.cardId != null)
}

export function isWishlisted(cardId, storage) {
  return getWishlist(storage).some((e) => sameId(e.cardId, cardId))
}

export function addToWishlist(entry, storage) {
  const cardId = entry?.cardId ?? entry?.id
  if (cardId == null) return getWishlist(storage)
  const list = getWishlist(storage)
  if (list.some((e) => sameId(e.cardId, cardId))) return list
  const next = [...list, {
    cardId,
    name: entry.name || entry.subject_name || '',
    setId: entry.setId ?? entry.set_id ?? null,
    setName: entry.setName || entry.set_name || '',
    cardNumber: entry.cardNumber ?? entry.card_number ?? null,
    source: entry.source || 'manual',
    addedAt: entry.addedAt || new Date().toISOString(),
  }]
  return writeList(WISHLIST_KEY, next, storage, WISHLIST_EVENT)
}

export function removeFromWishlist(cardId, storage) {
  const next = getWishlist(storage).filter((e) => !sameId(e.cardId, cardId))
  return writeList(WISHLIST_KEY, next, storage, WISHLIST_EVENT)
}

// ---- Set completion ----

/**
 * Group a collection by set.
 * opts.sets:   catalog set rows ({ id, name, ... }) for display names.
 * opts.totals: { [setId]: totalCardsInSet } from countCardsInSet; a missing
 *              or non-positive total means "unknown", pct stays null.
 * Sorted closest-to-complete first: highest pct, then fewest missing, then
 * most owned. Groups with unknown totals sort after known ones.
 */
export function groupCollectionBySet(collection, { sets = [], totals = {} } = {}) {
  const setById = new Map((sets || []).map((s) => [String(s.id), s]))
  const groups = new Map()

  for (const item of collection || []) {
    const card = cardOf(item)
    const setId = card.set_id ?? item?.set_id ?? null
    const key = setId == null ? '__unknown__' : String(setId)
    if (!groups.has(key)) {
      const setRow = setId == null ? null : setById.get(String(setId))
      groups.set(key, {
        setId,
        set: setRow || null,
        setName: card.set_name || setRow?.name || 'Unknown set',
        ownedIds: new Set(),
        items: [],
        itemCount: 0,
      })
    }
    const g = groups.get(key)
    g.items.push(item)
    g.itemCount += Math.max(1, Number(item?.quantity) || 1)
    const cid = cardIdOf(item)
    if (cid != null) g.ownedIds.add(String(cid))
    if (!g.setName || g.setName === 'Unknown set') g.setName = card.set_name || g.setName
  }

  const out = [...groups.values()].map((g) => {
    const ownedCount = g.ownedIds.size
    const rawTotal = g.setId == null ? null : Number(totals?.[g.setId] ?? totals?.[String(g.setId)])
    const total = Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : null
    // Owned can exceed a stale total only if the catalog shrank; clamp pct.
    const pct = total ? Math.min(100, (ownedCount / total) * 100) : null
    return {
      ...g,
      ownedIds: [...g.ownedIds],
      ownedCount,
      total,
      missingCount: total ? Math.max(0, total - ownedCount) : null,
      pct,
      complete: total != null && ownedCount >= total,
    }
  })

  out.sort((a, b) => {
    if (a.pct == null && b.pct != null) return 1
    if (a.pct != null && b.pct == null) return -1
    if (a.pct != null && b.pct != null && b.pct !== a.pct) return b.pct - a.pct
    const am = a.missingCount ?? Infinity
    const bm = b.missingCount ?? Infinity
    if (am !== bm) return am - bm
    return b.ownedCount - a.ownedCount
  })
  return out
}

/** Catalog rows of a set that the user does not own yet. */
export function missingCards(setCards, ownedIds) {
  const owned = new Set((ownedIds || []).map(String))
  return (setCards || []).filter((c) => c && !owned.has(String(c.id)))
}

// ---- Collection value ----

/** Total from latest recorded prices × quantity. Unpriced items are counted
 * and excluded — never valued at $0 in disguise, the caller shows the gap. */
export function collectionValue(collection, prices) {
  let total = 0
  let pricedCount = 0
  let unpricedCount = 0
  for (const item of collection || []) {
    const qty = Math.max(1, Number(item?.quantity) || 1)
    const price = priceOf(prices, item?.id) ?? priceOf(prices, cardIdOf(item))
    if (price == null) unpricedCount += qty
    else {
      total += price * qty
      pricedCount += qty
    }
  }
  return { total, pricedCount, unpricedCount }
}

/** Value split by catalog category slug, largest first. pct is of priced value. */
export function categorySplit(collection, prices) {
  const byCategory = new Map()
  for (const item of collection || []) {
    const card = cardOf(item)
    const category = card.category || 'uncategorized'
    const qty = Math.max(1, Number(item?.quantity) || 1)
    if (!byCategory.has(category)) byCategory.set(category, { category, value: 0, count: 0, pricedCount: 0 })
    const row = byCategory.get(category)
    row.count += qty
    const price = priceOf(prices, item?.id) ?? priceOf(prices, cardIdOf(item))
    if (price != null) {
      row.value += price * qty
      row.pricedCount += qty
    }
  }
  const rows = [...byCategory.values()]
  const total = rows.reduce((n, r) => n + r.value, 0)
  for (const r of rows) r.pct = total > 0 ? (r.value / total) * 100 : 0
  rows.sort((a, b) => b.value - a.value || b.count - a.count)
  return rows
}

/**
 * Gainers/losers from recorded sales. salesByCard: { [cardId]: rows newest
 * first } as returned by getSales(). A card needs ≥2 sales; movement is
 * latest vs the previous recorded sale. Cards are named from the collection.
 */
export function moversFromSales(collection, salesByCard, limit = 3) {
  const nameById = new Map()
  for (const item of collection || []) {
    const card = cardOf(item)
    const cid = cardIdOf(item)
    if (cid != null && !nameById.has(String(cid))) {
      nameById.set(String(cid), {
        name: card.subject_name || card.name || `Card ${cid}`,
        cardNumber: card.card_number ?? null,
        setName: card.set_name || '',
      })
    }
  }
  const moves = []
  for (const [cardId, rows] of Object.entries(salesByCard || {})) {
    const priced = (rows || []).filter((r) => Number(r?.sale_price) > 0)
    if (priced.length < 2) continue
    const latest = Number(priced[0].sale_price)
    const previous = Number(priced[1].sale_price)
    if (!(previous > 0) || latest === previous) continue
    moves.push({
      cardId,
      ...(nameById.get(String(cardId)) || { name: `Card ${cardId}`, cardNumber: null, setName: '' }),
      latest,
      previous,
      changePct: ((latest - previous) / previous) * 100,
      observedAt: priced[0].observed_at || null,
    })
  }
  const gainers = moves.filter((m) => m.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, limit)
  const losers = moves.filter((m) => m.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, limit)
  return { gainers, losers }
}

// ---- Daily value snapshots (local, real points only) ----

export function todayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function getValueSnapshots(storage) {
  return readList(SNAPSHOTS_KEY, storage)
    .filter((s) => s && typeof s.date === 'string' && Number.isFinite(Number(s.value)))
    .map((s) => ({ ...s, value: Number(s.value) }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** Record (or refresh) today's point. Same-day re-records replace, so the
 * graph holds one honest point per day the collection was valued. */
export function recordValueSnapshot({ date, value, pricedCount = null, unpricedCount = null } = {}, storage) {
  const day = date || todayKey()
  const v = Number(value)
  if (!Number.isFinite(v) || v < 0) return getValueSnapshots(storage)
  const rest = getValueSnapshots(storage).filter((s) => s.date !== day)
  const next = [...rest, { date: day, value: v, pricedCount, unpricedCount }]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_SNAPSHOTS)
  return writeList(SNAPSHOTS_KEY, next, storage, null)
}

/** SVG geometry for the value graph. Handles 0/1 points and flat series. */
export function chartPoints(snapshots, { width = 320, height = 120, padding = 8 } = {}) {
  const pts = (snapshots || []).filter((s) => Number.isFinite(Number(s?.value)))
  if (!pts.length) return { points: [], line: '', area: '', min: null, max: null }
  const values = pts.map((s) => Number(s.value))
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (min === max) { min -= 1; max += 1 } // flat line sits mid-chart, not on an edge
  const innerW = Math.max(1, width - padding * 2)
  const innerH = Math.max(1, height - padding * 2)
  const points = pts.map((s, i) => ({
    date: s.date,
    value: Number(s.value),
    x: pts.length === 1 ? width / 2 : padding + (i / (pts.length - 1)) * innerW,
    y: padding + (1 - (Number(s.value) - min) / (max - min)) * innerH,
  }))
  const line = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const area = points.length > 1
    ? `M ${points[0].x.toFixed(1)},${height - padding} L ${points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L ')} L ${points.at(-1).x.toFixed(1)},${height - padding} Z`
    : ''
  return { points, line, area, min: Math.min(...values), max: Math.max(...values) }
}

// ---- Price alerts (in-app only; no push infrastructure yet) ----
// Alert: { id, cardId, name, kind: 'pct'|'target', thresholdPct, targetPrice,
//          direction: 'either'|'above'|'below', baselinePrice, createdAt }

export function getPriceAlerts(storage) {
  return readList(ALERTS_KEY, storage).filter((a) => a && a.cardId != null)
}

export function normalizePriceAlert(input) {
  const cardId = input?.cardId ?? input?.id
  if (cardId == null || String(cardId).trim() === '') throw new Error('Pick a card (or enter its card ID) for the alert.')
  const targetPrice = Number(input?.targetPrice)
  const thresholdPct = Number(input?.thresholdPct)
  const hasTarget = Number.isFinite(targetPrice) && targetPrice > 0
  const hasPct = Number.isFinite(thresholdPct) && thresholdPct > 0
  if (!hasTarget && !hasPct) throw new Error('Set a move threshold (%) or a target price.')
  const direction = ['above', 'below', 'either'].includes(input?.direction)
    ? input.direction
    : (hasTarget && !hasPct ? 'below' : 'either')
  const baselinePrice = Number(input?.baselinePrice)
  return {
    id: input?.alertId || `alert-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    cardId: /^\d+$/.test(String(cardId).trim()) ? Number(String(cardId).trim()) : cardId,
    name: String(input?.name || '').trim(),
    kind: hasPct ? 'pct' : 'target',
    thresholdPct: hasPct ? thresholdPct : null,
    targetPrice: hasTarget ? targetPrice : null,
    direction,
    baselinePrice: Number.isFinite(baselinePrice) && baselinePrice > 0 ? baselinePrice : null,
    createdAt: input?.createdAt || new Date().toISOString(),
  }
}

export function addPriceAlert(input, storage) {
  const alert = normalizePriceAlert(input)
  const next = [...getPriceAlerts(storage), alert]
  writeList(ALERTS_KEY, next, storage, ALERTS_EVENT)
  return alert
}

export function removePriceAlert(alertId, storage) {
  const next = getPriceAlerts(storage).filter((a) => a.id !== alertId)
  return writeList(ALERTS_KEY, next, storage, ALERTS_EVENT)
}

/**
 * Evaluate alerts against latest prices ({ [cardId]: { sale_price } }).
 * Returns each alert plus { status, currentPrice, changePct, reason } where
 * status is 'triggered' | 'watching' | 'no-price' | 'needs-baseline'.
 */
export function evaluatePriceAlerts(alerts, prices) {
  return (alerts || []).map((alert) => {
    const currentPrice = priceOf(prices, alert.cardId)
    if (currentPrice == null) {
      return { ...alert, status: 'no-price', currentPrice: null, changePct: null, reason: 'No recorded sale price yet.' }
    }
    if (alert.kind === 'pct') {
      if (!(alert.baselinePrice > 0)) {
        return { ...alert, status: 'needs-baseline', currentPrice, changePct: null, reason: 'No starting price was recorded for this alert.' }
      }
      const changePct = ((currentPrice - alert.baselinePrice) / alert.baselinePrice) * 100
      const hit = alert.direction === 'above'
        ? changePct >= alert.thresholdPct
        : alert.direction === 'below'
          ? changePct <= -alert.thresholdPct
          : Math.abs(changePct) >= alert.thresholdPct
      return {
        ...alert,
        status: hit ? 'triggered' : 'watching',
        currentPrice,
        changePct,
        reason: hit ? `Moved ${changePct >= 0 ? '+' : ''}${changePct.toFixed(1)}% from the alert price.` : null,
      }
    }
    const hit = alert.direction === 'above'
      ? currentPrice >= alert.targetPrice
      : currentPrice <= alert.targetPrice
    const changePct = alert.baselinePrice > 0
      ? ((currentPrice - alert.baselinePrice) / alert.baselinePrice) * 100
      : null
    return {
      ...alert,
      status: hit ? 'triggered' : 'watching',
      currentPrice,
      changePct,
      reason: hit
        ? (alert.direction === 'above' ? 'At or above your target price.' : 'At or below your target price.')
        : null,
    }
  })
}
