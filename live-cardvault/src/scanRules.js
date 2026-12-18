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

/** OCR glues neighbours together ("41JALEN", "PSA10MICHAEL"). Put a space at
 * every digit/letter boundary and flatten line breaks so tokens can be read. */
export function cleanOcr(rawText) {
  return String(rawText || '')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/([A-Za-z])([0-9])/g, '$1 $2')
    .replace(/\s+/g, ' ')
}

/** Card number printed on the card or slab label: "#57" or "No. 57" wins.
 * Only when no such number exists does an N/M fraction count (Pokémon prints
 * "4/102"; worker/ocr_rules.py is the shared rule, parity-tested). A serial
 * like "23/100" can therefore look like a number when nothing else is
 * printed — callers check it against real candidates. Bare numbers are
 * never taken (a slab carries grade and cert digits). Returns digits
 * without leading zeros. */
export function ocrNumber(rawText) {
  const t = cleanOcr(rawText)
  // Promo stamp split across OCR lines ("MEPEN" ... "042", HP misread "#70"):
  // stamp anywhere + zero-padded 3-digit number anywhere outranks '#'.
  if (/\b[A-Z]{2,4}\s*EN\b/i.test(t)) {
    const z = t.match(/\b0(\d{2})\b/)
    if (z) return String(Number(z[1]))
  }
  const m = t.match(/#\s*0*(\d{1,4})\b(?!\s*\/)|\bNo\.?\s*0*(\d{1,4})\b(?!\s*\/)/i)
  if (m) return m[1] || m[2]
  // Pokémon promo stamp: "MEP EN 042" / OCR-glued "MEPEN 042" (Dec 18 Piplup).
  const p = t.match(/\b[A-Z]{2,4}\s*EN\s*0*(\d{1,4})\b/i)
  if (p) return String(Number(p[1]))
  const f = t.match(/\b0*(\d{1,4})\s*\/\s*0*(\d{1,4})\b/)
  if (f) {
    const n = Number(f[1]); const total = Number(f[2])
    if (n > 0 && n <= total) return String(n)
  }
  return null
}

/** Does the OCR text name this player? Whole name first; otherwise every word
 * of the name (3+ letters) must appear as its own word, which covers names the
 * reader split by other label text ("MICHAEL ... CHICAGO BULLS ... JORDAN"). */
export function nameInText(rawText, name) {
  const flat = norm(cleanOcr(rawText))
  const full = norm(name)
  if (full.length >= 4 && flat.includes(full)) return true
  const words = new Set(cleanOcr(rawText).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
  const parts = String(name || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  return parts.length >= 2 && parts.every((w) => words.has(w))
}

/** OCR-based answer: cards with the printed number whose player name also
 * appears in the OCR text. One match is an answer. Several (same number and
 * player in different sets) are settled by the photo match's top 3, otherwise
 * left undecided. Never guesses. */
export function resolveByOcr(rawText, cardsWithNumber, visionIds = []) {
  const hits = cardsWithNumber.filter((c) => nameInText(rawText, c.subject_name))
  if (hits.length === 1) return hits[0]
  const inVision = hits.filter((c) => visionIds.includes(c.id))
  return inVision.length === 1 ? inVision[0] : null
}
