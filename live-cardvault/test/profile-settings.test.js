import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const hub = readFileSync(new URL('../src/features/profile/ProfileHub.jsx', import.meta.url), 'utf8')
const icons = readFileSync(new URL('../src/Icon.jsx', import.meta.url), 'utf8')

test('profile: CollX-style top actions, identity, real 4-stat strip, collecting, CTA, menu', () => {
  for (const marker of ['profile-top-actions', 'aria-label="Settings"', 'profile-collx-hero', 'profile-stat-strip', 'What I’m Collecting', 'profile-main-cta', 'My Money', 'My Listings', 'My Purchases', 'My Sales', 'My Deals', 'My Buyers', 'Messages']) {
    assert.ok(app.includes(marker), marker)
  }
  assert.match(app, /profileItemCount/)
  assert.match(app, /profileCollectionValue/)
  assert.match(app, /profileUnpricedCount/)
  assert.match(app, /collectingChips/)
  assert.match(app, /profileCustom\.favorite/)
  assert.match(app, /profileCustom\.goat/)
  assert.doesNotMatch(app, /Followers|Following/)
  assert.doesNotMatch(app, /Get CollX Pro|CollX Pro/)
  assert.match(app, /profileIncomplete \? 'Finish setting up your account' : 'Scan a card'/)
  assert.match(css, /\.profile-stat-strip\{display:grid;grid-template-columns:repeat\(4/)
  assert.match(css, /@media \(max-width:380px\)/)
})

test('settings: dedicated view, back, exact rows in order, honest panels', () => {
  assert.match(app, /profileSettingsOpen \?/)
  assert.match(app, /aria-label="Back to profile"/)
  assert.match(app, /<h1>Settings<\/h1>/)
  const labels = ['Appearance & Display', 'Account', 'Notification', 'My Shipping', 'My Payment', 'Seller', 'About', "What's New", 'Chat', 'Priority Chat', 'Pro', 'Export', 'IridesMint Pro']
  let at = app.indexOf("['appearance'")
  for (const label of labels) {
    const next = app.indexOf(label, at)
    assert.ok(next > at, label)
    at = next
  }
  for (const marker of ['Push notifications are not wired yet', 'saved on this device only', 'No shipping address is collected yet', 'No payment method is saved here yet', '0 sales · 0 listings', 'purged after 90 days', 'Priority Chat', 'Collection export is not available yet', 'IridesMint Pro is coming soon', 'no payment will be taken here']) {
    assert.ok(app.includes(marker), marker)
  }
  assert.match(app, /key === 'chat' \? goTab\('messages'\)/)
  assert.match(app, /openProfileCustomize/)
  assert.match(hub, /id="profile-customize"/)
  assert.match(icons, /gear:/)
})

test('profile preserves setup-first, OG/Beta, XP dropdown, showcase/customize', () => {
  assert.ok(app.indexOf('id="profile-setup"') < app.indexOf('profile-stat-strip'))
  assert.match(app, /og-badge/)
  assert.match(app, /beta-badge/)
  assert.match(hub, /ph-xp-dropdown/)
  assert.match(hub, /Showcase shelf/)
  assert.match(hub, /Customize your profile/)
  assert.match(hub, /onCustomizationChange/)
})
