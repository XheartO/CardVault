import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { latestPriceLabel, priceBadgeKind } from '../src/priceBadge.js'

test('only completed sales may say Latest sale (Gemini audit Dec 23)', () => {
  assert.equal(latestPriceLabel('auction'), 'Latest sale')
  assert.equal(latestPriceLabel('sold'), 'Latest sale')
  assert.equal(latestPriceLabel('fixed_price'), 'Latest asking')
  assert.equal(latestPriceLabel('fixed'), 'Latest asking')
  assert.equal(latestPriceLabel('market'), 'Market price')
  assert.equal(latestPriceLabel('estimate'), 'Latest price')
  assert.equal(latestPriceLabel(null), 'Latest price')
  assert.equal(priceBadgeKind({ fixed_price: 3 }), 'asking')
})
test('card tiles label price by sale_type and name the front image', () => {
  for (const f of ['App.jsx', 'Browse.jsx', 'ExploreView.jsx']) {
    const s = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
    assert.doesNotMatch(s, />Latest sale \{/, f)
    assert.match(s, /latestPriceLabel\(/, f)
  }
  const browse = readFileSync(new URL('../src/Browse.jsx', import.meta.url), 'utf8')
  assert.match(browse, /alt=\{`Front of /)
})
