import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const hub = readFileSync(new URL('../src/features/profile/ProfileHub.jsx', import.meta.url), 'utf8')
const profile = app.slice(app.lastIndexOf("tab === 'profile' && ("))

test('profile tab: one header, no duplicate ProgressPanel', () => {
  assert.doesNotMatch(app, /<ProgressPanel/)
  assert.equal((profile.match(/profile-collx-hero/g) || []).length, 1)
  assert.doesNotMatch(hub, /ph-banner"|Profile header/)
})

test('profile tab: XP and badges in collapsed dropdown with summary', () => {
  assert.match(hub, /const \[xpOpen, setXpOpen\] = useState\(false\)/)
  assert.match(hub, /aria-expanded=\{xpOpen\}/)
  assert.match(hub, /badges`\}/)
  assert.match(hub, /ph-bar-mini/)
  // tracks + badge wall render only when expanded
  const expanded = hub.slice(hub.indexOf('ph-xp-expanded'))
  assert.match(expanded, /Dual leveling/)
  assert.match(expanded, /Badge wall/)
})

test('profile tab: stats near top, editing grouped, recent scans capped', () => {
  assert.ok(profile.indexOf('profile-stat-strip') < profile.indexOf('<ProfileHub'))
  assert.match(profile, />Items<\/span>/)
  assert.match(profile, />Value<\/span>/)
  assert.match(profile, />Sets<\/span>/)
  assert.match(profile, />Scans<\/span>/)
  assert.match(profile, /Edit profile \/ Settings/)
  assert.match(profile, /history\?\.slice\(0, 5\)/)
  assert.match(profile, /Show all \$\{history\.length\} scans/)
})

test('profile: no seller demo buttons, seller track is honest zero state', () => {
  assert.doesNotMatch(hub, /ph-demo-row|demoAward|Demo: list|Demo: complete|Reset preview/)
  assert.match(hub, /sellerSummary\(\)/)
  assert.match(hub, /no demo sales, no preview numbers/)
})

test('profile copy says IridesMint, not CardVault', () => {
  assert.doesNotMatch(profile, /CardVault/)
})
