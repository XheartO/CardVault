// IridesMint subscription layout — DRAFT prices for Travis's approval.
// No checkout, payment, or fees exist yet (licensing/counsel gate). Beta is free.
// Monetization rule (Travis, Dec 29, 2026): identification, catalog
// images, and prices are FREE FOREVER. Paid plans charge only for
// services around cards (seller tools, alerts, marketplace services,
// analytics) — never for identification/images/prices. Enforced in
// src/rights.js + migration 0046 (paid surfaces also auto-exclude
// Magic/Lorcana/FaB/Pokemon/SWU catalog images).
export const SUBSCRIPTION_PLANS = [
  {
    id: 'free', name: 'Free', tagline: 'Start scanning',
    monthly: 0, yearly: 0,
    features: [
      'Scan & identify cards, front and back',
      'Scan-only collection (honest values, no catalog inflation)',
      'Raw price estimates with source + age — prices free forever',
      'Full Raw → PSA 10 exact-grade price ladder (free forever)',
      'Marketplace invite beta: buy, sell, offers, ratings',
      'Season Zero packs, XP and badges',
    ],
  },
  {
    id: 'pro', name: 'Pro', tagline: 'For serious collectors', popular: true,
    monthly: 7.99, yearly: 79.99,
    features: [
      'Everything in Free',
      'Price history charts; wishlist price-drop alerts (planned)',
      'Bulk scan sessions; offline queue priority (planned)',
      'Collection analytics: value change, set completion, top movers',
      'CSV export of your collection (planned)',
      'Priority support (planned)',
    ],
  },
  {
    id: 'dealer', name: 'Dealer', tagline: 'For sellers & shops',
    monthly: 19.99, yearly: 199.99,
    features: [
      'Everything in Pro',
      'Marketplace seller tools: bulk listings, offer inbox, sales dashboard',
      'Lower marketplace fees when fees launch (planned)',
      'Advanced analytics: realized vs. asking, sell-through, inventory aging',
      'Multi-collection / shop inventory views (planned)',
      'Priority support, fastest lane (planned)',
    ],
  },
]

export const COMPARISON_ROWS = [
  ['Card scanning & ID', true, true, true],
  ['Scan-only honest collection', true, true, true],
  ['Raw price estimates', true, true, true],
  ['Raw → PSA 10 grade ladder (free forever)', true, true, true],
  ['Price history (drop alerts planned)', false, true, true],
  ['Bulk scan + offline queue', 'Basic', true, true],
  ['Collection analytics', 'Basic', true, 'Advanced'],
  ['CSV export', false, 'Planned', 'Planned'],
  ['Marketplace buy/sell (beta)', true, true, true],
  ['Seller tools + sales dashboard', false, false, true],
  ['Lower future marketplace fees', false, false, 'Planned'],
  ['Support', 'Standard', 'Planned', 'Planned'],
]

export function planPrice(plan, cycle) {
  return cycle === 'yearly' ? plan.yearly : plan.monthly
}
export function yearlySavingsPct(plan) {
  if (!plan.monthly) return 0
  return Math.round((1 - plan.yearly / (plan.monthly * 12)) * 100)
}
