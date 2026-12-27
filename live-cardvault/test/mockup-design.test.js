import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const scan = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')
test('mockup pass: aurora ambience + holographic frames', () => {
  assert.match(css, /Mockup-ad design pass/)
  assert.match(css, /body::before/)
  assert.match(css, /spot-carousel/)
  assert.match(css, /conic-gradient\(from 140deg/)
  assert.match(css, /scan-line/)
  assert.match(css, /guide-corner/)
})
test('mockup pass: real data, no fake mockup cards/prices', () => {
  assert.doesNotMatch(app + scan, /Aurora Wyrm|12,847|Lunar Kitsune/)
  assert.match(app, /spot-carousel/)
  assert.match(scan, /Line the card up inside the frame/)
  assert.match(scan, /Add to Collection/)
})
