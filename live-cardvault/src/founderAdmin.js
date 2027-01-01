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

// Recent sign-ups (0053). Anonymous guest sessions are not sign-ups, so
// the panel hides them by default; secured accounts without a username
// yet (e.g. Trevor before claiming) stay visible — those are the ones
// Travis needs to spot and admit.
export function visibleSignups(signups, { hideAnonymous = true } = {}) {
  const rows = Array.isArray(signups) ? signups : []
  return hideAnonymous ? rows.filter((s) => !s?.is_anonymous) : rows
}

export function signupStatusLabel(signup) {
  if (!signup) return ''
  if (signup.is_anonymous) return 'Anonymous guest session'
  const parts = []
  parts.push(signup.email_confirmed ? 'Email confirmed' : 'Email unconfirmed')
  parts.push(signup.username ? 'Username claimed' : 'No username yet')
  parts.push(signup.beta_admitted ? 'Beta admitted' : 'Not admitted')
  return parts.join(' · ')
}

export function signupTitle(signup) {
  if (!signup) return 'Unknown'
  if (signup.username) return `@${signup.username}`
  if (signup.email) return signup.email
  return signup.is_anonymous ? 'Anonymous guest' : 'Secured account'
}

// Card photos (0055). Founder uploads live under founder-uploads/<uid>/
// and are the only storage objects the panel may delete; catalog
// source objects are preserved when their row is removed/replaced.
export function isFounderUploadPath(storagePath) {
  return /^founder-uploads\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+\.jpg$/i
    .test(String(storagePath || ''))
}

export function groupCardPhotos(images) {
  const rows = Array.isArray(images) ? images : []
  return {
    front: rows.filter((i) => i?.side === 'front'),
    back: rows.filter((i) => i?.side === 'back'),
  }
}

export function cardPhotoLabel(image, variants = []) {
  if (!image) return ''
  const variant = (variants || []).find((v) => v.id === image.variant_id)
  const parts = [
    variant ? (variant.variant_name || 'Variant') : 'Base / no variant',
    image.rights_tier || 'T3',
    image.display_scope || 'beta',
    image.source_name || image.source || 'unknown source',
    image.embedded ? 'embedded' : 'embedding pending',
  ]
  return parts.join(' · ')
}
