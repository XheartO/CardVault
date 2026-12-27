import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { analyzeFrameQuality, catalogCategoryLabel } from '../src/scanQuality.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const frame = (fn, w = 20, h = 20) => {
  const d = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, v = fn(x, y)
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255
  }
  return analyzeFrameQuality(d, w, h)
}

test('camera guidance: dark, glare, blur, good', () => {
  assert.equal(frame(() => 10).code, 'dark')
  assert.equal(frame((x) => (x < 8 ? 255 : 120)).code, 'glare')
  assert.equal(frame(() => 120).code, 'blur')
  assert.equal(frame((x, y) => ((x + y) % 2 ? 60 : 190)).code, 'good')
})

test('category label explains zero-card category', () => {
  assert.match(catalogCategoryLabel(13, 14), /13 categories with cards \(14 total\)/)
  assert.match(catalogCategoryLabel(14, 14), /^14 categories/)
})

test('manual lookup is fail-only fallback, not primary scan flow', () => {
  const scan = read('src/ScanView.jsx')
  assert.doesNotMatch(scan, /scan-advanced/)
  assert.match(scan, /manual-lookup-fallback/)
  assert.match(scan, /Only shown because this scan couldn't be confirmed/)
  assert.doesNotMatch(scan, /scan-set-row/)
  assert.match(scan, /busyRef\.current/) // duplicate-submit guard
  assert.match(scan, /Retry same photo/)
  assert.match(scan, /analyzeFrameQuality/)
})

test('home search error, value breakdown, bulk retry', () => {
  const app = read('src/App.jsx')
  assert.match(app, /searchError/)
  assert.match(app, /setCollectionPane\('insights'\)/)
  assert.match(read('src/features/dec18/Dec18.jsx'), /Estimated collection value/)
  assert.match(read('src/features/dec18/BulkScan.jsx'), /retryFailed/)
  assert.match(read('src/styles.css'), /\.guide-corner\.tl/)
  assert.match(read('src/styles.css'), /min-height:52px/)
})
