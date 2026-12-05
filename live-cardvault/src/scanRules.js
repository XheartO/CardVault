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
