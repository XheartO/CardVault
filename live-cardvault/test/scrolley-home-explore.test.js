import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const app = read('../src/App.jsx')
const explore = read('../src/ExploreView.jsx')
const styles = read('../src/styles.css')

test('Home For You is a richer bounded scroll feed', () => {
  assert.match(app, /home home-scrolley/)
  assert.match(app, /More Spotlight/)
  assert.match(app, /featured\.slice\(4, 8\)/) // no repeat of carousel/trending cards
  assert.match(app, /<Shelf title="Newly added"[^>]*limit: 12/)
  assert.match(app, /\['pokemon', 'basketball'\]/)
  assert.match(app, /Your recent scans/)
  assert.match(app, /history\.slice\(0, 5\)/)
  assert.match(app, /Season Zero packs/)
})

test('Explore Discover has bounded browse sections below the fold', () => {
  assert.match(explore, /explore explore-scrolley/)
  assert.match(explore, /aria-label="Browse by grade"/)
  assert.match(explore, /\['pokemon', 'basketball'\]/)
  assert.match(explore, /limit: 12/)
  assert.match(explore, /explore-collectors-cta/)
  assert.doesNotMatch(explore, /infinite|Load more cards forever/i)
})

test('scrolley spacing keeps identity and bottom-nav clearance', () => {
  assert.match(styles, /\.home-scrolley \.spot-head h2/)
  assert.match(styles, /\.scroll-section\{margin:20px 0 8px\}/)
  assert.match(styles, /\.main\{padding-bottom:calc\(104px \+ env\(safe-area-inset-bottom\)\)\}/)
})
