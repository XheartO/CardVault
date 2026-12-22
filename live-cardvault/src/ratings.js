// Buyer/seller 5-star rating view model (migration 0024).
// Two separate ratings per account. No ratings is an honest state,
// never rendered as 0 stars or a fake average.

export function normalizeRatings(payload) {
  const one = (r) => {
    const count = Number(r?.count) || 0
    const average = count > 0 && Number.isFinite(Number(r?.average))
      ? Math.min(5, Math.max(1, Number(r.average))) : null
    return { average, count, hasRatings: count > 0 && average != null }
  }
  return { buyer: one(payload?.buyer), seller: one(payload?.seller) }
}

/** Star fill per position: 1 full, 0.5 half, 0 empty. */
export function starFills(average) {
  if (!Number.isFinite(Number(average))) return [0, 0, 0, 0, 0]
  const a = Math.min(5, Math.max(0, Number(average)))
  return [1, 2, 3, 4, 5].map((i) => (a >= i ? 1 : a >= i - 0.5 ? 0.5 : 0))
}

export function ratingLabel(role, r) {
  const name = role === 'buyer' ? 'Buyer rating' : 'Seller rating'
  if (!r?.hasRatings) return `${name}: No ratings yet`
  return `${name}: ${r.average.toFixed(1)} of 5 stars from ${r.count} review${r.count === 1 ? '' : 's'}`
}
