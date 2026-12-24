// User lookup helpers: claimed profiles only, safe public fields only.
export function normalizeUserQuery(q) {
  return String(q || '').trim().replace(/^@+/, '').replace(/[%_,()]/g, '').slice(0, 40)
}
export function profileBadges(p) {
  const out = []
  if (p?.is_founder) out.push('Founder')
  if (p?.is_og) out.push('OG')
  if (p?.is_beta_tester) out.push('Beta')
  return out
}
export function rankProfiles(rows, q) {
  const query = normalizeUserQuery(q).toLowerCase()
  return [...(rows || [])]
    .filter((p) => p?.username)
    .sort((a, b) => {
      const score = (p) => {
        const u = String(p.username).toLowerCase()
        const d = String(p.display_name || '').toLowerCase()
        if (u === query) return 0
        if (u.startsWith(query)) return 1
        if (d.startsWith(query)) return 2
        if (u.includes(query)) return 3
        return 4
      }
      return score(a) - score(b) || String(a.username).localeCompare(String(b.username))
    })
}
export function followerLabel(n) {
  const x = Number.isFinite(Number(n)) ? Math.max(0, Math.floor(Number(n))) : 0
  return `${x.toLocaleString()} follower${x === 1 ? '' : 's'}`
}
