import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  SEASON_ZERO_SET, RARITY_ODDS, FIRST_PACK_GUARANTEE_ODDS,
  DUPLICATE_SHARDS, setCompletion, variantLabel,
} from '../src/features/engage/seasonZero.js'

test('Season Zero set: 32 original creatures with rarity distribution', () => {
  assert.equal(SEASON_ZERO_SET.length, 32)
  assert.equal(new Set(SEASON_ZERO_SET.map((c) => c.code)).size, 32)
  const counts = {}
  for (const c of SEASON_ZERO_SET) counts[c.rarity] = (counts[c.rarity] || 0) + 1
  assert.deepEqual(counts, { Common: 12, Rare: 9, Holo: 6, Ultra: 3, Mythic: 2 })
  for (const name of ['Aurora Wyrm', 'Lunar Kitsune', 'Prism Shard', 'Ember Phoenix', 'Verdant Sprite', 'Starforge Gem']) {
    assert.ok(SEASON_ZERO_SET.some((c) => c.name === name), name)
  }
})

test('odds disclosed sum to 100 and first pack guarantees Holo+', () => {
  assert.equal(Object.values(RARITY_ODDS).reduce((a, b) => a + b, 0), 100)
  assert.equal(Object.values(FIRST_PACK_GUARANTEE_ODDS).reduce((a, b) => a + b, 0), 100)
  assert.ok(!('Common' in FIRST_PACK_GUARANTEE_ODDS) && !('Rare' in FIRST_PACK_GUARANTEE_ODDS))
  assert.equal(DUPLICATE_SHARDS.Mythic, 75)
})

test('completion counts distinct base cards across variants', () => {
  assert.deepEqual(setCompletion([
    { card_code: 'aurora-wyrm', variant: 'og' },
    { card_code: 'aurora-wyrm', variant: 'beta' },
    { card_code: 'prism-shard', variant: 'standard' },
  ]), { owned: 2, total: 32, pct: 6 })
  assert.match(variantLabel('og'), /OG/)
  assert.match(variantLabel('beta'), /Beta/)
})

test('migration seed mirrors client set and server owns rolls', async () => {
  const sql = await readFile(new URL('../migrations/0019_season_zero_packs.sql', import.meta.url), 'utf8')
  for (const c of SEASON_ZERO_SET) assert.ok(sql.includes(`('${c.code}','${c.name}','${c.rarity}'`), c.code)
  assert.match(sql, /enable row level security/)
  assert.match(sql, /revoke all on public\.season_zero_cards/)
  assert.match(sql, /grant execute on function public\.open_season_zero_pack\(text\) to authenticated/)
  assert.match(sql, /pack not earned or already opened/)
  assert.doesNotMatch(sql, /grant execute[^;]*to anon/)
})

test('UI labels no purchase / no real-world value and odds', async () => {
  const jsx = await readFile(new URL('../src/features/engage/SeasonZeroPacks.jsx', import.meta.url), 'utf8')
  assert.match(jsx, /No purchase\. No cash-out\. No real-world value/)
  assert.match(jsx, /Show pull odds/)
  assert.match(jsx, /guaranteed Holo or better/)
})

test('detailed art URL for every creature and pack rip UI present', async () => {
  const jsx = await readFile(new URL('../src/features/engage/SeasonZeroPacks.jsx', import.meta.url), 'utf8')
  assert.match(jsx, /season-zero\/\$\{code\}\.jpg/)
  for (const c of SEASON_ZERO_SET) assert.ok(c.code && c.name, c.code)
  assert.match(jsx, /Drag to tear/)
  assert.match(jsx, /press & hold/)
  assert.match(jsx, /Something is glowing/)
  assert.match(jsx, /Pack summary — added to your binder/)
  assert.match(jsx, /loading="lazy"/)
})

test('daily pack + scan streak tied into Season Zero, binder dropdown, packs top of Collection', async () => {
  const jsx = await readFile(new URL('../src/features/engage/SeasonZeroPacks.jsx', import.meta.url), 'utf8')
  assert.match(jsx, /daily pack pulls from this Season Zero creature pool/)
  assert.match(jsx, /day scan streak/)
  assert.match(jsx, /7-day scan streak earns a bonus pack/)
  assert.match(jsx, /sz-binder-toggle/)
  assert.match(jsx, /aria-expanded=\{binderOpen\}/)
  assert.match(jsx, /rarityCounts/)
  const engage = await readFile(new URL('../src/features/engage/EngageHub.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(engage, /<DailyPack/)
  assert.doesNotMatch(engage, /<SeasonZeroPacks/)
  const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8')
  const coll = app.indexOf("tab === 'collection' && collFolder !== 'sets'")
  const packs = app.indexOf('<SeasonZeroPacks />', coll)
  const grid = app.indexOf('coll-grid', coll)
  assert.ok(coll > -1 && packs > coll && packs < grid, 'pack pulling above collection grid')
})

test('binder compact tiles rows of 5, tap to enlarge overlay', async () => {
  const jsx = await readFile(new URL('../src/features/engage/SeasonZeroPacks.jsx', import.meta.url), 'utf8')
  const css = await readFile(new URL('../src/features/engage/season-zero.css', import.meta.url), 'utf8')
  assert.match(jsx, /SeasonZeroBinderTile/)
  assert.match(jsx, /onSelect=\{setSelected\}/)
  assert.match(jsx, /Tap a card to enlarge it/)
  assert.match(jsx, /SeasonZeroCardDetail/)
  assert.match(jsx, /sz-detail-backdrop/)
  assert.match(jsx, /Back to binder/)
  assert.match(jsx, /Not pulled yet/)
  assert.match(jsx, /Escape/)
  // binder grid no longer renders full-size cards
  const binder = jsx.slice(jsx.indexOf('className="sz-binder"'))
  assert.doesNotMatch(binder, /<SeasonZeroCard /)
  assert.match(css, /\.sz-binder\{display:grid;grid-template-columns:repeat\(5,1fr\)/)
  assert.match(css, /@media\(max-width:359px\)\{\.sz-binder\{grid-template-columns:repeat\(4,1fr\)\}\}/)
  assert.match(css, /\.sz-tile-name/)
  assert.match(css, /\.sz-detail-backdrop\{position:fixed/)
})
