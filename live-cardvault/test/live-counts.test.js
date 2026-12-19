import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mergeCategoryCounts, grownSlugs, countUpValue, formatCount, visibleCategories, LIVE_POLL_MS } from '../src/liveCounts.js'

test('merge keeps last known count on failed/null fresh count', () => {
  const prev = [{ slug: 'pokemon', count: 100 }, { slug: 'magic', count: 50 }]
  const next = mergeCategoryCounts(prev, { pokemon: 125, magic: null })
  assert.equal(next[0].slug, 'pokemon'); assert.equal(next[0].count, 125)
  assert.equal(next[1].count, 50)
})

test('grownSlugs only reports increases', () => {
  assert.deepEqual(
    grownSlugs([{ slug: 'a', count: 1 }, { slug: 'b', count: 2 }], [{ slug: 'a', count: 3 }, { slug: 'b', count: 2 }]),
    ['a'],
  )
})

test('countUp eases and clamps to target', () => {
  assert.equal(countUpValue(0, 100, 0), 0)
  assert.equal(countUpValue(0, 100, 1), 100)
  assert.equal(countUpValue(0, 100, 2), 100)
  assert.ok(countUpValue(0, 100, 0.5) > 50)
})

test('formatCount and poll interval sane', () => {
  assert.equal(formatCount(85934), '85,934')
  assert.equal(formatCount(null), '…')
  assert.ok(LIVE_POLL_MS >= 30000 && LIVE_POLL_MS <= 60000)
})

test('visibleCategories hides known zero-count categories, reappears when >0', () => {
  const cats = [
    { slug: 'pokemon', count: 19507 },
    { slug: 'dragon-ball', count: 0 },
    { slug: 'magic', count: null },
  ]
  assert.deepEqual(visibleCategories(cats).map((c) => c.slug), ['pokemon', 'magic'])
  const later = mergeCategoryCounts(cats, { 'dragon-ball': 42 })
  assert.ok(visibleCategories(later).some((c) => c.slug === 'dragon-ball' && c.count === 42))
  assert.deepEqual(visibleCategories(null), [])
})

test('zero-count categories stay in poller state and are hidden at display', () => {
  const browse = readFileSync(new URL('../src/Browse.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(browse, /mergeCategoryCounts\(liveState\.cats, fresh\)\.filter/)
  assert.match(browse, /return visibleCategories\(cats\)/)
  const browser = readFileSync(new URL('../src/CategoryBrowser.jsx', import.meta.url), 'utf8')
  assert.match(browser, /counts\[c\.slug\] > 0/)
  assert.match(browser, /shownCategories\.map/)
})

test('poller pauses when hidden and is shared', () => {
  const src = readFileSync(new URL('../src/Browse.jsx', import.meta.url), 'utf8')
  assert.match(src, /document\.hidden/)
  assert.match(src, /visibilitychange/)
  assert.match(src, /useLiveCatalog/)
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /live-catalog/)
  assert.match(app, /LiveCount/)
})
