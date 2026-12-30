import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const app = read('../src/App.jsx')
const css = read('../src/homeGrid.css') + read('../src/features/dec18/dec18.css')

test('home categories are a 4x4 grid of small tiles, not a carousel', () => {
  assert.match(css, /\.home \.d18-chips\{display:grid;grid-template-columns:repeat\(4,1fr\)/)
  assert.match(css, /\.home \.d18-chip\{min-width:0;width:100%/)
  // Explore (outside .home) keeps the horizontal chip row.
  assert.match(css, /\.d18-chips \{ display: flex; gap: 8px; overflow-x: auto;/)
})

test('home category tap opens Explore filtered to that category', () => {
  assert.match(app, /<CategoryChips variant=\"grid\" live=\{liveCatalog\.live\} cats=\{homeCats\}[^>]*onPick=\{\(c\) => \{ if \(c\) \{ setExploreCategory\(c\.slug\); goTab\('explore'\) \}/)
})

test('home search no longer sticks over the carousel', () => {
  assert.match(css, /\.home \.home-search-top\{position:relative;top:auto/)
})

test('explore categories use same 4x4 grid, not carousel', () => {
  const explore = read('../src/ExploreView.jsx')
  assert.match(explore, /<CategoryChips variant="grid" live=\{liveCatalog\.live\} cats=\{cats\}/)
  assert.match(css, /\.d18-chips-grid\{display:grid;grid-template-columns:repeat\(4,1fr\)/)
})

test('each of 16 category tiles has its own distinct background', () => {
  const slugs = ['basketball','football','baseball','hockey','soccer','pokemon','magic','yugioh','lorcana','onepiece','digimon','flesh-and-blood','star-wars','dragon-ball-masters','dragon-ball-fusion-world','dragon-ball-historical-ccg']
  const bgs = slugs.map((slug) => {
    const m = css.match(new RegExp(`data-cat="${slug}"[^}]*\\{background:([^}]+)\\}`))
    assert.ok(m, `missing background for ${slug}`)
    return m[1]
  })
  assert.equal(new Set(bgs).size, 16)
  // Readable text over every background.
  assert.match(css, /\.d18-chips-grid \.d18-chip\{[^}]*color:#fff;text-shadow:/)
  assert.match(css, /box-shadow:inset 0 0 0 999px rgba\(5,5,14,\.34\)/)
  const dec18 = read('../src/features/dec18/Dec18.jsx')
  assert.match(dec18, /data-cat=\{chip\.slug\}/)
})
