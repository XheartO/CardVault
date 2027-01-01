// Marketplace pure helpers (Dec 22, 2026). Beta deals: IridesMint does
// not process payment and charges no fees yet — copy must stay honest.

export const MARKETPLACE_BETA_NOTE =
  'Invite-beta marketplace. IridesMint does not process payment or charge fees yet — buyer and seller arrange payment between themselves. Never pay outside a deal you opened here, and keep tracking proof.'

export const LISTING_STATUSES = {
  active: 'Live',
  reserved: 'Reserved — deal open',
  sold: 'Sold',
  ended: 'Ended',
  draft: 'Draft',
}

export const OFFER_STATUSES = {
  pending: 'Pending',
  countered: 'Seller countered',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
}

export const DEAL_STATUSES = {
  pending: 'Awaiting payment',
  paid: 'Payment confirmed by seller',
  shipped: 'Shipped',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  disputed: 'Disputed',
}

export function parseMoney(value, { label = 'Price', min = 0.01, max = 1000000 } = {}) {
  const text = String(value ?? '').replace(/[$,\s]/g, '')
  if (text === '') throw new Error(`${label} is required.`)
  const n = Number(text)
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`${label} must be between $${min} and $${max.toLocaleString()}.`)
  }
  return Math.round(n * 100) / 100
}

export function listingTotal(listing) {
  return Math.round((Number(listing?.price || 0) + Number(listing?.shipping_price || 0)) * 100) / 100
}

export function gradeLabel(listing) {
  if (listing?.grade_company && listing?.grade) return `${listing.grade_company} ${listing.grade}`
  return 'Raw'
}

export function variantLabel(variant) {
  if (!variant) return 'Base / default variant'
  return [variant.variant_name, variant.finish, variant.parallel_color,
    variant.print_run ? `/${variant.print_run}` : null, variant.language]
    .filter(Boolean).join(' · ') || 'Base / default variant'
}

/** Validate the sell form before any upload/RPC. Returns normalized
 * fields or throws a readable message. Exact variant + raw/grade are
 * never guessed: raw needs a condition, graded needs company+grade. */
export const REPORT_REASONS = [
  'wrong_card_or_variant', 'stolen_photos', 'counterfeit_suspected',
  'scam_or_off_platform_payment', 'prohibited_item', 'other',
]
export function isOfferExpired(offer, now = Date.now()) {
  return ['pending','countered'].includes(offer?.status)
    && offer?.expires_at && new Date(offer.expires_at).getTime() <= now
}
/** Catalog fallback only when server proved rights tier allows beta
 * display. Unknown/legacy payloads never render catalog art in a
 * listing (seller photos are required anyway) — T4 cannot leak. */
export function catalogPhotoAllowed(listing) {
  const r = listing?.catalog_photo_rights
  return Boolean(listing?.catalog_photo && r
    && ['T0','T1','T2','T3'].includes(r.rights_tier)
    && ['public','beta'].includes(r.display_scope))
}

export function validateListingForm(form) {
  if (!form?.cardId) throw new Error('Pick the exact card first.')
  const price = parseMoney(form.price, { label: 'Price' })
  const shipping = form.shippingPrice === '' || form.shippingPrice == null
    ? 0 : parseMoney(form.shippingPrice, { label: 'Shipping', min: 0, max: 500 })
  const gradeCompany = String(form.gradeCompany || '').trim() || null
  const grade = String(form.grade || '').trim() || null
  if ((gradeCompany === null) !== (grade === null)) {
    throw new Error('Grade company and grade go together — or leave both empty for raw.')
  }
  const condition = String(form.condition || '').trim() || null
  if (!gradeCompany && !condition) throw new Error('Choose a condition for a raw card.')
  if (String(form.description || '').length > 2000) {
    throw new Error('Description is too long (2000 characters max).')
  }
  if (!form.photoCount) throw new Error('Add at least one of your own photos of the exact card.')
  if (form.source === 'manual' && form.photoCount < 2) {
    throw new Error('Manual listings need at least 2 of your own photos — front and back of the exact card.')
  }
  if (form.photoCount > 8) throw new Error('Up to 8 photos per listing.')
  return {
    price,
    shippingPrice: shipping,
    gradeCompany,
    grade,
    condition,
    certificationNumber: String(form.cert || '').trim() || null,
    description: String(form.description || '').trim() || null,
    shippingMethod: String(form.shippingMethod || '').trim() || 'Tracked shipping',
    acceptsOffers: form.acceptsOffers !== false,
  }
}

/** Which lifecycle buttons a participant sees for a deal. */
export function dealActions(tx, uid) {
  if (!tx || !uid) return []
  const seller = tx.seller_id === uid
  const buyer = tx.buyer_id === uid
  if (!seller && !buyer) return []
  switch (tx.status) {
    case 'pending':
      return seller
        ? ['confirm_payment_received', 'cancel', 'message']
        : ['cancel', 'message']
    case 'paid':
      return seller
        ? ['mark_shipped', 'open_dispute', 'message']
        : ['open_dispute', 'message']
    case 'shipped':
      return buyer
        ? ['confirm_received', 'open_dispute', 'message']
        : ['open_dispute', 'message']
    case 'completed':
      return tx.my_review ? ['message'] : ['review', 'message']
    default:
      return ['message']
  }
}

export function offerActions(offer, uid, now = Date.now()) {
  if (!offer || !uid || isOfferExpired(offer, now)) return []
  if (offer.status === 'pending' && offer.seller_id === uid) return ['accept', 'counter', 'decline']
  if (offer.status === 'pending' && offer.buyer_id === uid) return ['withdraw']
  if (offer.status === 'countered' && offer.buyer_id === uid) return ['accept_counter', 'decline_counter', 'withdraw']
  return []
}

export function friendlyMarketplaceError(e) {
  const m = String(e?.message || '')
  const inner = m.match(/"message":"((?:[^"\\]|\\.)*)"/)?.[1]
  if (inner) return inner.replace(/\\"/g, '"')
  if (/42501|permission denied/i.test(m)) return 'That action is not allowed for your account.'
  return m.replace(/^Supabase \d+ on [^:]+:\s*/, '').slice(0, 220) || 'Something went wrong. Try again.'
}
