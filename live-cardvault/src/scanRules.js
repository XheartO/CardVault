// When may a scan be presented as an answer? Mirrors the worker's auto-accept,
// plus an OCR number match. Thresholds live in the worker; these provisional
// rules should be revisited with out-of-catalog test data.
export function isIdentified(candidates = {}) {
  const ocr = candidates.ocr || {}
  if (ocr.verdict === 'disagree') return false
  if (ocr.verdict === 'agree' && ocr.name_match !== false) return true
  return candidates.auto_accept === true
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Player names worth searching for inside a chosen set: names OCR actually
 * read come first and, when there are any, are the only ones used. */
export function namesToTry(cards, rawText) {
  const names = [...new Set(cards.map((c) => c.subject_name).filter(Boolean))]
  const read = names.filter((n) => norm(rawText).includes(norm(n)))
  return read.length ? read : names
}

/** Card number printed on the card or slab label. "#57" wins; "23/100" style
 * serials are only a fallback. Returns digits without leading zeros, or null. */
export function ocrNumber(rawText) {
  const t = String(rawText || '')
  const m = t.match(/#\s*0*(\d{1,4})\b/) || t.match(/\b0*(\d{1,4})\s*\/\s*\d{1,4}\b/)
  return m ? m[1] : null
}

/** OCR-based answer: cards with the printed number whose player name also
 * appears in the OCR text. One match is an answer. Several (same number and
 * player in different sets) are settled by the photo match's top 3, otherwise
 * left undecided. Never guesses. */
export function resolveByOcr(rawText, cardsWithNumber, visionIds = []) {
  const text = norm(rawText)
  const hits = cardsWithNumber.filter((c) => {
    const n = norm(c.subject_name)
    return n.length >= 4 && text.includes(n)
  })
  if (hits.length === 1) return hits[0]
  const inVision = hits.filter((c) => visionIds.includes(c.id))
  return inVision.length === 1 ? inVision[0] : null
}
