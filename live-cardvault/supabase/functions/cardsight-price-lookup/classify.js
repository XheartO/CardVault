// Pure helpers for the CardSight price lookup (unit-tested in
// test/cardsight-classify.test.js; imported by index.ts).
// Rules: raw prices only. Graded slabs, lots, reprints and parallels must
// never leak into a base-card raw median, and a record with no date is
// skipped rather than stamped "now" (it would look fresher than it is).

// Colour/finish words only count as a parallel when they are whole words
// and not part of a team/place/award name (Red Sox, Blue Jays, Green Bay,
// Golden State, Gold Glove, Silver Slugger ...).
const NAME_PHRASES = /\b(red sox|white sox|blue jays|blue jackets|blue devils|green bay|golden state|golden knights|gold glove|silver slugger|orange county|red wings|red bulls|black hawks|blackhawks|silver star|rainbow six)\b/gi
const PARALLEL_WORDS = /\b(refractors?|x-?fractors?|parallels?|waves?|prizm|prism|pulsar|skylight|negative|orange|blue|red|green|gold|purple|pink|teal|aqua|magenta|geometric|sapphire|frozen|border|shimmer|holo|foil|silver|rainbow|laser|scope)\b/i
// Graded slab/company tokens, with or without a space before the grade:
// "PSA 10", "PSA10", "BGS9.5", "SGC-98", "CGC 10". Also lots/reprints.
const BAD_TITLE = /\b(psa|bgs|sgc|cgc|csg|hga|beckett)\s*-?\s*\d|\b(psa|bgs|sgc|cgc|csg|hga)\b|\blots?\b|\bgraded\b|\breprints?\b|\bproxy\b|\bcustom\b|\bdamaged\b|\bslab(bed)?\b/i

export const isBadTitle = (title) => BAD_TITLE.test(String(title || ''))
export const looksParallel = (title) =>
  PARALLEL_WORDS.test(String(title || '').replace(NAME_PHRASES, ' '))

export function isValidUuid(v) {
  return typeof v === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
}

/** Records usable as a raw base-card (default variant) price. */
export function baseRawPool(records) {
  return (records || []).filter((r) =>
    !r.parallel_id && !looksParallel(r.title) && !isBadTitle(r.title))
}

/** Observation rows for one listing type; skips undated/unpriced records. */
export function toObservations(pool, { listingType, saleType, cardId, variantId, matchId, limit = 25 }) {
  return (pool || [])
    .filter((r) => r.listing_type === listingType && Number(r.price) > 0
      && Number(r.price) <= 1000000 && r.date && !Number.isNaN(Date.parse(r.date)))
    .slice(0, limit)
    .map((r) => ({
      card_id: cardId, variant_id: variantId, source: 'cardsight',
      sale_price: Number(r.price), currency: 'USD',
      observed_at: new Date(r.date).toISOString(),
      source_record_id: `cardsight:${matchId}:${listingType}:${r.url || r.date}`,
      source_url: r.url || null, sale_type: saleType, condition: 'raw',
      is_verified: false,
    }))
}
