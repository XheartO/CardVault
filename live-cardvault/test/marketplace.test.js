const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const app = read('src/App.jsx')
const view = read('src/MarketplaceView.jsx')
const sql = read('migrations/0028_marketplace.sql')

test('marketplace helpers: money, totals, exact grade/variant labels', async () => {
  const m = await import('../src/marketplace.js')
  assert.strictEqual(m.parseMoney('$1,250.50'), 1250.5)
  assert.throws(() => m.parseMoney('0'), /between/)
  assert.strictEqual(m.listingTotal({ price: 20, shipping_price: 5 }), 25)
  assert.strictEqual(m.gradeLabel({ grade_company: 'PSA', grade: '10' }), 'PSA 10')
  assert.strictEqual(m.gradeLabel({}), 'Raw')
  assert.match(m.variantLabel({ variant_name: 'Silver Prizm', print_run: 99 }), /Silver Prizm.*\/99/)
  assert.match(m.MARKETPLACE_BETA_NOTE, /does not process payment/)
})

test('sell validation: raw needs condition, graded needs pair, photos required', async () => {
  const m = await import('../src/marketplace.js')
  const base = { cardId: 'x', price: '25', shippingPrice: '5', photoCount: 2 }
  assert.throws(() => m.validateListingForm(base), /condition/)
  assert.throws(() => m.validateListingForm({ ...base, gradeCompany: 'PSA' }), /together/)
  assert.throws(() => m.validateListingForm({ ...base, condition: 'near_mint', photoCount: 0 }), /photos/)
  const ok = m.validateListingForm({ ...base, gradeCompany: 'PSA', grade: '9', cert: '123' })
  assert.strictEqual(ok.gradeCompany, 'PSA')
  assert.strictEqual(ok.price, 25)
})

test('deal/offer actions are role- and status-scoped, review reachable', async () => {
  const m = await import('../src/marketplace.js')
  const tx = { buyer_id: 'b', seller_id: 's', status: 'pending' }
  assert.ok(m.dealActions(tx, 's').includes('confirm_payment_received'))
  assert.ok(!m.dealActions(tx, 'b').includes('confirm_payment_received'))
  assert.ok(m.dealActions({ ...tx, status: 'shipped' }, 'b').includes('confirm_received'))
  assert.ok(m.dealActions({ ...tx, status: 'completed' }, 'b').includes('review'))
  assert.deepStrictEqual(m.dealActions(tx, 'stranger'), [])
  const offer = { buyer_id: 'b', seller_id: 's', status: 'pending' }
  assert.deepStrictEqual(m.offerActions(offer, 's'), ['accept', 'counter', 'decline'])
  assert.deepStrictEqual(m.offerActions({ ...offer, status: 'countered' }, 'b'),
    ['accept_counter', 'decline_counter', 'withdraw'])
})

test('marketplace UI: browse/sell/offers/deals/alerts, no fake listings', () => {
  for (const marker of ['Browse', 'Sell a card', 'Offers', 'Deals', 'Alerts',
    'From collection', 'From a scan', 'Manual lookup', 'Exact variant',
    'Your photos of the exact card', 'Make offer', 'Confirm payment received',
    'Mark shipped', 'Confirm delivery', 'Submit rating', 'Report listing',
    'Block seller', 'No live listings', 'No fake listings']) {
    assert.ok(view.includes(marker), marker)
  }
  assert.match(app, /MarketplaceEntry/)
  assert.match(app, /openMarketplace\('sell'\)/)
  assert.doesNotMatch(app, /Marketplace coming soon/)
})

test('migration: RPC-only writes, duplicate prevention, honest payment state', () => {
  for (const marker of [
    'listings_one_live_per_item', 'listings_one_live_per_cert',
    'offers_one_open_per_buyer', 'marketplace_require_member',
    'beta_admitted_at is null', 'not_processed_by_iridesmint',
    'create_marketplace_listing', 'respond_marketplace_offer',
    'advance_marketplace_transaction', 'marketplace_notifications',
    'report_marketplace_listing', "bucket_id = 'listing-photos'",
  ]) assert.ok(sql.includes(marker), marker)
  assert.match(sql, /revoke insert, update, delete on public\.listings/)
  assert.match(sql, /revoke all on function public\.marketplace_open_deal/)
  assert.doesNotMatch(sql, /insert into public\.listings[\s\S]{0,200}'active'[\s\S]{0,200}seed/i)
})
