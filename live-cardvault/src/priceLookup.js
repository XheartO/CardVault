// Async scan-triggered price lookup decisions (migration 0022).
// Identification returns immediately; this decides whether the price
// panel should enqueue a background refresh and how to label its state.

const DAY_MS = 24 * 60 * 60 * 1000

/** Refresh when there is no estimate at all, or the newest observation
 * for the selected variant is older than a week. Fresh cached prices are
 * shown as-is — no lookup spam on every scan. */
export function shouldRequestPriceLookup(summary, now = Date.now()) {
  if (!summary) return false
  if (!summary.headline) return true
  const latestAt = summary.headline.latestAt
  if (!latestAt) return true
  return now - latestAt > 7 * DAY_MS
}

export function priceLookupStatusLabel(job) {
  if (!job) return ''
  switch (job.status) {
    case 'queued': return 'Refreshing live price…'
    case 'running': return 'Checking current market prices…'
    case 'done': return job.cached ? 'Price checked recently' : 'Live price refreshed'
    case 'no_source':
      return 'No live price source for this category yet — showing stored observations'
    case 'failed': return 'Live price check failed — showing stored observations'
    default: return ''
  }
}

export function isPriceLookupTerminal(job) {
  return ['done', 'no_source', 'failed'].includes(job?.status)
}

/** Poll cadence: fast at first, then back off; hard stop ~30s so the
 * result screen never spins forever. */
export function priceLookupPollDelay(attempt) {
  if (attempt < 4) return 1200
  if (attempt < 10) return 2500
  return 5000
}
export const PRICE_LOOKUP_MAX_POLLS = 16
