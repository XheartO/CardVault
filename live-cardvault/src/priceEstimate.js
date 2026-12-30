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
    'pokewallet:tcgplayer': 'TCGplayer via PokéWallet',
    'pokewallet:cardmarket': 'Cardmarket via PokéWallet',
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

/** Normalize a grading company: "psa" / "P.S.A." -> "PSA". Unknown stays
 * unknown — a grade with no company is never assumed to be PSA. */
export function normalizeGradeCompany(company) {
  const clean = String(company || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  return clean || null
}

/** Normalize a grade value: 10, "10.0", "10 GEM MT" -> "10"; "9.5" stays
 * "9.5"; non-numeric labels ("Authentic", "Authentic Altered") keep their
 * own identity and never collapse into a numeric grade. */
export function normalizeGrade(grade) {
  if (grade == null || grade === '') return null
  const text = String(grade).trim()
  const numeric = text.match(/^(\d+(?:\.\d+)?)\b/)
  if (numeric) {
    const n = Number(numeric[1])
    if (Number.isFinite(n)) return Number.isInteger(n) ? String(n) : String(n)
  }
  return text.replace(/\s+/g, ' ')
}

export function gradeKey(company, grade) {
  const c = normalizeGradeCompany(company)
  const g = normalizeGrade(grade)
  return c && g ? `${c}:${g}` : null
}

function gradeLabel(row) {
  const company = normalizeGradeCompany(row?.grade_company)
  const grade = normalizeGrade(row?.grade)
  return [company, grade].filter(Boolean).join(' ') || 'Graded'
}

/** The full PSA ladder Travis asked for: Raw is separate, then PSA 1..10,
 * each priced only from its own exact-grade observations. */
export const PSA_GRADES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']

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
  const sameCurrencyAll = clean.filter((row) => String(row.currency || 'USD').toUpperCase() === currency)
  // Completed sales and asking/market prices are different evidence and
  // are never averaged together: auction/sold observations win outright;
  // fixed asks / market snapshots are a labelled fallback only.
  const basisOf = (row) => {
    const t = String(row.sale_type || '').toLowerCase()
    if (['auction', 'sold', 'sale', 'completed'].includes(t)) return 'auction'
    if (['fixed', 'fixed_price', 'market', 'estimate', 'ask', 'asking', 'listing'].includes(t)) return 'market'
    return 'recorded'
  }
  const auctions = sameCurrencyAll.filter((row) => basisOf(row) === 'auction')
  const recorded = sameCurrencyAll.filter((row) => basisOf(row) === 'recorded')
  const sameCurrency = auctions.length ? auctions : (recorded.length ? recorded : sameCurrencyAll)
  const basis = auctions.length ? 'auction' : (recorded.length ? 'recorded' : 'market')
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
  const freshness = ageDays == null ? 'unknown' : ageDays <= 7 ? 'fresh' : ageDays <= 30 ? 'aging' : 'stale'
  const stale = freshness === 'stale' || freshness === 'unknown'
  const sources = [...new Set(sample.map((row) => friendlyPriceSource(row.source)))]
  const verifiedCount = sample.filter((row) => row.is_verified === true).length
  const saleTypes = {}
  for (const row of sample) { const t = String(row.sale_type || '').toLowerCase(); if (t) saleTypes[t] = (saleTypes[t] || 0) + 1 }
  const spreadRatio = estimate > 0 ? (high - low) / estimate : Infinity

  let confidence = 'Low'
  if (basis === 'auction' && sample.length >= 8 && ageDays != null && ageDays <= 30 && spreadRatio <= 0.75) confidence = 'High'
  else if (sample.length >= 3 && ageDays != null && ageDays <= 90 && spreadRatio <= 1.25) confidence = 'Medium'
  if (basis === 'market' && confidence === 'High') confidence = 'Medium'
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
    freshness,
    stale,
    basis,
    basisLabel: basis === 'auction' ? 'completed auction sales' : basis === 'market' ? 'asking / market prices (not completed sales)' : 'recorded observations',
    sources,
    verifiedCount,
    saleTypes,
    unverified: verifiedCount === 0,
    confidence,
    rangeKind: sample.length >= 4 ? 'middle range' : 'observed range',
  }
}

function gradedSummaries(rows, now) {
  const groups = new Map()
  for (const row of rows || []) {
    if (!isGraded(row)) continue
    // Exact company + exact grade only: PSA 5 never borrows PSA 6/10,
    // BGS 9.5 never borrows PSA 9, Authentic never borrows a number.
    const key = gradeKey(row.grade_company, row.grade) || `unknown:${gradeLabel(row)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return [...groups.values()]
    .map((group) => ({
      label: gradeLabel(group[0]),
      gradeCompany: normalizeGradeCompany(group[0].grade_company),
      grade: normalizeGrade(group[0].grade),
      ...summarizeRows(group, { now, kind: 'graded' }),
    }))
    .filter((row) => row.estimate != null)
    .sort((a, b) => String(a.gradeCompany || '').localeCompare(String(b.gradeCompany || ''))
      || (Number(a.grade) || 99) - (Number(b.grade) || 99)
      || String(a.grade).localeCompare(String(b.grade)))
}

/** Raw + PSA 1..10 ladder. Missing grades are null (honest pending),
 * never filled from an adjacent grade or from raw. */
export function psaGradeLadder(graded) {
  const byGrade = new Map((graded || [])
    .filter((row) => row.gradeCompany === 'PSA')
    .map((row) => [row.grade, row]))
  return PSA_GRADES.map((grade) => ({
    grade,
    label: `PSA ${grade}`,
    summary: byGrade.get(grade) || null,
  }))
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
  selectedGradeCompany = null,
  selectedGrade = null,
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
  const psaLadder = psaGradeLadder(graded)
  const wantedGradeKey = gradeKey(selectedGradeCompany, selectedGrade)
  const selectedGraded = wantedGradeKey
    ? graded.find((row) => gradeKey(row.gradeCompany, row.grade) === wantedGradeKey) || null
    : null
  // A graded copy headlines its exact grade or honest pending — never raw,
  // never an adjacent grade. An ungraded scan headlines raw; graded-only
  // data stays a clearly labelled graded reference.
  const headline = wantedGradeKey ? selectedGraded : (raw || graded[0] || null)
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
      gradeLabel: summary?.kind === 'graded' ? summary.label : null,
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
    psaLadder,
    selectedGradeCompany: normalizeGradeCompany(selectedGradeCompany),
    selectedGrade: normalizeGrade(selectedGrade),
    selectedGraded,
    headline,
    hasPrice: !!headline,
    history: points,
    historyLatest: points[points.length - 1] || null,
    observationCount: variantRows.length,
    allObservationCount: (observations || []).length,
    pendingReason: headline
      ? ''
      : wantedGradeKey
        ? `No exact ${normalizeGradeCompany(selectedGradeCompany)} ${normalizeGrade(selectedGrade)} price observations for this variant yet. Adjacent grades are not substituted.`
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
    label: h.kind === 'raw' ? 'Est. raw value' : `${h.label || 'Graded'} reference`,
    detail: `${h.confidence} confidence · ${h.sampleSize} observation${h.sampleSize === 1 ? '' : 's'} · ${h.freshness || 'unknown'}${h.basis === 'market' ? ' · asking/market, not completed sales' : ''}${h.unverified ? ' · unverified' : ''}`,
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
  if (!summary?.latestAt) return 'Freshness unknown · stale'
  const days = Math.max(0, Math.floor((now - summary.latestAt) / DAY_MS))
  const band = days <= 7 ? 'Fresh' : days <= 30 ? 'Aging' : 'Stale'
  if (days === 0) return `${band} · latest observation today`
  if (days === 1) return `${band} · latest observation yesterday`
  if (days < 30) return `${band} · latest observation ${days} days ago`
  const months = Math.max(1, Math.round(days / 30))
  return `${band} · latest observation ${months} month${months === 1 ? '' : 's'} ago`
}

/** Value of a copy being saved, for the save chime (Travis Dec 29):
 * graded copy = exact company+grade estimate only (pending = null,
 * never raw/adjacent); ungraded = raw headline. Null plays base. */
export function savedCardValue(data, { gradeCompany = null, grade = null } = {}) {
  if (!data) return null
  try {
    const s = summarizePriceEstimate({
      observations: data.observations, variants: data.variants, history: data.history,
      selectedGradeCompany: gradeCompany || null, selectedGrade: grade || null,
    })
    return s.headline?.estimate ?? null
  } catch { return null }
}
