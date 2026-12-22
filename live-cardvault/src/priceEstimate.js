// Honest scan price estimates from existing price_observations,
// card_variants, and price_history rows. Nothing is invented: a headline
// is the median of a recent same-currency observation sample, with its
// range, sample size, sources, freshness, and verification state shown.

const DAY_MS = 24 * 60 * 60 * 1000

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

function dateMs(value) {
  const t = Date.parse(value || '')
  return Number.isFinite(t) ? t : null
}

export function median(values) {
  const xs = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (!xs.length) return null
  const mid = Math.floor(xs.length / 2)
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2
}

function quantile(sorted, q) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const base = Math.floor(pos)
  const rest = pos - base
  return sorted[base + 1] == null ? sorted[base] : sorted[base] + rest * (sorted[base + 1] - sorted[base])
}

export function friendlyPriceSource(source) {
  const s = String(source || '').trim()
  if (!s) return 'Unknown source'
  const map = {
    'tcgdex:tcgplayer': 'TCGplayer via TCGdex',
    'tcgdex:cardmarket': 'Cardmarket via TCGdex',
    'limitless:tcgplayer': 'TCGplayer via Limitless',
    'limitless:cardmarket': 'Cardmarket via Limitless',
    'lorcast:tcgplayer': 'TCGplayer via Lorcast',
    'courtyard.io:eBay': 'eBay via Courtyard',
    'courtyard.io:PWCC': 'PWCC via Courtyard',
    'courtyard.io:Cardhedger': 'Cardhedger via Courtyard',
    'courtyard.io:Alt': 'Alt via Courtyard',
    'courtyard.io:Goldin': 'Goldin via Courtyard',
    scryfall: 'Scryfall',
    ygoprodeck: 'YGOPRODeck',
    'price_observations:latest': 'IridesMint daily snapshot',
    cardsight: 'eBay sales via CardSight',
  }
  return map[s] || s
}

export function variantLabel(variant) {
  if (!variant) return 'Default variant'
  return variant.variant_name || variant.finish || variant.parallel_color || 'Variant'
}

function isGraded(row) {
  return !!(row?.grade_company || row?.grade)
}

function gradeLabel(row) {
  return [row?.grade_company, row?.grade].filter(Boolean).join(' ') || 'Graded'
}

function variantMatches(row, selectedVariant, variants) {
  if (!selectedVariant) return true
  if (row.variant_id) return row.variant_id === selectedVariant.id
  // Legacy observations have no variant_id. They are treated as the
  // default/headline variant only, never as evidence for a parallel.
  return !!selectedVariant.is_default || variants.length <= 1
}

function chooseCurrency(rows) {
  if (!rows.length) return 'USD'
  const counts = new Map()
  for (const row of rows) {
    const currency = String(row.currency || 'USD').toUpperCase()
    counts.set(currency, (counts.get(currency) || 0) + 1)
  }
  if (counts.has('USD')) return 'USD'
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

function summarizeRows(rows, { now = Date.now(), kind = 'raw' } = {}) {
  const clean = (rows || [])
    .map((row) => ({ ...row, _price: num(row.sale_price ?? row.price), _at: dateMs(row.observed_at || row.captured_on) }))
    .filter((row) => row._price != null)
    .sort((a, b) => (b._at || 0) - (a._at || 0))
  if (!clean.length) return null

  const currency = chooseCurrency(clean)
  const sameCurrency = clean.filter((row) => String(row.currency || 'USD').toUpperCase() === currency)
  const recent = sameCurrency.filter((row) => row._at != null && now - row._at <= 180 * DAY_MS)
  // Prefer the last 180 days; if everything is older, still show the
  // latest sample but mark it stale instead of hiding the only evidence.
  const sample = (recent.length ? recent : sameCurrency).slice(0, 12)
  const prices = sample.map((row) => row._price).sort((a, b) => a - b)
  const estimate = median(prices)
  const low = sample.length >= 4 ? quantile(prices, 0.25) : prices[0]
  const high = sample.length >= 4 ? quantile(prices, 0.75) : prices[prices.length - 1]
  const latestAt = Math.max(...sample.map((row) => row._at || 0)) || null
  const ageDays = latestAt ? Math.max(0, Math.floor((now - latestAt) / DAY_MS)) : null
  const stale = ageDays == null || ageDays > 90
  const sources = [...new Set(sample.map((row) => friendlyPriceSource(row.source)))]
  const verifiedCount = sample.filter((row) => row.is_verified === true).length
  const spreadRatio = estimate > 0 ? (high - low) / estimate : Infinity

  let confidence = 'Low'
  if (sample.length >= 8 && ageDays != null && ageDays <= 45 && spreadRatio <= 0.75) confidence = 'High'
  else if (sample.length >= 3 && ageDays != null && ageDays <= 90 && spreadRatio <= 1.25) confidence = 'Medium'
  // Current catalog observations are unverified; do not claim high
  // confidence until a verified source (e.g. CardSight) backs the sample.
  if (verifiedCount === 0 && confidence === 'High') confidence = 'Medium'

  return {
    kind,
    estimate,
    low,
    high,
    currency,
    sampleSize: sample.length,
    totalObservations: sameCurrency.length,
    latest: sample[0],
    latestAt,
    ageDays,
    stale,
    sources,
    verifiedCount,
    unverified: verifiedCount === 0,
    confidence,
    rangeKind: sample.length >= 4 ? 'middle range' : 'observed range',
  }
}

function gradedSummaries(rows, now) {
  const groups = new Map()
  for (const row of rows || []) {
    if (!isGraded(row)) continue
    const key = gradeLabel(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return [...groups.entries()]
    .map(([label, group]) => ({ label, ...summarizeRows(group, { now, kind: 'graded' }) }))
    .filter((row) => row.estimate != null)
    .sort((a, b) => (b.latestAt || 0) - (a.latestAt || 0) || b.sampleSize - a.sampleSize)
}

function historyPoints(history, selectedVariant, variants, currency) {
  const byDay = new Map()
  for (const row of history || []) {
    if (row.condition_kind && row.condition_kind !== 'raw') continue
    if (!variantMatches(row, selectedVariant, variants)) continue
    if (currency && String(row.currency || 'USD').toUpperCase() !== currency) continue
    const price = num(row.price)
    const at = dateMs(row.captured_on || row.captured_at)
    if (price == null || at == null) continue
    const day = new Date(at).toISOString().slice(0, 10)
    byDay.set(day, { date: day, at, price })
  }
  return [...byDay.values()].sort((a, b) => a.at - b.at).slice(-30)
}

/** Full estimate view model for one card + selected variant. */
export function summarizePriceEstimate({
  observations = [],
  variants = [],
  history = [],
  selectedVariantId = null,
  now = Date.now(),
} = {}) {
  const sortedVariants = [...(variants || [])].sort((a, b) => Number(!!b.is_default) - Number(!!a.is_default) || variantLabel(a).localeCompare(variantLabel(b)))
  const selectedVariant = sortedVariants.find((v) => v.id === selectedVariantId)
    || sortedVariants.find((v) => v.is_default)
    || sortedVariants[0]
    || null
  const variantRows = (observations || []).filter((row) => variantMatches(row, selectedVariant, sortedVariants))
  const raw = summarizeRows(variantRows.filter((row) => !isGraded(row)), { now, kind: 'raw' })
  const graded = gradedSummaries(variantRows, now)
  const headline = raw || graded[0] || null
  const currency = headline?.currency || 'USD'
  const points = historyPoints(history, selectedVariant, sortedVariants, currency)

  const variantOptions = sortedVariants.map((variant) => {
    const rows = (observations || []).filter((row) => variantMatches(row, variant, sortedVariants))
    const rawSummary = summarizeRows(rows.filter((row) => !isGraded(row)), { now, kind: 'raw' })
    const gradedSummary = gradedSummaries(rows, now)[0] || null
    const summary = rawSummary || gradedSummary
    return {
      id: variant.id,
      label: variantLabel(variant),
      isDefault: !!variant.is_default,
      estimate: summary?.estimate ?? null,
      currency: summary?.currency || 'USD',
      kind: summary?.kind || null,
      priced: !!summary,
    }
  })

  return {
    selectedVariant,
    selectedVariantId: selectedVariant?.id || null,
    variants: sortedVariants,
    variantOptions,
    raw,
    graded,
    headline,
    hasPrice: !!headline,
    history: points,
    historyLatest: points[points.length - 1] || null,
    observationCount: variantRows.length,
    allObservationCount: (observations || []).length,
    pendingReason: headline
      ? ''
      : selectedVariant && !selectedVariant.is_default && (observations || []).length
        ? `No price observations for the ${variantLabel(selectedVariant)} variant yet.`
        : 'This card has no market-price observations yet.',
  }
}

/** Compact estimate for candidate/bulk rows. */
export function compactPriceEstimate(summary) {
  const h = summary?.headline
  if (!h) return { priced: false, label: 'Price pending', detail: 'No recent sales yet' }
  return {
    priced: true,
    estimate: h.estimate,
    currency: h.currency,
    kind: h.kind,
    label: h.kind === 'raw' ? 'Est. raw value' : 'Graded reference',
    detail: `${h.confidence} confidence · ${h.sampleSize} observation${h.sampleSize === 1 ? '' : 's'}${h.stale ? ' · stale' : ''}${h.unverified ? ' · unverified' : ''}`,
  }
}

export function formatMoney(value, currency = 'USD') {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: String(currency || 'USD').toUpperCase(),
      maximumFractionDigits: n >= 100 ? 0 : 2,
    }).format(n)
  } catch {
    return `${currency} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  }
}

export function freshnessLabel(summary, now = Date.now()) {
  if (!summary?.latestAt) return 'Freshness unknown'
  const days = Math.max(0, Math.floor((now - summary.latestAt) / DAY_MS))
  if (days === 0) return 'Latest observation today'
  if (days === 1) return 'Latest observation yesterday'
  if (days < 30) return `Latest observation ${days} days ago`
  const months = Math.max(1, Math.round(days / 30))
  return `Latest observation ${months} month${months === 1 ? '' : 's'} ago${summary.stale ? ' · stale' : ''}`
}
