// Price-source badge: says WHAT kind of price a number is (sold, market
// reference, asking, mixed, or just an estimate) and how old it is, so a
// reader never mistakes an asking price or a derived market price for a sale.
const DAY_MS = 86400000
const SOLD = new Set(['auction', 'sold', 'sale', 'completed', 'sold_listing'])
const ASKING = new Set(['ask', 'asking', 'listing', 'listed', 'fixed', 'fixed_price', 'buy_it_now', 'bin'])
const MARKET = new Set(['market', 'trend', 'retail'])

/** counts: { [sale_type]: n }. Returns sold | market | asking | mixed | estimate. */
export function priceBadgeKind(counts) {
  const types = Object.entries(counts || {})
    .filter(([, n]) => n > 0)
    .map(([t]) => String(t || '').toLowerCase())
  if (!types.length) return 'estimate'
  if (types.every((t) => SOLD.has(t))) return 'sold'
  if (types.every((t) => ASKING.has(t))) return 'asking'
  if (types.every((t) => MARKET.has(t))) return 'market'
  return 'mixed'
}

export function ageText(ageDays) {
  if (ageDays == null || !Number.isFinite(Number(ageDays))) return 'age unknown'
  const d = Math.max(0, Math.floor(Number(ageDays)))
  if (d === 0) return 'today'
  if (d < 60) return `${d}d old`
  const months = Math.round(d / 30)
  return months >= 24 ? `${Math.round(months / 12)}y old` : `${months} mo old`
}

const LABELS = {
  sold: ['Sold', 'Recorded sales (auctions or completed sales)'],
  market: ['Market', 'A market/trend reference from a price source — not an individual sale'],
  asking: ['Asking', 'Listed asking prices — sellers have not necessarily gotten these'],
  mixed: ['Mixed', 'A mix of sales, market references and asking prices'],
  estimate: ['Estimate', 'Sale type not recorded for these observations'],
}

/** summary = one summarizeRows() result (the headline). */
export function priceBadge(summary) {
  if (!summary) return null
  const kind = priceBadgeKind(summary.saleTypes)
  const [label, title] = LABELS[kind]
  const age = ageText(summary.ageDays)
  return {
    kind, label, age, stale: !!summary.stale,
    text: `${label} · ${age}${summary.stale ? ' · stale' : ''}`,
    title,
  }
}
export { DAY_MS }

/** Label for a single latest observation pill. Only a completed sale may
 * say "Latest sale" — asking/market/estimate rows must say what they are
 * (Gemini price-honesty audit, Dec 23 2026). */
export function latestPriceLabel(saleType) {
  const t = String(saleType || '').toLowerCase()
  if (SOLD.has(t)) return 'Latest sale'
  if (ASKING.has(t)) return 'Latest asking'
  if (MARKET.has(t)) return 'Market price'
  return 'Latest price'
}
