// Image rights tiers T0-T4 + display gating (migration 0046,
// Dec 29, 2026). Mirrors public.rights_display_allowed in the DB;
// the server function is the authority, this is the client mirror so
// gated art never renders (placeholder tile instead of a broken img).
//
// Travis monetization rule (approved Dec 29, 2026): identification,
// catalog images, and prices are FREE FOREVER. Paid plans charge
// only for services around cards (seller tools, alerts, marketplace
// services, analytics). No paywall may gate identification/images/
// prices, and paid surfaces auto-exclude Magic / Lorcana / Flesh
// and Blood / Pokemon / Star Wars Unlimited catalog images.

export const RIGHTS_TIERS = ['T0', 'T1', 'T2', 'T3', 'T4']

export const MONETIZATION_RULE = Object.freeze({
  freeForever: ['identification', 'catalog_images', 'prices'],
  paidServicesOnly: [
    'seller_tools', 'alerts', 'marketplace_services',
    'analytics', 'exports', 'support',
  ],
  paywallExcludedCategories: [
    'magic', 'lorcana', 'flesh-and-blood', 'pokemon', 'star-wars',
  ],
  text: 'Identification, catalog images, and prices are free forever. '
    + 'Paid plans charge only for services around cards.',
})

/** A feature that must stay free can never sit behind a paywall. */
export function isFreeForever(feature) {
  return MONETIZATION_RULE.freeForever.includes(feature)
}
export function paywallAllowedFor(feature) {
  return !isFreeForever(feature)
    && MONETIZATION_RULE.paidServicesOnly.includes(feature)
}

export const RIGHTS_NOTICES = Object.freeze({
  magic: 'Unofficial Fan Content permitted under the Fan Content Policy. '
    + 'Not approved/endorsed by Wizards. Portions of the materials used '
    + 'are property of Wizards of the Coast. ©Wizards of the Coast LLC.',
  lorcana: 'Disney Lorcana: this content uses trademarks and/or copyrights '
    + 'associated with Disney Lorcana TCG, used under Ravensburger\u2019s '
    + 'Community Code. IridesMint is expressly prohibited from charging '
    + 'you to use or access this content. Not published or endorsed by '
    + 'Disney or Ravensburger.',
  'flesh-and-blood': '© Legend Story Studios. Flesh and Blood™ is a '
    + 'trademark of Legend Story Studios. IridesMint is not affiliated '
    + 'with or endorsed by Legend Story Studios.',
})

export const GENERIC_RIGHTS_NOTICE =
  'Unofficial, not endorsed by the rights holder. Card art © its '
  + 'respective owner; shown for identification.'

export function rightsNotice(category, attributionText) {
  return attributionText || RIGHTS_NOTICES[category] || GENERIC_RIGHTS_NOTICE
}

/**
 * Display decision for one catalog image.
 * image: { rights_tier, display_scope, source_name, category }
 * surface: 'public' | 'share' | 'marketing' | 'beta' | 'internal' | 'paid'
 * killSwitches: [{ scope_type, scope_value, hidden }]
 * Rows without rights fields (pre-0046 payloads) default to T3/beta:
 * visible in beta, never public/share/paid.
 */
export function canDisplayImage(image, surface = 'beta', killSwitches = []) {
  const tier = image?.rights_tier || 'T3'
  const scope = image?.display_scope || 'beta'
  const category = image?.category || null
  const sourceName = image?.source_name || null
  if (surface === 'internal') return true
  const killed = (killSwitches || []).some((k) => k?.hidden && (
    (k.scope_type === 'category' && k.scope_value === category)
    || (k.scope_type === 'source_name' && k.scope_value === sourceName)
    || (k.scope_type === 'tier' && k.scope_value === tier)
  ))
  if (killed) return false
  if (surface === 'public' || surface === 'share' || surface === 'marketing') {
    return (tier === 'T0' || tier === 'T1') && scope === 'public'
  }
  if (surface === 'beta') {
    return ['T0', 'T1', 'T2', 'T3'].includes(tier)
      && (scope === 'public' || scope === 'beta')
  }
  if (surface === 'paid') {
    return (tier === 'T0' || tier === 'T1') && scope === 'public'
      && !MONETIZATION_RULE.paywallExcludedCategories.includes(category)
  }
  return false
}

export const IMAGE_UNAVAILABLE_LABEL = 'Image unavailable'

const LISTING_RE = /listing|ebay|comc|mercari|pwcc|picclick|auction|whatnot|goldin|fanaticscollect|pristineauction|invaluable|collectors\.com|psa|ricardostatic|sample/i
const CATEGORY_SOURCE = {
  magic: 'scryfall', pokemon: 'tcgdex', yugioh: 'ygoprodeck',
  lorcana: 'lorcast', onepiece: 'optcgapi', digimon: 'digimoncard-io',
  'flesh-and-blood': 'lss-official', 'star-wars': 'swu-db',
  'dragon-ball-masters': 'bandai-official',
  'dragon-ball-fusion-world': 'bandai-official',
  'dragon-ball-historical-ccg': 'bandai-official',
}

/**
 * Mirror of public.rights_classify (0046) for rows whose physical
 * backfill batch has not run yet (rights_reviewed_at null). Once a
 * row is reviewed, its stored tier/scope/source_name win.
 */
export function classifyImage({ category, side, source, storage_path } = {}) {
  const src = String(source || '')
  const tier = (LISTING_RE.test(src) || /sample/i.test(String(storage_path || ''))
    || (category === 'onepiece' && side === 'front'))
    ? 'T4'
    : ['magic', 'lorcana', 'flesh-and-blood'].includes(category) ? 'T1' : 'T3'
  let sourceName = CATEGORY_SOURCE[category] || 'unknown'
  if (/shared.*back|canonical.*back|card-back|card back/i.test(src)) sourceName = 'shared-back'
  else if (/comc/i.test(src)) sourceName = 'comc'
  else if (/pwcc/i.test(src)) sourceName = 'pwcc'
  else if (/ebay|picclick/i.test(src)) sourceName = 'ebay-listing'
  else if (/mercari/i.test(src)) sourceName = 'mercari-listing'
  else if (/psa|collectors\.com/i.test(src)) sourceName = 'psa-cert'
  else if (/scryfall/i.test(src)) sourceName = 'scryfall'
  else if (/tcgdex/i.test(src)) sourceName = 'tcgdex'
  else if (/ygoprodeck/i.test(src)) sourceName = 'ygoprodeck'
  else if (/lorcast/i.test(src)) sourceName = 'lorcast'
  else if (/optcg/i.test(src)) sourceName = 'optcgapi'
  else if (/digimoncard/i.test(src)) sourceName = 'digimoncard-io'
  else if (/swu-?db/i.test(src)) sourceName = 'swu-db'
  else if (/listing|auction|whatnot|goldin|ricardostatic/i.test(src)) sourceName = 'listing-other'
  return {
    rights_tier: tier,
    display_scope: tier === 'T1' ? 'public' : tier === 'T4' ? 'hidden' : 'beta',
    source_name: sourceName,
  }
}

/** Effective rights fields: stored values once reviewed, else classify. */
export function effectiveRights(image) {
  if (!image) return image
  if (image.rights_reviewed_at) return image
  if (!image.source && !image.category) return image
  return { ...image, ...classifyImage(image) }
}
