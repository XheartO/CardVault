import { test } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { SEASONS, currentSeason, nextSeason, seasonBadgesFor } from '../src/seasons.js'

test('Season Zero remains current, Pharaoh locked with no date', () => {
  assert.equal(currentSeason().id, 'season-zero')
  const p = nextSeason()
  assert.equal(p.name, 'Season of the Pharaoh')
  assert.equal(p.status, 'locked')
  assert.equal(p.startsAt, undefined)
  assert.equal(SEASONS.length, 2)
})
test('badges: Zero earned, Pharaoh locked', () => {
  const b = seasonBadgesFor()
  assert.equal(b[0].earned, true)
  assert.equal(b[1].locked, true)
})
test('tease surfaces have no purchasable pack or countdown', () => {
  const src = readFileSync(new URL('../src/SeasonPharaoh.jsx', import.meta.url), 'utf8')
  assert.match(src, /Treasures of the Tomb|spotlightTitle/)
  assert.doesNotMatch(src, /buy|purchase|countdown|\$\d/i)
})
