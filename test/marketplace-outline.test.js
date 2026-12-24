const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'App.jsx'), 'utf8')
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8')

test('Home has honest Marketplace invite-beta entry', () => {
  assert.match(app, /MarketplaceEntry/)
  assert.match(app, /Invite beta/)
  assert.match(app, /Browse listings/)
  assert.match(app, /Sell a card/)
  assert.match(app, /No IridesMint payment or fees yet/)
  assert.doesNotMatch(app, /Marketplace coming soon/)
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
  const setup = app.indexOf('id="profile-setup"')
  const stats = app.indexOf('<FbHeader', setup)
  const hub = app.indexOf('<ProfileHub', setup)
  assert.ok(setup > 0 && setup < stats && setup < hub)
  assert.match(app, /1\. Claim your username/)
  assert.match(app, /2\. Secure your account/)
  assert.match(app, /profile-setup-done/)
  assert.strictEqual((app.match(/Claim username</g) || []).length, 1)
  assert.strictEqual((app.match(/Send secure link to my email</g) || []).length, 1)
})

test('Founding OG + Beta insignia are distinct permanent accolades', async () => {
  const { deriveBadgeStats, evaluateBadges } = await import('../src/features/profile/badges.js')
  const stats = deriveBadgeStats({ profile: { is_og: true, is_beta_tester: true } })
  const badges = evaluateBadges(stats, [])
  assert.ok(badges.find((b) => b.id === 'founding-og')?.unlocked)
  assert.ok(badges.find((b) => b.id === 'beta-tester')?.unlocked)
  const none = evaluateBadges(deriveBadgeStats({ profile: {} }), [])
  assert.ok(!none.find((b) => b.id === 'founding-og')?.unlocked)
  assert.ok(!none.find((b) => b.id === 'beta-tester')?.unlocked)
  const fb = fs.readFileSync(path.join(__dirname, '..', 'src/features/profile/FbProfile.jsx'), 'utf8')
  assert.match(fb, /og-badge/)
  assert.match(fb, /beta-badge/)
})
