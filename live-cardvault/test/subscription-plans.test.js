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
  assert.doesNotMatch(jsx, /checkout|stripe|card number/i)
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /<SubscriptionPlans \/>/)
})
