import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  priceEnvKey, validateCheckoutRequest, paidAccessActive,
  hasTier, billingCta, subscriptionSummary,
} from '../src/billing.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('checkout request validation + price env keys (no client price IDs)', () => {
  assert.deepEqual(validateCheckoutRequest('pro', 'monthly'),
    { ok: true, plan: 'pro', cycle: 'monthly' })
  assert.equal(validateCheckoutRequest('free', 'monthly').ok, false)
  assert.equal(validateCheckoutRequest('pro', 'weekly').ok, false)
  assert.equal(priceEnvKey('dealer', 'yearly'), 'STRIPE_PRICE_DEALER_YEARLY')
  assert.equal(priceEnvKey('free', 'monthly'), null)
})

test('paid access mirrors webhook sync rules; comps separate', () => {
  const future = new Date(Date.now() + 864e5).toISOString()
  const past = new Date(Date.now() - 864e5).toISOString()
  assert.equal(paidAccessActive('active', future), true)
  assert.equal(paidAccessActive('trialing', future), true)
  assert.equal(paidAccessActive('past_due', future), true)
  assert.equal(paidAccessActive('past_due', past), false)
  assert.equal(paidAccessActive('canceled', future), false)
  assert.equal(paidAccessActive('unpaid', future), false)
  assert.equal(hasTier({ tier: 'dealer', source: 'founder_comp' }, 'pro'), true)
  assert.equal(hasTier({ tier: 'free' }, 'pro'), false)
})

test('disabled billing offers waitlist only, never checkout', () => {
  assert.equal(billingCta({ billingEnabled: false, entitlement: { tier: 'free' },
    plan: 'pro', joinedPlan: '' }), 'waitlist')
  assert.equal(billingCta({ billingEnabled: false, entitlement: { tier: 'free' },
    plan: 'pro', joinedPlan: 'pro' }), 'waitlisted')
  assert.equal(billingCta({ billingEnabled: true, entitlement: { tier: 'free' },
    plan: 'pro', joinedPlan: '' }), 'checkout')
  assert.equal(billingCta({ billingEnabled: true,
    entitlement: { tier: 'dealer', source: 'founder_comp' },
    plan: 'pro', joinedPlan: '' }), 'included')
  assert.match(subscriptionSummary({ status: 'active', cancel_at_period_end: true,
    current_period_end: '2027-01-01T00:00:00Z' }), /Cancels/)
  assert.match(subscriptionSummary({ status: 'past_due' }), /Payment issue/)
})

test('migration 0039 ships disabled, RPC-only, service-role sync', () => {
  const sql = read('../migrations/0039_billing_scaffold.sql')
  assert.match(sql, /enabled boolean not null default false/)
  assert.match(sql, /billing scaffold must ship disabled/)
  assert.match(sql, /create table if not exists public\.billing_subscriptions/)
  assert.match(sql, /create table if not exists public\.billing_events/)
  assert.match(sql, /on conflict \(provider_event_id\) do nothing/)
  for (const t of ['billing_config', 'billing_customers',
                   'billing_subscriptions', 'billing_events']) {
    assert.match(sql, new RegExp(
      `revoke all on table public\\.${t} from public, anon, authenticated`))
  }
  assert.match(sql, /grant execute on function public\.get_my_billing\(\) to authenticated/)
  assert.match(sql, /to service_role/)
  assert.doesNotMatch(sql, /grant execute[^;]*billing_apply_subscription[^;]*to authenticated/)
  // Founder comps untouched by paid sync.
  assert.match(sql, /source = 'paid'/)
  assert.doesNotMatch(sql, /update public\.premium_entitlements[^;]*founder_comp/)
})

test('edge functions fail closed and webhook verifies signature', () => {
  const shared = read('../supabase/functions/_shared/billing.ts')
  assert.match(shared, /BILLING_ENABLED/)
  assert.match(shared, /sk_test_/)
  assert.match(shared, /sk_live_/)
  assert.match(shared, /billing_disabled/)
  const hook = read('../supabase/functions/billing-webhook/index.ts')
  assert.match(hook, /verifySignature/)
  assert.match(hook, /stripe-signature/)
  assert.match(hook, /mode_mismatch/)
  assert.match(hook, /billing_apply_subscription/)
  const checkout = read('../supabase/functions/billing-checkout/index.ts')
  assert.match(checkout, /mode: "subscription"/)
  assert.match(checkout, /client_reference_id/)
  const portal = read('../supabase/functions/billing-portal/index.ts')
  assert.match(portal, /billing_portal\/sessions/)
  for (const src of [shared, hook, checkout, portal]) {
    assert.doesNotMatch(src, /sk_(test|live)_[A-Za-z0-9]{8,}/)
  }
})

test('plans screen: waitlist while disabled, manage only when enabled', () => {
  const jsx = read('../src/SubscriptionPlans.jsx')
  assert.match(jsx, /Beta is free/)
  assert.match(jsx, /no payment is taken here/)
  assert.match(jsx, /billing_enabled === true/)
  assert.match(jsx, /Manage \/ cancel subscription/)
  assert.doesNotMatch(jsx, /card number/i)
})
