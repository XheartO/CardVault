import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const app = read('../src/App.jsx')
const explore = read('../src/ExploreView.jsx')

test('Spotlight See All shows featured cards, not Explore', () => {
  assert.match(app, /aria-label="See all Spotlight featured cards"/)
  assert.match(app, /setHomeFilter\('All Items'\); setHomePane\('spotlight'\)/)
  assert.doesNotMatch(app, /<h2>Spotlight<\/h2><button[^>]*goTab\('explore'\)/)
  // Featured carousel card and grid tiles open the featured card detail.
  assert.match(app, /slide slide-featured" onClick=\{\(\) => setDetail\(\{ card: featured\[0\], featured: true \}\)\}/)
  assert.match(app, /Today's Spotlight/)
  assert.match(app, /aria-label="Show all Spotlight featured cards"/)
})

test('Spotlight pane participates in the shared back stack', () => {
  assert.match(app, /registerBackHandler\('app-home-pane', \(\) => setHomePane\('for-you'\)/)
})

test('Explore top categories are 2x8 carousel hero tiles with counts (Dec 30)', () => {
  assert.match(explore, /<CategoryChips variant="carousel" live=\{liveCatalog\.live\} cats=\{cats\} active=\{null\} onPick=\{openCategory\} \/>/)
  assert.doesNotMatch(explore, /Browse categories/)
  assert.doesNotMatch(explore, /CategoryTiles/)
})

test('non-sports rookie logic preserved in Explore', () => {
  assert.match(explore, /defaultCategoryPane\(cat\)/)
  assert.match(explore, /isSportsCategory\(view\.cat\) && catPane === 'rookies'/)
})
