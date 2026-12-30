// Beta Explorer Challenge display helpers (0049). All counts are
// server-verified; the client only formats what the RPC returns.
export const BETA_EXPLORER = { distinct: 20, hard: 5, days: 7, xp: 250 }

export function missionProgress(m) {
  if (!m) return { distinctPct: 0, hardPct: 0, remaining: BETA_EXPLORER.distinct, hardRemaining: BETA_EXPLORER.hard }
  const d = Math.min(m.distinct_count || 0, m.target_distinct || BETA_EXPLORER.distinct)
  const h = Math.min(m.hard_count || 0, m.target_hard || BETA_EXPLORER.hard)
  return {
    distinctPct: Math.round((d / (m.target_distinct || BETA_EXPLORER.distinct)) * 100),
    hardPct: Math.round((h / (m.target_hard || BETA_EXPLORER.hard)) * 100),
    remaining: Math.max(0, (m.target_distinct || BETA_EXPLORER.distinct) - d),
    hardRemaining: Math.max(0, (m.target_hard || BETA_EXPLORER.hard) - h),
  }
}

export function missionTimeLeft(m, now = Date.now()) {
  if (!m?.ends_at || m.status !== 'active') return null
  const ms = new Date(m.ends_at).getTime() - now
  if (ms <= 0) return 'ended'
  const days = Math.floor(ms / 86400000)
  const hours = Math.floor((ms % 86400000) / 3600000)
  return days > 0 ? `${days}d ${hours}h left` : `${hours}h left`
}
