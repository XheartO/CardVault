import test from 'node:test'
import assert from 'node:assert/strict'
import { pickOcrCard, decideAnswer, setHintScore } from '../src/ocrTieBreak.js'

const FLEER = { id: 'set-fleer86', manufacturer: 'Fleer', season_start_year: 1986, name: 'Basketball' }
const HOOPS = { id: 'set-hoops', manufacturer: 'Hoops', season_start_year: 1990, name: 'Basketball' }
const UD = { id: 'set-ud', manufacturer: 'Upper Deck', season_start_year: 1991, name: 'Basketball' }
const sets = [FLEER, HOOPS, UD]

const fleer57 = { id: 'c-fleer57', set_id: FLEER.id, card_number: '57', subject_name: 'Michael Jordan' }
const hoops57 = { id: 'c-hoops57', set_id: HOOPS.id, card_number: '57', subject_name: 'Michael Jordan' }
const ud57 = { id: 'c-ud57', set_id: UD.id, card_number: '57', subject_name: 'Michael Jordan' }
const fleer57vj = { id: 'c-fleer56', set_id: FLEER.id, card_number: '57', subject_name: 'Vinnie Johnson' }

const slab = '1986 FLEER\n#57 MICHAEL JORDAN\nPSA 10 GEM MINT 61122891'

test('check 4: number + name resolve to one card', () => {
  const r = pickOcrCard({ rawText: '#57 MICHAEL JORDAN', cardsWithNumber: [fleer57, fleer57vj] })
  assert.equal(r.card.id, 'c-fleer57')
})

test('same number + player in several sets: photo top 3 settles it', () => {
  const r = pickOcrCard({ rawText: '#57 MICHAEL JORDAN', cardsWithNumber: [fleer57, hoops57], visionIds: ['c-hoops57'] })
  assert.equal(r.card.id, 'c-hoops57')
})

test('several sets, none in the photo top 3: printed brand and year settle it', () => {
  const r = pickOcrCard({ rawText: slab, cardsWithNumber: [fleer57, hoops57, ud57], sets })
  assert.equal(r.card.id, 'c-fleer57')
  assert.equal(r.via, 'ocr-set-hint')
})

test('several sets and no hint: undecided, never a guess', () => {
  const r = pickOcrCard({ rawText: '#57 MICHAEL JORDAN', cardsWithNumber: [fleer57, hoops57, ud57], sets })
  assert.equal(r, null)
})

test('two sets tie on the hint: undecided', () => {
  const text = '1986 1990 FLEER HOOPS #57 MICHAEL JORDAN'
  assert.equal(pickOcrCard({ rawText: text, cardsWithNumber: [fleer57, hoops57], sets }), null)
})

test('a picked set narrows the pool', () => {
  const r = pickOcrCard({ rawText: '#57 MICHAEL JORDAN', cardsWithNumber: [fleer57, hoops57, ud57], setId: HOOPS.id, sets })
  assert.equal(r.card.id, 'c-hoops57')
})

test('a picked set with no matching card gives no OCR answer', () => {
  const r = pickOcrCard({ rawText: '#57 MICHAEL JORDAN', cardsWithNumber: [fleer57], setId: HOOPS.id, sets })
  assert.equal(r, null)
})

test('short names are not matched (3-letter names are too easy to hit)', () => {
  const lee = { id: 'c-lee', set_id: FLEER.id, card_number: '9', subject_name: 'Lee' }
  assert.equal(pickOcrCard({ rawText: '#9 BRUCE LEE', cardsWithNumber: [lee] }), null)
})

test('setHintScore counts brand and year', () => {
  assert.equal(setHintScore(FLEER, slab), 2)
  assert.equal(setHintScore(FLEER, 'FLEER only'), 1)
  assert.equal(setHintScore(FLEER, 'nothing'), 0)
  assert.equal(setHintScore(null, slab), 0)
})

test('tie-break: OCR card beats a razor-thin photo match (margin 0.0003)', () => {
  const top1 = { id: 'c-fleer56' }
  const d = decideAnswer({ ocrCard: fleer57, top1, autoAccept: false, margin: 0.0003, visionOk: false })
  assert.equal(d.answer.id, 'c-fleer57')
  assert.equal(d.source, 'ocr')
  assert.equal(d.conflict, false)
})

test('tie-break: OCR card beats a wrong photo match even when the photo match looks identified', () => {
  const top1 = { id: 'c-hoops30' }
  const d = decideAnswer({ ocrCard: fleer57, top1, autoAccept: false, margin: 0.01, visionOk: true })
  assert.equal(d.answer.id, 'c-fleer57')
})

test('a confident photo match naming another card is a conflict, shown as two cards', () => {
  const d = decideAnswer({ ocrCard: fleer57, top1: { id: 'c-hoops30' }, autoAccept: true, margin: 0.08, visionOk: true })
  assert.equal(d.answer, null)
  assert.equal(d.conflict, true)
})

test('OCR and photo agree: answer is that card', () => {
  const d = decideAnswer({ ocrCard: fleer57, top1: fleer57, autoAccept: true, margin: 0.08, visionOk: true })
  assert.equal(d.answer.id, 'c-fleer57')
  assert.equal(d.conflict, false)
})

test('no OCR card: photo match answers only when identified', () => {
  assert.equal(decideAnswer({ top1: fleer57, visionOk: true }).source, 'vision')
  assert.equal(decideAnswer({ top1: fleer57, visionOk: false }).answer, null)
  assert.equal(decideAnswer({}).answer, null)
})
