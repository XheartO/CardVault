// OCR tie-break: when the photo match is a coin flip, a printed card number
// plus player name that point to ONE card should win over vision's top-1.
// (Check 4, Dec 5: OCR read "#57 MICHAEL JORDAN" twice; vision margin 0.0003.)
//
// Pure functions, no network. Kept separate from scanRules.js on purpose so
// the parser fixes there and this logic can change independently.
import { resolveByOcr } from './scanRules.js'

// Mirrors the worker's AUTO_ACCEPT_MARGIN. A photo match that clears it is a
// real, confident answer and is never overruled by OCR (the app shows both
// cards instead). Below it, the photo match is a close call.
export const CONFIDENT_MARGIN = 0.05

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** How well a set matches brand and year words printed on the card or slab
 * label: 0 (neither), 1 (one of them) or 2 (both). */
export function setHintScore(set, rawText) {
  if (!set) return 0
  const text = norm(rawText)
  let score = 0
  const brand = norm(set.manufacturer)
  if (brand.length >= 3 && text.includes(brand)) score += 1
  const year = set.season_start_year != null ? String(set.season_start_year) : ''
  if (year.length === 4 && text.includes(year)) score += 1
  return score
}

/** Cards (all with the printed number) whose player name is in the OCR text. */
function nameHits(rawText, cards) {
  const text = norm(rawText)
  return cards.filter((c) => {
    const n = norm(c.subject_name)
    return n.length >= 4 && text.includes(n)
  })
}

/**
 * Which single card do the printed number and name point to?
 *
 * 1. A picked set narrows the pool first; a card from another set is never
 *    an answer when the user chose a set.
 * 2. One name hit is an answer; several are settled by the photo match's
 *    top 3 (resolveByOcr).
 * 3. Still several (same number + player in different sets, none in the
 *    photo's top 3): brand/year words in the OCR text can settle it, but only
 *    when exactly one set fits best. Otherwise undecided. Never guesses.
 *
 * Returns { card, via } or null. via: 'ocr' | 'ocr-set-hint'.
 */
export function pickOcrCard({ rawText, cardsWithNumber = [], visionIds = [], setId = '', sets = [] }) {
  const pool = setId ? cardsWithNumber.filter((c) => c.set_id === setId) : cardsWithNumber
  const direct = resolveByOcr(rawText, pool, visionIds)
  if (direct) return { card: direct, via: 'ocr' }

  const hits = nameHits(rawText, pool)
  if (hits.length < 2) return null
  const bySet = new Map(sets.map((s) => [s.id, s]))
  const scored = hits.map((c) => ({ c, score: setHintScore(bySet.get(c.set_id), rawText) }))
  const best = Math.max(...scored.map((s) => s.score))
  if (best === 0) return null
  const top = scored.filter((s) => s.score === best)
  return top.length === 1 ? { card: top[0].c, via: 'ocr-set-hint' } : null
}

/**
 * Final answer for a finished scan.
 *
 * - OCR card and no confident photo match -> the OCR card (the tie-break).
 * - OCR card and a confident photo match naming a DIFFERENT card -> conflict:
 *   no answer, the app shows both and the user picks.
 * - No OCR card -> the photo match, if the worker/rules call it identified.
 *
 * `visionOk` is the caller's verdict on top-1 (identified, and in the chosen
 * set when one was chosen).
 */
export function decideAnswer({ ocrCard = null, top1 = null, autoAccept = false, margin = null, visionOk = false }) {
  const confident = autoAccept === true && (margin == null || margin >= CONFIDENT_MARGIN)
  const conflict = !!ocrCard && !!top1 && top1.id !== ocrCard.id && confident
  if (conflict) return { answer: null, conflict: true, source: null }
  if (ocrCard) return { answer: ocrCard, conflict: false, source: 'ocr' }
  if (visionOk && top1) return { answer: top1, conflict: false, source: 'vision' }
  return { answer: null, conflict: false, source: null }
}
