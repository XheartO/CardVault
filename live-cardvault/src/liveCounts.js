// Live catalog counter logic (pure, tested). Counts are real DB exact
// counts refreshed by polling; these helpers only merge/format them.

export const LIVE_POLL_MS = 45000
export const LIVE_CONCURRENCY = 3

/** Merge fresh counts into previous categories. A failed/null fresh count
 * keeps the last known count — never blanks or zeroes a real number. */
export function mergeCategoryCounts(prevCats, freshBySlug) {
  return (prevCats || []).map((c) => {
    const fresh = freshBySlug?.[c.slug]
    return Number.isFinite(fresh) && fresh >= 0 ? { ...c, count: fresh } : c
  }).sort((a, b) => (b.count || 0) - (a.count || 0))
}

/** Which slugs grew between two snapshots (for the pulse animation). */
export function grownSlugs(prevCats, nextCats) {
  const prev = new Map((prevCats || []).map((c) => [c.slug, c.count]))
  return (nextCats || []).filter((c) => prev.has(c.slug) && c.count > prev.get(c.slug)).map((c) => c.slug)
}

/** Eased intermediate value for count-up animation, clamped to target. */
export function countUpValue(from, to, t) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return to
  const k = Math.min(1, Math.max(0, t))
  const eased = 1 - Math.pow(1 - k, 3)
  return Math.round(from + (to - from) * eased)
}

export function formatCount(n) {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '…'
}
