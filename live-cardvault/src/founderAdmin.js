// Founder-admin UI helpers. The server is the authority: every admin
// RPC re-checks the two secured Travis Founder accounts (0038). This
// only decides whether to show the entry point.
export const FOUNDER_ADMIN_USERNAMES = ['starboytravi', 'xhearto']

export function isFounderAdminProfile(profile) {
  return Boolean(
    profile?.is_founder
    && FOUNDER_ADMIN_USERNAMES.includes(String(profile?.username || '').toLowerCase()),
  )
}

export function entitlementLabel(entitlement) {
  if (!entitlement || entitlement.tier === 'free') return 'Free'
  const tier = entitlement.tier === 'dealer' ? 'Dealer' : 'Pro'
  if (entitlement.source === 'founder_comp') {
    return `${tier} · Founder comp · permanent`
  }
  return entitlement.permanent ? `${tier} · permanent` : tier
}

export function tierRank(tier) {
  return tier === 'dealer' ? 2 : tier === 'pro' ? 1 : 0
}
