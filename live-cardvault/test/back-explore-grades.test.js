import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  registerBackHandler, goBack, backState, resetBackHandlers, subscribeBack,
} from '../src/navigation.js'
import {
  isSportsCategory, categoryPanes, defaultCategoryPane,
  SPORT_CATEGORY_SLUGS, NON_SPORT_CATEGORY_SLUGS,
} from '../src/categories.js'
import {
  summarizePriceEstimate, normalizeGrade, normalizeGradeCompany, freshnessLabel,
} from '../src/priceEstimate.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const NOW = Date.parse('2026-12-22T12:00:00Z')
const obs = (sale_price, extra = {}) => ({
  sale_price, currency: 'USD', source: 'cardsight', sale_type: 'auction',
  observed_at: '2026-12-20T00:00:00Z', is_verified: false, ...extra,
})

test('back stack: highest priority wins, then next level', () => {
  resetBackHandlers()
  const calls = []
  registerBackHandler('tab', () => calls.push('tab'), { priority: 10, label: 'Back' })
  const offExplore = registerBackHandler('explore', () => { calls.push('explore'); offExplore() }, { priority: 40, label: 'Back to Explore' })
  const offDetail = registerBackHandler('detail', () => { calls.push('detail'); offDetail() }, { priority: 100, visible: false })
  assert.equal(backState().visible, false) // detail has its own button
  assert.equal(goBack(), true)
  assert.equal(backState().label, 'Back to Explore')
  assert.equal(goBack(), true)
  assert.equal(goBack(), true)
  assert.deepEqual(calls, ['detail', 'explore', 'tab'])
  resetBackHandlers()
  assert.equal(goBack(), false)
})

test('back stack: subscribers see visibility changes', () => {
  resetBackHandlers()
  const seen = []
  const off = subscribeBack((s) => seen.push(s.canGoBack))
  const offHandler = registerBackHandler('x', () => {}, { priority: 1 })
  offHandler()
  off()
  assert.deepEqual(seen, [false, true, false])
})

test('all 14 categories: rookie panes only for the five sports', () => {
  const sports = ['basketball', 'football', 'baseball', 'hockey', 'soccer']
  const nonSports = ['pokemon', 'magic', 'yugioh', 'lorcana', 'onepiece', 'digimon', 'flesh-and-blood', 'star-wars', 'dragon-ball']
  assert.equal(sports.length + nonSports.length, 14)
  for (const slug of sports) {
    assert.equal(isSportsCategory({ slug, sport: slug }), true, slug)
    assert.deepEqual(categoryPanes({ slug }).map(([id]) => id), ['new', 'sets', 'rookies'], slug)
    assert.equal(defaultCategoryPane({ slug }), 'new', slug)
  }
  for (const slug of nonSports) {
    assert.equal(isSportsCategory({ slug, sport: 'tcg' }), false, slug)
    assert.equal(isSportsCategory({ slug }), false, `${slug} without sport field`)
    assert.deepEqual(categoryPanes({ slug }).map(([id]) => id), ['new', 'sets'], slug)
    assert.equal(defaultCategoryPane({ slug }), 'new', slug)
  }
  assert.deepEqual([...SPORT_CATEGORY_SLUGS].sort(), [...sports].sort())
  assert.ok(NON_SPORT_CATEGORY_SLUGS.includes('pokemon'))
})

test('explore + app + scan wire the shared back button', () => {
  const app = read('src/App.jsx')
  const explore = read('src/ExploreView.jsx')
  const scan = read('src/ScanView.jsx')
  assert.match(app, /app-back-btn/)
  assert.match(app, /addEventListener\('popstate'/)
  assert.match(app, /backButton/)
  assert.match(explore, /registerBackHandler\('explore-view'/)
  assert.match(explore, /defaultCategoryPane\(cat\)/)
  assert.doesNotMatch(explore, /setCatPane\('rookies'\)/)
  // Category click lands on Newest cards; Sets is a top subcategory tab.
  assert.match(explore, /Newest \{view\.cat\.name\} cards/)
  assert.match(explore, /catPane === 'sets' && <BrandResults/)
  assert.match(explore, /onOpenCategory=\{openCategory\}/)
  assert.match(scan, /registerBackHandler\('scan-result'/)
  assert.match(read('src/styles.css'), /\.app-back-bar/)
})

test('grade normalization: exact company + grade identity', () => {
  assert.equal(normalizeGradeCompany('p.s.a.'), 'PSA')
  assert.equal(normalizeGradeCompany(''), null)
  assert.equal(normalizeGrade('10.0'), '10')
  assert.equal(normalizeGrade('10 GEM MT'), '10')
  assert.equal(normalizeGrade('9.5'), '9.5')
  assert.equal(normalizeGrade('Authentic Altered'), 'Authentic Altered')
})

test('Raw + PSA 1..10 ladder: exact grades, missing pending, no borrowing', () => {
  const s = summarizePriceEstimate({
    observations: [
      obs(6200), // raw Jordan-style
      obs(7500, { grade_company: 'psa', grade: '5.0' }),
      obs(449000, { grade_company: 'PSA', grade: '10 GEM MT' }),
      obs(13500, { grade_company: 'PSA', grade: '8' }),
      obs(99999, { grade_company: 'BGS', grade: '10' }),
    ],
    variants: [{ id: 'base', variant_name: 'Base', is_default: true }],
    now: NOW,
  })
  assert.equal(s.raw.estimate, 6200)
  assert.equal(s.psaLadder.length, 10)
  assert.deepEqual(s.psaLadder.map((r) => r.label),
    ['PSA 1', 'PSA 2', 'PSA 3', 'PSA 4', 'PSA 5', 'PSA 6', 'PSA 7', 'PSA 8', 'PSA 9', 'PSA 10'])
  const byLabel = Object.fromEntries(s.psaLadder.map((r) => [r.label, r.summary?.estimate ?? null]))
  assert.equal(byLabel['PSA 5'], 7500)
  assert.equal(byLabel['PSA 8'], 13500)
  assert.equal(byLabel['PSA 10'], 449000)
  for (const missing of ['PSA 1', 'PSA 2', 'PSA 3', 'PSA 4', 'PSA 6', 'PSA 7', 'PSA 9']) {
    assert.equal(byLabel[missing], null, `${missing} must stay pending, not borrow`)
  }
  // BGS 10 is its own reference, never PSA 10.
  assert.ok(s.graded.some((r) => r.label === 'BGS 10' && r.estimate === 99999))
})

test('graded copy headlines exact grade or pending, never raw/adjacent', () => {
  const observations = [obs(6200), obs(7500, { grade_company: 'PSA', grade: '5' })]
  const psa5 = summarizePriceEstimate({ observations, selectedGradeCompany: 'PSA', selectedGrade: '5', now: NOW })
  assert.equal(psa5.headline.estimate, 7500)
  assert.equal(psa5.headline.label, 'PSA 5')
  const psa10 = summarizePriceEstimate({ observations, selectedGradeCompany: 'PSA', selectedGrade: '10', now: NOW })
  assert.equal(psa10.headline, null)
  assert.match(psa10.pendingReason, /No exact PSA 10/)
  assert.match(psa10.pendingReason, /not substituted/)
})

test('auction sales never mix with fixed asks; freshness bands', () => {
  const s = summarizePriceEstimate({
    observations: [
      obs(100, { sale_type: 'auction' }),
      obs(110, { sale_type: 'auction' }),
      obs(10000, { sale_type: 'fixed_price' }),
    ],
    now: NOW,
  })
  assert.equal(s.raw.estimate, 105)
  assert.equal(s.raw.basis, 'auction')
  assert.equal(s.raw.freshness, 'fresh')
  assert.match(freshnessLabel(s.raw, NOW), /^Fresh/)
  const asksOnly = summarizePriceEstimate({
    observations: [obs(500, { sale_type: 'fixed_price', observed_at: '2026-11-01T00:00:00Z' })],
    now: NOW,
  })
  assert.equal(asksOnly.raw.basis, 'market')
  assert.match(asksOnly.raw.basisLabel, /not completed sales/)
  assert.equal(asksOnly.raw.freshness, 'stale')
})

test('price panel renders ladder; collection valuation is item-specific', () => {
  const panel = read('src/PriceEstimate.jsx')
  assert.match(panel, /Raw to PSA 10/)
  assert.match(panel, /psaLadder\.map/)
  assert.match(panel, /Price pending/)
  const app = read('src/App.jsx')
  assert.match(app, /selectedGradeCompany: item\.grade_company/)
  assert.match(app, /itemPrices\[item\.id\]/)
  assert.match(read('src/CardDetail.jsx'), /gradeCompany=\{collectionItem/)
  assert.match(read('src/supabase.js'), /raw-only/)
  const edge = read('supabase/functions/cardsight-price-lookup/index.ts')
  assert.match(edge, /pricing\?\.graded/)
  assert.match(edge, /grade_company: companyName/)
})
