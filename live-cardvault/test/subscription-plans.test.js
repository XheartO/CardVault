import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SUBSCRIPTION_PLANS, COMPARISON_ROWS, planPrice, yearlySavingsPct } from '../src/subscriptionPlans.js'

test('draft plan prices undercut CollX tiers', () => {
  const byId = Object.fromEntries(SUBSCRIPTION_PLANS.map((p) => [p.id, p]))
  assert.equal(byId.free.monthly, 0)
  assert.equal(byId.pro.monthly, 7.99); assert.equal(byId.pro.yearly, 79.99)
  assert.equal(byId.dealer.monthly, 19.99); assert.equal(byId.dealer.yearly, 199.99)
  assert.equal(planPrice(byId.pro, 'yearly'), 79.99)
  assert.ok(yearlySavingsPct(byId.pro) >= 15)
  assert.equal(COMPARISON_ROWS.length, 12)
})

test('paywall is honest: beta free, waitlist only, no checkout', () => {
  const jsx = readFileSync(new URL('../src/SubscriptionPlans.jsx', import.meta.url), 'utf8')
  assert.match(jsx, /Beta is free/)
  assert.match(jsx, /no payment is taken here/)
  assert.match(jsx, /join .* waitlist/i)
  // Billing scaffold (0039) may reference checkout, but only behind the
  // server kill-switch; no card fields ever in-app.
  assert.match(jsx, /billing_enabled === true/)
  assert.doesNotMatch(jsx, /card number/i)
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /<SubscriptionPlans \/>/)
})

test('unbuilt CSV/alerts/priority perks are labelled planned, not included', () => {
  const byId = Object.fromEntries(SUBSCRIPTION_PLANS.map((p) => [p.id, p]))
  const pro = byId.pro.features.join('\n')
  const dealer = byId.dealer.features.join('\n')
  assert.match(pro, /wishlist price-drop alerts \(planned\)/)
  assert.match(pro, /offline queue priority \(planned\)/)
  assert.match(pro, /CSV export of your collection \(planned\)/)
  assert.match(pro, /Priority support \(planned\)/)
  assert.match(dealer, /Priority support, fastest lane \(planned\)/)
  const row = (label) => COMPARISON_ROWS.find(([l]) => l.startsWith(label))
  assert.deepEqual(row('CSV export'), ['CSV export', false, 'Planned', 'Planned'])
  assert.deepEqual(row('Support'), ['Support', 'Standard', 'Planned', 'Planned'])
  assert.match(row('Price history')[0], /drop alerts planned/)
})

test('waitlist is server-authoritative, not localStorage (0033)', () => {
  const jsx = readFileSync(new URL('../src/SubscriptionPlans.jsx', import.meta.url), 'utf8')
  assert.match(jsx, /joinSubscriptionWaitlist/)
  assert.match(jsx, /getMySubscriptionWaitlist/)
  // Server waitlist (0033) exists, so the notify promise stays; the stale
  // local-only downgrade copy must not come back.
  assert.match(jsx, /we'll notify you at launch/)
  assert.match(jsx, /Notify me — join/)
  assert.doesNotMatch(jsx, /Saved on this device only|Nothing was sent/)
  assert.doesNotMatch(jsx, /localStorage/)
  const sql = readFileSync(new URL('../migrations/0033_subscription_waitlist.sql', import.meta.url), 'utf8')
  assert.match(sql, /enable row level security/)
  assert.match(sql, /revoke all on table public\.subscription_waitlist from public, anon, authenticated/)
  assert.match(sql, /grant execute on function public\.join_subscription_waitlist\(text, text\) to authenticated/)
  assert.doesNotMatch(sql, /grant execute[^;]*to anon/)
})
