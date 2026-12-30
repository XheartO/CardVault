import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { heroHash, heroOffset, clearedHeroes, pickHero, rotatedPatterns, iconicPatterns } from '../src/categoryHeroes.js'

const row = (tier, path = 'x.jpg', cat = 'yugioh') => ({
  storage_path: path, rights_tier: tier,
  display_scope: tier === 'T1' ? 'public' : tier === 'T4' ? 'hidden' : 'beta',
  rights_reviewed_at: '2026-12-29', category: cat, side: 'front', source: 'ygoprodeck',
})

test('hero pick rotates with the load seed', () => {
  const pool = [row('T3', 'a.jpg'), row('T3', 'b.jpg'), row('T3', 'c.jpg'), row('T3', 'd.jpg')]
  const picks = new Set(Array.from({ length: 40 }, (_, s) => pickHero(pool, s * 7919, 'yugioh').storage_path))
  assert.ok(picks.size > 1, 'different loads pick different heroes')
  assert.equal(pickHero(pool, 42, 'yugioh'), pickHero(pool, 42, 'yugioh'), 'same load is stable')
})

test('T4 and kill-switched heroes never show; T1/T3 beta heroes do', () => {
  assert.equal(clearedHeroes([row('T4')]).length, 0)
  assert.equal(clearedHeroes([row('T1'), row('T3')]).length, 2)
  assert.equal(clearedHeroes([row('T3')], [{ scope_type: 'category', scope_value: 'yugioh', hidden: true }]).length, 0)
  // One Piece SAMPLE fronts classify T4 even unreviewed
  assert.equal(clearedHeroes([{ storage_path: 's.jpg', category: 'onepiece', side: 'front', source: 'optcgapi' }]).length, 0)
  assert.equal(pickHero([row('T4')], 1, 'yugioh'), null, 'no cleared hero -> CSS fallback')
})

test('iconic heroes: basketball rookies and Yu-Gi-Oh! icons rotate', () => {
  assert.deepEqual(iconicPatterns('basketball'),
    ['Michael Jordan', 'LeBron James', 'Stephen Curry', 'Kobe Bryant'])
  assert.ok(iconicPatterns('yugioh').includes('Blue-Eyes White Dragon'))
  assert.ok(iconicPatterns('yugioh').includes('Dark Magician'))
  const leads = new Set(Array.from({ length: 40 }, (_, s) => rotatedPatterns(s * 104729, 'basketball')[0]))
  assert.ok(leads.size > 1, 'lead icon changes across loads')
  assert.equal(rotatedPatterns(7, 'basketball').length, 4)
})

test('offset sampling varies per load and category', () => {
  assert.notEqual(heroOffset(1, 'yugioh'), heroOffset(2, 'yugioh') + 9999)
  assert.ok(heroHash(1, 'magic') !== heroHash(1, 'pokemon'))
})

test('tiles wire rotating heroes with readable overlay and CSS fallback', () => {
  const dec18 = readFileSync(new URL('../src/features/dec18/Dec18.jsx', import.meta.url), 'utf8')
  const supa = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  assert.match(dec18, /getCategoryHeroImages/)
  assert.match(dec18, /linear-gradient\(180deg,rgba\(5,5,16,\.04\)/)
  assert.match(dec18, /data-hero/)
  assert.match(supa, /rotatedPatterns/)
  assert.match(supa, /is_rookie=eq\.true/)
  assert.match(supa, /pickHero\(own/)
})
