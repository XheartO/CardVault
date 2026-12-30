import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { missionProgress, missionTimeLeft, BETA_EXPLORER } from '../src/betaExplorer.js'

const mig = readFileSync(new URL('../migrations/0049_beta_explorer_mission.sql', import.meta.url), 'utf8')
const progress = readFileSync(new URL('../src/Progress.jsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')

test('mission constants: 20 distinct, 5 hard, 7 days, 250 XP', () => {
  assert.deepEqual(BETA_EXPLORER, { distinct: 20, hard: 5, days: 7, xp: 250 })
})
test('progress math caps and remainders', () => {
  const p = missionProgress({ distinct_count: 13, hard_count: 5, target_distinct: 20, target_hard: 5 })
  assert.equal(p.distinctPct, 65); assert.equal(p.hardPct, 100)
  assert.equal(p.remaining, 7); assert.equal(p.hardRemaining, 0)
  assert.equal(missionProgress(null).remaining, 20)
})
test('time left only while active', () => {
  const m = { status: 'active', ends_at: new Date(Date.now() + 2.5 * 86400000).toISOString() }
  assert.match(missionTimeLeft(m), /^2d /)
  assert.equal(missionTimeLeft({ status: 'completed', ends_at: m.ends_at }), null)
})
test('migration: distinct PK anti-farm, verified-only, window, badge+XP idempotent', () => {
  assert.match(mig, /primary key \(user_id, card_id\)/)
  assert.match(mig, /ocr_verified/)
  assert.match(mig, /auto_accept/)
  assert.match(mig, /saved_to_collection/)
  assert.match(mig, /started_at/)
  assert.match(mig, /interval '7 days'/)
  assert.match(mig, /beta_explorer/)
  assert.match(mig, /250/)
  assert.match(mig, /on conflict \(user_id, event_key\) do nothing/)
  assert.doesNotMatch(mig, /grant execute[^;]*to anon/)
})
test('UI mounted on profile with explicit start', () => {
  assert.match(progress, /BetaExplorerCard/)
  assert.match(progress, /Start the 7-day challenge/)
  assert.match(app, /<BetaExplorerCard uid=\{uid\} \/>/)
})
