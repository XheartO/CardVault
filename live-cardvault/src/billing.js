// Subscription billing client logic — scaffold, DISABLED (Dec 25, 2026).
// No Stripe account is connected and no checkout exists. The server
// kill-switch (billing_config.enabled, migration 0039) is authoritative;
// this module only shapes requests/UI state for when Travis enables it.

export const BILLING_PLANS = ['pro', 'dealer']
export const BILLING_CYCLES = ['monthly', 'yearly']

// Stripe Price IDs live in edge-function secrets, keyed like this.
// Never put secret keys or price IDs in the client bundle.
export function priceEnvKey(plan, cycle) {
  if (!BILLING_PLANS.includes(plan) || !BILLING_CYCLES.includes(cycle)) return null
  return `STRIPE_PRICE_${plan.toUpperCase()}_${cycle.toUpperCase()}`
}

export function validateCheckoutRequest(plan, cycle) {
  if (!BILLING_PLANS.includes(plan)) return { ok: false, error: 'unknown_plan' }
  if (!BILLING_CYCLES.includes(cycle)) return { ok: false, error: 'unknown_cycle' }
  return { ok: true, plan, cycle }
}

// Provider status -> does paid access stay on? Mirrors
// billing_apply_subscription (0039): trialing/active/past_due within the
// paid period. Founder comps are separate and never expire here.
export function paidAccessActive(status, periodEnd, now = Date.now()) {
  if (!['trialing', 'active', 'past_due'].includes(status)) return false
  if (!periodEnd) return true
  return new Date(periodEnd).getTime() > now
}

const TIER_RANK = { free: 0, pro: 1, dealer: 2 }
export function hasTier(entitlement, required) {
  return (TIER_RANK[entitlement?.tier] ?? 0) >= (TIER_RANK[required] ?? 99)
}

// What the plans screen may offer. Disabled billing => waitlist only,
// never a checkout button. Comped users never see a paywall for their tier.
export function billingCta({ billingEnabled, entitlement, plan, joinedPlan }) {
  if (hasTier(entitlement, plan)) return 'included'
  if (!billingEnabled) return joinedPlan === plan ? 'waitlisted' : 'waitlist'
  return 'checkout'
}

export function subscriptionSummary(sub) {
  if (!sub) return null
  const end = sub.current_period_end
    ? new Date(sub.current_period_end).toLocaleDateString()
    : null
  if (sub.status === 'active' && sub.cancel_at_period_end)
    return `Cancels ${end || 'at period end'} — access until then.`
  if (sub.status === 'active' || sub.status === 'trialing')
    return `Renews ${end || 'next period'}.`
  if (sub.status === 'past_due')
    return 'Payment issue — update your card to keep access.'
  if (sub.status === 'canceled') return 'Cancelled.'
  return `Status: ${sub.status}.`
}
