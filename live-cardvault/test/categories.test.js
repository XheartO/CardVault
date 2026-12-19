import test from 'node:test'
import assert from 'node:assert/strict'
import {
  groupCategories, setsForCategory, manufacturersOf, seasonsOf, filterSets,
  interleaveEqual, roundRobin, categoriesForFilter, groupKeyOf,
} from '../src/categories.js'

const cats = [
  { id: 'c1', slug: 'basketball', name: 'Basketball', sport: 'basketball' },
  { id: 'c2', slug: 'pokemon', name: 'Pokémon', sport: 'tcg' },
  { id: 'c3', slug: 'hockey', name: 'Hockey', sport: 'hockey' },
  { id: 'c4', slug: 'magic', name: 'Magic: The Gathering', sport: 'tcg' },
  { id: 'c5', slug: 'yugioh', name: 'Yu-Gi-Oh!', sport: 'tcg' },
]
const sets = [
  { id: 's1', category_id: 'c1', name: 'Fleer', manufacturer: 'Fleer', season: '1986-87', season_start_year: 1986 },
  { id: 's2', category_id: 'c1', name: 'Prizm', manufacturer: 'Panini', season: '2012-13', season_start_year: 2012 },
  { id: 's3', category_id: 'c2', name: 'Base Set', manufacturer: 'Wizards of the Coast', season: '1999', season_start_year: 1999 },
  { id: 's4', category_id: 'c2', name: 'Jungle', manufacturer: 'Wizards of the Coast', season: '1999', season_start_year: 1999 },
  { id: 's5', category_id: 'c3', name: 'Topps Hockey', manufacturer: 'Topps', season: '1954-55', season_start_year: 1954 },
]

test('sets land in their own category, never another', () => {
  const all = groupCategories(cats, sets).flatMap((x) => x.categories)
  for (const c of all) for (const s of c.sets) assert.equal(s.category_id, c.id)
  assert.equal(all.reduce((n, c) => n + c.sets.length, 0), sets.length)
})

test('categories split into sports vs trading card games', () => {
  const g = groupCategories(cats, sets)
  assert.deepEqual(g.map((x) => x.key), ['sports', 'tcg'])
  assert.deepEqual(g[0].categories.map((c) => c.slug), ['basketball', 'hockey'])
  assert.deepEqual(g[1].categories.map((c) => c.slug), ['pokemon', 'magic', 'yugioh'])
})

test('empty categories are kept but sort last; empty groups are dropped', () => {
  const g = groupCategories(cats, sets)
  assert.equal(g[1].categories.at(-1).sets.length, 0)
  assert.deepEqual(groupCategories([cats[0]], sets).map((x) => x.key), ['sports'])
})

test('sets are ordered oldest first', () => {
  assert.deepEqual(setsForCategory(sets, cats[0]).map((s) => s.id), ['s1', 's2'])
})

test('manufacturer and season dropdown options', () => {
  assert.deepEqual(manufacturersOf(setsForCategory(sets, cats[1])), ['Wizards of the Coast'])
  assert.deepEqual(seasonsOf(setsForCategory(sets, cats[0])), ['2012-13', '1986-87'])
  assert.equal(filterSets(sets, { manufacturer: 'Panini' }).length, 1)
  assert.equal(filterSets(sets, { season: '1999' }).length, 2)
  assert.equal(filterSets(sets, {}).length, sets.length)
})

test('interleaveEqual gives both sides the same number, alternating', () => {
  const a = [{ id: 'a1' }, { id: 'a2' }, { id: 'a3' }]
  const b = [{ id: 'b1' }, { id: 'b2' }]
  assert.deepEqual(interleaveEqual(a, b, 6).map((x) => x.id), ['a1', 'b1', 'a2', 'b2'])
  assert.equal(interleaveEqual(a, [], 4).length, 0)
})

test('roundRobin: a huge list cannot crowd out small ones', () => {
  const big = Array.from({ length: 50 }, (_, i) => ({ id: `bk${i}` }))
  const out = roundRobin([big, [{ id: 'h1' }], [{ id: 'f1' }]], 5)
  assert.deepEqual(out.map((x) => x.id), ['bk0', 'h1', 'f1', 'bk1', 'bk2'])
  assert.equal(roundRobin([[{ id: 'x' }], [{ id: 'x' }]], 5).length, 1)
})

test('home filter selects groups or single categories', () => {
  assert.equal(categoriesForFilter(cats, 'all').length, 5)
  assert.equal(categoriesForFilter(cats, 'sports').length, 2)
  assert.equal(categoriesForFilter(cats, 'tcg').length, 3)
  assert.deepEqual(categoriesForFilter(cats, 'pokemon').map((c) => c.slug), ['pokemon'])
  assert.equal(groupKeyOf(null), 'sports')
})
