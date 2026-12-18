import test from 'node:test'
import assert from 'node:assert/strict'
import {
  didYouMeanCandidates, ocrReadHint, showDidYouMean, similarityPct,
} from '../src/scanCandidates.js'

const sets = [
  { id: 's1', season: '2024-25', manufacturer: 'Panini', name: 'Prizm Basketball' },
  { id: 's2', season: null, manufacturer: 'Pokémon', name: 'Pokémon Mega Evolution' },
]
const topCards = [
  { id: 1, subject_name: 'LeBron James', card_number: '23', set_id: 's1', similarity: 0.873 },
  { id: 2, subject_name: 'Piplup', card_number: '42', set_id: 's2', similarity: 0.71 },
  { id: 3, name: 'Third Card', card_number: null, set_name: 'Named Set', similarity: null },
  { id: 4, subject_name: 'Fourth', card_number: '9', set_id: 's1', similarity: 0.5 },
]

test('did-you-mean: top 3 only, rank/name/number/set/similarity resolved', () => {
  const rows = didYouMeanCandidates(topCards, sets)
  assert.equal(rows.length, 3)
  assert.deepEqual(
    rows.map((r) => [r.rank, r.name, r.number, r.setName, r.similarityPct]),
    [
      [1, 'LeBron James', '23', '2024-25 Panini Prizm Basketball', 87],
      // manufacturer contained in the set name is not repeated
      [2, 'Piplup', '42', 'Pokémon Mega Evolution', 71],
      [3, 'Third Card', '', 'Named Set', null],
    ],
  )
  assert.equal(rows[0].card, topCards[0]) // picking opens this card row
  assert.deepEqual(didYouMeanCandidates([], sets), [])
  assert.deepEqual(didYouMeanCandidates(null), [])
})

test('similarityPct clamps and rejects unknown values', () => {
  assert.equal(similarityPct(0.5), 50)
  assert.equal(similarityPct(1.4), 100)
  assert.equal(similarityPct(-0.2), 0)
  assert.equal(similarityPct(null), null)
  assert.equal(similarityPct(undefined), null)
  assert.equal(similarityPct('nope'), null)
})

test('showDidYouMean only when not identified, no pick-two, candidates exist', () => {
  assert.equal(showDidYouMean({ topCards }), true)
  assert.equal(showDidYouMean({ identified: true, topCards }), false)
  assert.equal(showDidYouMean({ showPickTwo: true, topCards }), false)
  assert.equal(showDidYouMean({ topCards: [] }), false)
  assert.equal(showDidYouMean(), false)
})

test('ocr hint: worker number + candidate name found in raw text', () => {
  assert.deepEqual(
    ocrReadHint({ number: '42', raw_text: 'PIPLUP HP 70 MEP EN 042' }, topCards),
    { name: 'Piplup', number: '42' },
  )
  // Number parsed from raw text when the worker sent none (promo stamp).
  assert.deepEqual(
    ocrReadHint({ raw_text: 'Piplup MEP EN 042' }, topCards),
    { name: 'Piplup', number: '42' },
  )
  assert.deepEqual(
    ocrReadHint({ raw_text: 'LEBRON JAMES #23' }, topCards),
    { name: 'LeBron James', number: '23' },
  )
})

test('ocr hint: explicit worker name wins; gibberish yields no hint', () => {
  assert.deepEqual(ocrReadHint({ name: 'Piplup', number: 42 }, []), { name: 'Piplup', number: '42' })
  assert.deepEqual(ocrReadHint({ number: '7', raw_text: 'xyzzy glare' }, topCards), { name: '', number: '7' })
  assert.equal(ocrReadHint({ raw_text: 'xyzzy glare' }, topCards), null)
  assert.equal(ocrReadHint({}, topCards), null)
  assert.equal(ocrReadHint(), null)
})
