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
