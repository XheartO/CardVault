// "Did you mean?" candidates for a scan that was not auto-accepted.
//
// Pure view-model helpers (no network) so the choice of what to show can be
// unit-tested: when the worker/rules did not identify the card but the photo
// match still returned top candidates, the result screen offers those cards
// for the user to tap instead of dead-ending at "Not identified".
import { nameInText, ocrNumber } from './scanRules.js'

/** Similarity (0..1) as a whole percent, or null when unknown/invalid. */
export function similarityPct(similarity) {
  if (similarity == null || !Number.isFinite(Number(similarity))) return null
  return Math.max(0, Math.min(100, Math.round(Number(similarity) * 100)))
}

/** Set label for a card row: its own set_name when present, otherwise the
 * matching set's season/manufacturer/name (dropping parts already contained
 * in a longer part, mirroring displaySetName in supabase.js). */
export function candidateSetName(card, sets = []) {
  if (card?.set_name) return card.set_name
  const set = (sets || []).find((s) => s.id === card?.set_id)
  if (!set) return ''
  const parts = [set.season, set.manufacturer, set.name].filter(Boolean)
  const uniq = parts.filter(
    (p, i) => parts.findIndex((q) => String(q).toLowerCase() === String(p).toLowerCase()) === i,
  )
  return uniq
    .filter((p) => !uniq.some((q) => q.length > p.length && String(q).toLowerCase().includes(String(p).toLowerCase())))
    .join(' ')
}

/** Top-3 candidate view models, in photo-match rank order. */
export function didYouMeanCandidates(topCards = [], sets = []) {
  return (topCards || []).filter(Boolean).slice(0, 3).map((card, i) => ({
    card,
    rank: i + 1,
    name: card.subject_name || card.name || 'Unknown card',
    number: card.card_number != null && card.card_number !== '' ? String(card.card_number) : '',
    setName: candidateSetName(card, sets),
    similarityPct: similarityPct(card.similarity),
  }))
}

/** Show the candidate picker only when nothing was auto-accepted and there
 * is no pick-two OCR conflict already asking the user to choose. */
export function showDidYouMean({ identified = false, showPickTwo = false, topCards = [] } = {}) {
  return !identified && !showPickTwo && (topCards || []).filter(Boolean).length > 0
}

/** Name/number OCR actually read, for a hint line. The number comes from the
 * worker's OCR verdict or is parsed from the raw text; the name is only
 * claimed when the worker supplied one or a candidate's name appears in the
 * raw text — raw OCR gibberish is never shown as a name. Returns null when
 * neither was read. */
export function ocrReadHint(ocr = {}, topCards = []) {
  const number = ocr?.number != null && ocr.number !== ''
    ? String(ocr.number)
    : ocrNumber(ocr?.raw_text)
  let name = ocr?.name || ocr?.subject_name || ''
  if (!name && ocr?.raw_text) {
    const hit = (topCards || []).find(
      (c) => c && nameInText(ocr.raw_text, c.subject_name || c.name),
    )
    if (hit) name = hit.subject_name || hit.name || ''
  }
  if (!name && !number) return null
  return { name: name || '', number: number || '' }
}
