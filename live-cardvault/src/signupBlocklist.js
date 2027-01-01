// Founder signup blocklist (Jan 1, 2027). Client gate for Preview;
// migration 0051 stages the server-side table/RPC for promotion.
export const JOSEPH_CELIO_MESSAGE =
  "Your returned Michael Jordan's 1990s hoops + MY Collx account ban = FUCK YOU !"

export const FOUNDER_SIGNUP_BLOCKLIST = [
  { name: 'Joseph Celio', message: JOSEPH_CELIO_MESSAGE },
]

const squash = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Match name, username, display name, or email local-part variants. */
export function signupBlocklistMatch({ name, username, email, displayName } = {}) {
  const candidates = [name, username, displayName, String(email || '').split('@')[0]]
    .map(squash).filter(Boolean)
  for (const entry of FOUNDER_SIGNUP_BLOCKLIST) {
    const target = squash(entry.name)
    if (candidates.some((c) => c === target || c.includes(target))) return entry
  }
  return null
}
