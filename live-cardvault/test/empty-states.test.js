import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EMPTY_STATES } from '../src/emptyStates.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const app = read('src/App.jsx')
const hub = read('src/features/collection/CollectionHub.jsx')
const price = read('src/PriceEstimate.jsx')
const starter = read('src/features/starter/HomeStarter.jsx')

test('ChatGPT onboarding copy is exact and frozen', () => {
  assert.deepEqual({ ...EMPTY_STATES }, {
    noScans: 'Your collection starts with one scan.',
    emptyCollection: 'Every great collection starts somewhere.',
    noWatchlist: 'Keep an eye on cards you love.',
    noPriceHistory: 'Market history will appear as data becomes available.',
    noCompletedSets: 'Your next collection milestone awaits.',
  })
  assert.equal(Object.isFrozen(EMPTY_STATES), true)
})

test('no scans + empty collection surfaces use the copy, keeping scan-only guidance', () => {
  assert.match(app, /history\?\.length === 0 && <p className="muted"><b>\{EMPTY_STATES\.noScans\}<\/b><\/p>/)
  // Main collection tab and profile collection pane.
  assert.equal((app.match(/EMPTY_STATES\.emptyCollection/g) || []).length, 2)
  assert.match(app, /Only scanned cards can join your collection/)
  // Home onboarding for a member with no cards.
  assert.match(starter, /EMPTY_STATES\.emptyCollection/)
  assert.match(app, /collection && collection\.length === 0 && <HomeStarter/)
})

test('no watchlist: profile wishlist pane and empty CollectionHub wishlist', () => {
  assert.match(app, /title="Wishlist" rows=\{\[\['🎯', EMPTY_STATES\.noWatchlist\]/)
  assert.doesNotMatch(app, /Cards you are hunting live here when wishlist launches/)
  assert.match(hub, /wishlist\.length === 0/)
  assert.match(hub, /EMPTY_STATES\.noWatchlist/)
  assert.match(hub, /tap a missing card to wishlist it\. Saved on this device only/)
})

test('no price history shows even without a headline price', () => {
  assert.match(price, /summary\.history\.length === 0 && \(\s*<p className="price-estimate-note">\{EMPTY_STATES\.noPriceHistory\}<\/p>/)
  assert.doesNotMatch(price, /No daily price-history points/)
  // Honest pending copy is not replaced by the onboarding line.
  assert.match(price, /No recent sales yet/)
})

test('no completed sets: empty and in-progress set completion, guarded on known totals', () => {
  assert.match(hub, /groups\.length === 0 && <p className="muted small"><b>\{EMPTY_STATES\.noCompletedSets\}<\/b>/)
  assert.match(hub, /groups\.some\(\(g\) => g\.total != null\) && !groups\.some\(\(g\) => g\.complete\)/)
  assert.match(hub, /No completed sets yet/)
})
