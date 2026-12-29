import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  canDisplayImage, isFreeForever, paywallAllowedFor,
  MONETIZATION_RULE, rightsNotice,
} from '../src/rights.js'
import { SUBSCRIPTION_PLANS, COMPARISON_ROWS } from '../src/subscriptionPlans.js'

const img = (tier, scope, category = 'magic', source_name = 'scryfall') =>
  ({ rights_tier: tier, display_scope: scope, category, source_name })

test('public/share/marketing render T0/T1 public-scope only', () => {
  for (const surface of ['public', 'share', 'marketing']) {
    assert.equal(canDisplayImage(img('T0', 'public'), surface), true)
    assert.equal(canDisplayImage(img('T1', 'public'), surface), true)
    assert.equal(canDisplayImage(img('T2', 'beta'), surface), false)
    assert.equal(canDisplayImage(img('T3', 'beta', 'pokemon', 'tcgdex'), surface), false)
    assert.equal(canDisplayImage(img('T4', 'hidden', 'basketball', 'ebay-listing'), surface), false)
    assert.equal(canDisplayImage(img('T1', 'beta'), surface), false)
  }
})

test('beta renders T0-T3, never T4 quarantine', () => {
  assert.equal(canDisplayImage(img('T3', 'beta', 'yugioh', 'ygoprodeck'), 'beta'), true)
  assert.equal(canDisplayImage(img('T1', 'public'), 'beta'), true)
  assert.equal(canDisplayImage(img('T4', 'hidden', 'onepiece', 'optcgapi'), 'beta'), false)
  assert.equal(canDisplayImage(img('T4', 'hidden', 'basketball', 'comc'), 'internal'), true)
})

test('pre-0046 rows default to T3/beta: beta yes, public no', () => {
  assert.equal(canDisplayImage({}, 'beta'), true)
  assert.equal(canDisplayImage({}, 'public'), false)
  assert.equal(canDisplayImage(null, 'share'), false)
})

test('paywall auto-excludes Magic/Lorcana/FaB/Pokemon/SWU images', () => {
  for (const cat of MONETIZATION_RULE.paywallExcludedCategories) {
    assert.equal(canDisplayImage(img('T1', 'public', cat), 'paid'), false, cat)
    assert.equal(canDisplayImage(img('T0', 'public', cat), 'paid'), false, cat)
  }
  assert.equal(canDisplayImage(img('T0', 'public', 'basketball', 'owned'), 'paid'), true)
  assert.equal(canDisplayImage(img('T3', 'beta', 'basketball', 'unknown'), 'paid'), false)
})

test('monetization rule: identification/images/prices free forever', () => {
  for (const f of ['identification', 'catalog_images', 'prices']) {
    assert.equal(isFreeForever(f), true)
    assert.equal(paywallAllowedFor(f), false)
  }
  for (const f of ['seller_tools', 'alerts', 'marketplace_services']) {
    assert.equal(paywallAllowedFor(f), true)
  }
  // Plan copy must not sell the price ladder back to users.
  const byId = Object.fromEntries(SUBSCRIPTION_PLANS.map((p) => [p.id, p]))
  assert.match(byId.free.features.join('\n'), /price ladder \(free forever\)/)
  assert.doesNotMatch(byId.pro.features.join('\n'), /price ladder/)
  const row = COMPARISON_ROWS.find(([l]) => l.startsWith('Raw → PSA 10'))
  assert.deepEqual(row.slice(1), [true, true, true])
})

test('kill-switch hides category/source/tier slices, not internal QA', () => {
  const ks = [{ scope_type: 'category', scope_value: 'magic', hidden: true }]
  assert.equal(canDisplayImage(img('T1', 'public'), 'beta', ks), false)
  assert.equal(canDisplayImage(img('T1', 'public'), 'public', ks), false)
  assert.equal(canDisplayImage(img('T1', 'public'), 'internal', ks), true)
  const ks2 = [{ scope_type: 'source_name', scope_value: 'comc', hidden: true }]
  assert.equal(canDisplayImage(img('T3', 'beta', 'hockey', 'comc'), 'beta', ks2), false)
  assert.equal(canDisplayImage(img('T3', 'beta', 'hockey', 'unknown'), 'beta', ks2), true)
})

test('exact T1 notices present', () => {
  assert.match(rightsNotice('magic'), /Unofficial Fan Content permitted under the Fan Content Policy/)
  assert.match(rightsNotice('magic'), /©Wizards of the Coast LLC/)
  assert.match(rightsNotice('lorcana'), /expressly prohibited from charging you/)
  assert.match(rightsNotice('flesh-and-blood'), /© Legend Story Studios/)
})

test('migration 0046: tiers, gating fn, kill-switch, no anon worker grants', () => {
  const sql = readFileSync(new URL('../migrations/0046_rights_tiers.sql', import.meta.url), 'utf8')
  assert.match(sql, /rights_tier in \('T0','T1','T2','T3','T4'\)/)
  assert.match(sql, /create or replace function public\.rights_display_allowed/)
  assert.match(sql, /paywall_excluded_categories/)
  assert.match(sql, /'magic','lorcana','flesh-and-blood','pokemon','star-wars'/)
  assert.match(sql, /founder_rights_set_kill_switch/)
  assert.match(sql, /free forever/i)
  assert.doesNotMatch(sql, /claim_next_scan|complete_scan|fail_scan|requeue_stale_scans/)
  const rb = readFileSync(new URL('../migrations/0046_rights_tiers_rollback.sql', import.meta.url), 'utf8')
  assert.match(rb, /drop column if exists rights_tier/)
  assert.match(rb, /drop table if exists public\.rights_kill_switches/)
})

test('client gating wired: supabase getters + share surface + Founder UI', () => {
  const sb = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  assert.match(sb, /canDisplayImage/)
  assert.match(sb, /rights_kill_switches/)
  assert.match(sb, /founder_rights_set_kill_switch/)
  const detail = readFileSync(new URL('../src/CardDetail.jsx', import.meta.url), 'utf8')
  assert.match(detail, /canDisplayImage\(\{ \.\.\.rights, category: card\.category \}, 'share'\)/)
  assert.match(detail, /IMAGE_UNAVAILABLE_LABEL/)
  const admin = readFileSync(new URL('../src/FounderAdmin.jsx', import.meta.url), 'utf8')
  assert.match(admin, /Kill-switch category/)
  assert.match(admin, /free forever/)
  const legal = readFileSync(new URL('../src/LegalPages.jsx', import.meta.url), 'utf8')
  assert.match(legal, /expressly prohibited from charging you/)
  assert.match(legal, /free forever/)
})

test('classify mirror: SAMPLE/listing T4, T1 categories, else T3', async () => {
  const { classifyImage, effectiveRights } = await import('../src/rights.js')
  assert.equal(classifyImage({ category: 'onepiece', side: 'front', source: 'optcgapi' }).rights_tier, 'T4')
  assert.equal(classifyImage({ category: 'onepiece', side: 'back', source: 'Shared One Piece card-back' }).rights_tier, 'T3')
  assert.equal(classifyImage({ category: 'basketball', side: 'front', source: 'eBay listing' }).source_name, 'ebay-listing')
  assert.equal(classifyImage({ category: 'magic', side: 'front', source: 'https://cards.scryfall.io/x.jpg' }).rights_tier, 'T1')
  assert.equal(classifyImage({ category: 'pokemon', side: 'front', source: 'tcgdex' }).display_scope, 'beta')
  assert.equal(classifyImage({ category: 'lorcana', side: 'back', source: 'https://img.ricardostatic.ch/x' }).rights_tier, 'T4')
  // reviewed rows keep stored values
  const stored = { rights_tier: 'T2', display_scope: 'beta', source_name: 'owned', rights_reviewed_at: '2026-12-29', category: 'magic', source: 'scryfall' }
  assert.equal(effectiveRights(stored).rights_tier, 'T2')
})
