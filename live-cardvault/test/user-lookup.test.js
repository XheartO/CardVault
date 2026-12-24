import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeUserQuery, profileBadges, rankProfiles, followerLabel } from '../src/userLookup.js'

test('query normalization strips @ and wildcards', () => {
  assert.equal(normalizeUserQuery(' @star%boy_ '), 'starboy')
  assert.equal(normalizeUserQuery('a,b(c)'), 'abc')
})
test('badges only from server flags', () => {
  assert.deepEqual(profileBadges({ is_founder: true, is_og: true, is_beta_tester: true }), ['Founder', 'OG', 'Beta'])
  assert.deepEqual(profileBadges({}), [])
})
test('ranking exact/prefix first, unclaimed excluded', () => {
  const rows = rankProfiles([
    { username: 'xstarboy' }, { username: null }, { username: 'starboy2' }, { username: 'starboy' },
  ], 'starboy')
  assert.deepEqual(rows.map((r) => r.username), ['starboy', 'starboy2', 'xstarboy'])
})
test('follower label honest', () => {
  assert.equal(followerLabel(1), '1 follower')
  assert.equal(followerLabel(undefined), '0 followers')
})
test('lookup UI + privacy wiring', () => {
  const ui = readFileSync(new URL('../src/UserLookup.jsx', import.meta.url), 'utf8')
  const data = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  const explore = readFileSync(new URL('../src/ExploreView.jsx', import.meta.url), 'utf8')
  assert.match(ui, /Search people by username or name/)
  assert.match(ui, /Searching people/)
  assert.match(ui, /No collectors match/)
  assert.match(ui, /Only claimed profiles are listed/)
  assert.doesNotMatch(ui, /\.email|email:/)
  assert.match(data, /username=not\.is\.null&or=\(username\.ilike/)
  assert.match(explore, /<UserLookup onOpenProfile=\{onOpenProfile\} \/>/)
})
