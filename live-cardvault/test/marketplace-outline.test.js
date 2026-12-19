const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf8')
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8')

test('Home has honest Marketplace coming soon teaser', () => {
  assert.match(app, /MarketplaceComingSoon/)
  assert.match(app, /Coming soon/)
  assert.match(app, /Not live yet/)
  assert.match(app, /seller XP and trust/)
  assert.match(app, /Saved on this device only/)
  assert.doesNotMatch(app, /marketplace-soon[\s\S]{0,400}Latest sale/)
})

test('radiating iridescent outlines cover categories and surfaces', () => {
  assert.match(css, /--iridescent-line/)
  for (const sel of ['.cat-tile', '.cat-chip', '.spot-tile', '.panel', '.chip', '.trend-row', '.bottom-nav', 'input,select,textarea']) {
    assert.ok(css.includes(sel), sel)
  }
  assert.match(css, /background-clip:padding-box,padding-box,border-box/)
  assert.match(css, /prefers-reduced-motion:reduce/)
})

test('Profile setup (claim + secure) comes before stats/XP, no duplicates', () => {
  const setup = app.indexOf('Finish setting up')
  const stats = app.indexOf('className="stats"', setup)
  const hub = app.indexOf('<ProfileHub', setup)
  assert.ok(setup > 0 && setup < stats && setup < hub)
  assert.match(app, /1\. Claim your username/)
  assert.match(app, /2\. Secure your account/)
  assert.match(app, /profile-setup-done/)
  assert.strictEqual((app.match(/Claim username</g) || []).length, 1)
  assert.strictEqual((app.match(/Send secure link to my email</g) || []).length, 1)
})
