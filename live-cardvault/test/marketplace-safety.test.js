const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')
const view = read('src/MarketplaceView.jsx')
const sql = read('migrations/0052_marketplace_safety.sql')

test('manual listings need front+back photos client-side', async () => {
  const m = await import('../src/marketplace.js')
  const base = { cardId: 'x', price: '25', condition: 'near_mint', source: 'manual' }
  assert.throws(() => m.validateListingForm({ ...base, photoCount: 1 }), /front and back/)
  assert.ok(m.validateListingForm({ ...base, photoCount: 2 }))
  assert.ok(m.validateListingForm({ ...base, source: 'scan', photoCount: 1 }))
})

test('catalog fallback only with proven beta rights tier', async () => {
  const m = await import('../src/marketplace.js')
  assert.strictEqual(m.catalogPhotoAllowed({ catalog_photo: 'a.jpg' }), false)
  assert.strictEqual(m.catalogPhotoAllowed({ catalog_photo: 'a.jpg',
    catalog_photo_rights: { rights_tier: 'T4', display_scope: 'hidden' } }), false)
  assert.strictEqual(m.catalogPhotoAllowed({ catalog_photo: 'a.jpg',
    catalog_photo_rights: { rights_tier: 'T3', display_scope: 'beta' } }), true)
  assert.doesNotMatch(view, /listing\.catalog_photo \? imageUrl/)
})

test('expired offers expose no actions and label Expired', async () => {
  const m = await import('../src/marketplace.js')
  const offer = { buyer_id: 'b', seller_id: 's', status: 'pending',
    expires_at: new Date(Date.now() - 1000).toISOString() }
  assert.deepStrictEqual(m.offerActions(offer, 's'), [])
  assert.strictEqual(m.isOfferExpired(offer), true)
  assert.match(view, /isOfferExpired\(o\) \? 'Expired'/)
})

test('report categories + block confirm in UI', async () => {
  const m = await import('../src/marketplace.js')
  assert.ok(m.REPORT_REASONS.includes('counterfeit_suspected'))
  assert.match(view, /window\.confirm\('Block this seller/)
})

test('0052 server guards: manual dup, blocked offers, wash ratings, tier gate', () => {
  for (const marker of [
    'manual listings need at least 2', 'live manual listing for this exact card',
    'listing photos must be distinct', 'rights_display_allowed',
    "'beta')", 'catalog_photo_rights', 'offer_expired',
    'pick a report category', 'report limit reached',
    'counts_toward_rating', "interval '30 days'",
    "v_l.source <> 'manual'", 'Scan the card to add it',
  ]) assert.ok(sql.includes(marker), marker)
  assert.match(sql, /p_action in \('accept','counter','accept_counter'\)[\s\S]{0,120}marketplace_blocked/)
  assert.doesNotMatch(sql, /stripe|commission|fee_percent/i)
})
