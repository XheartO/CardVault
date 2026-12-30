import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const app = read('../src/App.jsx')
const css = read('../src/homeGrid.css') + read('../src/features/dec18/dec18.css')

test('home categories are a 2x8 horizontal carousel of hero tiles', () => {
  assert.match(css, /\.d18-chips-carousel\{display:grid;grid-template-rows:repeat\(2,auto\);grid-auto-flow:column;grid-auto-columns:112px;[^}]*overflow-x:auto/)
  assert.match(css, /\.d18-chips-carousel \.d18-chip\{min-width:0;width:100%;min-height:88px/)
  // No stale 4x4 home grid rules left to override the carousel.
  assert.doesNotMatch(css, /\.home \.d18-chips\{/)
  assert.doesNotMatch(css, /d18-chips-grid/)
})

test('home category tap opens Explore filtered to that category', () => {
  assert.match(app, /<CategoryChips variant="carousel" live=\{liveCatalog\.live\} cats=\{homeCats\}[^>]*onPick=\{\(c\) => \{ if \(c\) \{ setExploreCategory\(c\.slug\); goTab\('explore'\) \}/)
})

test('home search no longer sticks over the carousel', () => {
  assert.match(css, /\.home \.home-search-top\{position:relative;top:auto/)
})

test('explore categories use same 2x8 carousel', () => {
  const explore = read('../src/ExploreView.jsx')
  assert.match(explore, /<CategoryChips variant="carousel" live=\{liveCatalog\.live\} cats=\{cats\}/)
})

test('rotating heroes retained on carousel tiles', () => {
  const dec18 = read('../src/features/dec18/Dec18.jsx')
  assert.match(dec18, /variant !== 'carousel'/)
  assert.match(dec18, /getCategoryHeroImages/)
  assert.match(dec18, /data-hero=\{hero\?\.name/)
  assert.match(dec18, /gridTemplateRows: 'repeat\(2, auto\)', gridAutoFlow: 'column', gridAutoColumns: '112px'/)
  assert.match(dec18, /overflowX: 'auto'/)
})

test('each of 16 category tiles has its own distinct background fallback', () => {
  const slugs = ['basketball','football','baseball','hockey','soccer','pokemon','magic','yugioh','lorcana','onepiece','digimon','flesh-and-blood','star-wars','dragon-ball-masters','dragon-ball-fusion-world','dragon-ball-historical-ccg']
  const bgs = slugs.map((slug) => {
    const m = css.match(new RegExp(`data-cat="${slug}"[^}]*\\{background:([^}]+)\\}`))
    assert.ok(m, `missing background for ${slug}`)
    return m[1]
  })
  assert.equal(new Set(bgs).size, 16)
  // Readable text over every background.
  assert.match(css, /\.d18-chips-carousel \.d18-chip\{[^}]*color:#fff;text-shadow:/)
  assert.match(css, /box-shadow:inset 0 0 0 999px rgba\(5,5,14,\.08\)/)
  const dec18 = read('../src/features/dec18/Dec18.jsx')
  assert.match(dec18, /data-cat=\{chip\.slug\}/)
})

test('tile hero backgrounds are visible: light overlay, bottom gradient only', () => {
  const dec18 = read('../src/features/dec18/Dec18.jsx')
  assert.match(dec18, /linear-gradient\(180deg,rgba\(5,5,16,\.04\) 0%,rgba\(5,5,16,\.14\) 42%,rgba\(5,5,16,\.66\) 100%\)/)
  assert.doesNotMatch(dec18, /rgba\(5,5,16,\.62\)/)
  assert.match(dec18, /justifyContent: 'flex-end'/)
  assert.match(css, /justify-content:flex-end/)
})
