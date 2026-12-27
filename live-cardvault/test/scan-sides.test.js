import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { combineSideResults, SIDE_MODES } from '../src/scanSides.js'

const side = (sid, cards, ocrCard = null) => ({
  session: { id: sid },
  topCards: cards.map(([id, similarity]) => ({ id, similarity, name: id })),
  ocrCard,
})

test('toggle offers Front only and Front + Back', () => {
  assert.deepEqual(SIDE_MODES, [['front', 'Front only'], ['front-back', 'Front + Back']])
})

test('agreeing sides rank the shared card first with combined confidence', () => {
  const out = combineSideResults(
    side('f1', [['a', 0.9], ['b', 0.7]]),
    side('b1', [['a', 0.8], ['c', 0.6]]),
  )
  assert.equal(out.agree, true)
  assert.equal(out.cards[0].id, 'a')
  assert.ok(Math.abs(out.confidence - 0.85) < 1e-9)
  assert.equal(out.bothSeenCount, 1)
})

test('disagreeing sides do not agree; stronger combined score wins the list', () => {
  const out = combineSideResults(
    side('f1', [['a', 0.9], ['b', 0.85]]),
    side('b1', [['b', 0.88], ['a', 0.6]]),
  )
  assert.equal(out.agree, false)
  assert.equal(out.frontTop.id, 'a')
  assert.equal(out.backTop.id, 'b')
  assert.equal(out.cards[0].id, 'b') // seen strongly by both
})

test('save session is the side whose evidence named the card (scan-only rule)', () => {
  const out = combineSideResults(
    side('front-session', [['a', 0.9]]),
    side('back-session', [['b', 0.9]]),
  )
  assert.equal(out.sessionFor('a'), 'front-session')
  assert.equal(out.sessionFor('b'), 'back-session')
})

test('OCR-only card still appears as a candidate', () => {
  const out = combineSideResults(
    side('f1', [['a', 0.9]], { id: 'ocr-card', name: 'OCR' }),
    side('b1', [['a', 0.8]]),
  )
  assert.ok(out.cards.some((c) => c.id === 'ocr-card'))
  assert.equal(out.sessionFor('ocr-card'), 'f1')
})

test('ScanView wires toggle, two-step capture, combined result, session save', () => {
  const src = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')
  assert.match(src, /aria-label="Card sides to scan"/)
  assert.match(src, /Step 1 of 2 — capture the FRONT/)
  assert.match(src, /Step 2 of 2 — flip it, capture the BACK/)
  assert.match(src, /combineSideResults\(frontResult, back\)/)
  assert.match(src, /Front and back agree/)
  assert.match(src, /scanSessionId=\{pickedSessionId \|\| session\.id\}/)
  assert.match(src, /sideMode === 'front-back'.*needs a connection/s)
})

test('scanner first: viewfinder renders before mode/side toggles', () => {
  const src = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')
  const cam = src.slice(src.indexOf(') : (<>', src.indexOf('scanner-first')))
  assert.ok(cam.indexOf('className="viewfinder"') < cam.indexOf('scan-toggles-below', cam.indexOf('className="viewfinder"')))
  assert.doesNotMatch(cam.slice(0, cam.indexOf('className="viewfinder"')), /scan-mode-tabs|scan-side-tabs|scan-head/)
  assert.match(src, /scan-flash-overlay/)
})
