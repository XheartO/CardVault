// Front+Back scanning: combine two independent scan sessions (one per side)
// into one answer. Pure logic, unit-tested in test/scan-sides.test.js.
//
// Each side contributes its top-3 similarities; a card seen by BOTH sides
// gets both scores, so agreement naturally outranks a one-sided match.
// `agree` is true only when both sides' #1 is the same card.

export function combineSideResults(front, back) {
  const sides = [
    { key: 'front', result: front },
    { key: 'back', result: back },
  ].filter((s) => s.result)
  const byId = new Map()
  for (const { key, result } of sides) {
    ;(result.topCards || []).forEach((card, i) => {
      if (!card?.id) return
      const sim = typeof card.similarity === 'number' ? card.similarity : 0
      const entry = byId.get(card.id) || { card, score: 0, frontSim: null, backSim: null, frontRank: null, backRank: null }
      entry.score += sim
      entry[`${key}Sim`] = sim
      entry[`${key}Rank`] = i + 1
      // Keep the richer card row (front wins ties: it carries variant art).
      if (key === 'front') entry.card = card
      byId.set(card.id, entry)
    })
    // An OCR-named card with no vision rank still counts as evidence.
    const ocr = result.ocrCard
    if (ocr?.id && !byId.has(ocr.id)) {
      byId.set(ocr.id, { card: ocr, score: 0.5, frontSim: null, backSim: null, frontRank: null, backRank: null, ocrOnly: key })
    }
  }
  const ranked = [...byId.values()].sort((a, b) => b.score - a.score)
  const frontTop = front?.topCards?.[0] || null
  const backTop = back?.topCards?.[0] || null
  const agree = !!frontTop && !!backTop && frontTop.id === backTop.id
  const bothSeen = ranked.filter((r) => r.frontSim != null && r.backSim != null)
  // Combined confidence: mean of the winning card's side similarities
  // (one-sided winners keep their single similarity, capped below agree).
  const winner = ranked[0] || null
  let confidence = null
  if (winner) {
    const sims = [winner.frontSim, winner.backSim].filter((v) => v != null)
    confidence = sims.length ? sims.reduce((a, b) => a + b, 0) / sims.length : null
  }
  return {
    ranked,
    cards: ranked.map((r) => ({ ...r.card, similarity: r.frontSim ?? r.backSim ?? r.card.similarity ?? null, combinedScore: r.score })),
    agree,
    frontTop,
    backTop,
    bothSeenCount: bothSeen.length,
    confidence,
    // Which session may save which card (scan-only rule: the picked card
    // must be in that session's top-3 / OCR evidence).
    sessionFor(cardId) {
      if (!cardId) return front?.session?.id || back?.session?.id || null
      const entry = byId.get(cardId)
      if (entry?.frontRank != null || front?.ocrCard?.id === cardId) return front?.session?.id || null
      if (entry?.backRank != null || back?.ocrCard?.id === cardId) return back?.session?.id || null
      return front?.session?.id || back?.session?.id || null
    },
  }
}

export const SIDE_MODES = [
  ['front', 'Front only'],
  ['front-back', 'Front + Back'],
]
