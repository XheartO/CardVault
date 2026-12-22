import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  compactPriceEstimate, formatMoney, freshnessLabel, summarizePriceEstimate,
} from '../src/priceEstimate.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const NOW = Date.parse('2026-12-21T12:00:00Z')
const obs = (sale_price, extra = {}) => ({
  sale_price, currency: 'USD', source: 'tcgdex:tcgplayer',
  observed_at: '2026-12-17T00:00:00Z', is_verified: false, ...extra,
})

test('headline is a median with range, confidence, source, freshness, unverified label', () => {
  const s = summarizePriceEstimate({
    observations: [obs(10), obs(12), obs(14), obs(100)],
    variants: [{ id: 'v1', variant_name: 'Holo', is_default: true }],
    now: NOW,
  })
  assert.equal(s.headline.kind, 'raw')
  assert.equal(s.headline.estimate, 13)
  assert.equal(s.headline.rangeKind, 'middle range')
  assert.ok(s.headline.low < 13 && s.headline.high > 13)
  assert.equal(s.headline.unverified, true)
  assert.notEqual(s.headline.confidence, 'High')
  assert.deepEqual(s.headline.sources, ['TCGplayer via TCGdex'])
  assert.match(freshnessLabel(s.headline, NOW), /4 days ago/)
  assert.match(compactPriceEstimate(s).detail, /unverified/)
})

test('no observations means Price pending, never an invented value', () => {
  const s = summarizePriceEstimate({
    observations: [],
    variants: [
      { id: 'base', variant_name: 'Base', is_default: true },
      { id: 'frozen', variant_name: 'Frozenfractor', is_default: false },
    ],
    now: NOW,
  })
  assert.equal(s.headline, null)
  assert.equal(s.hasPrice, false)
  assert.deepEqual(compactPriceEstimate(s), {
    priced: false, label: 'Price pending', detail: 'No recent sales yet',
  })
  assert.match(s.pendingReason, /no market-price observations/)
})

test('graded-only data is a graded reference, never raw value', () => {
  const s = summarizePriceEstimate({
    observations: [
      obs(7222, { grade_company: 'PSA', grade: '6', source: 'courtyard.io:eBay', observed_at: '2026-11-25T00:00:00Z' }),
      obs(13500, { grade_company: 'PSA', grade: '8', source: 'courtyard.io:eBay', observed_at: '2026-11-25T00:00:00Z' }),
    ],
    variants: [],
    now: NOW,
  })
  assert.equal(s.raw, null)
  assert.equal(s.headline.kind, 'graded')
  assert.equal(s.graded.length, 2)
  assert.equal(compactPriceEstimate(s).label, 'Graded reference')
})

test('currencies are never mixed; USD wins when present', () => {
  const s = summarizePriceEstimate({
    observations: [obs(20), obs(22), obs(5, { currency: 'EUR', source: 'tcgdex:cardmarket' })],
    variants: [],
    now: NOW,
  })
  assert.equal(s.headline.currency, 'USD')
  assert.equal(s.headline.estimate, 21)
  assert.equal(s.headline.sampleSize, 2)
  const eurOnly = summarizePriceEstimate({ observations: [obs(5, { currency: 'EUR' })], now: NOW })
  assert.equal(eurOnly.headline.currency, 'EUR')
  assert.match(formatMoney(5, 'EUR'), /€/)
})

test('a parallel never borrows the default or legacy null-variant price', () => {
  const variants = [
    { id: 'base', variant_name: 'Base', is_default: true },
    { id: 'parallel', variant_name: 'Frozenfractor', is_default: false },
  ]
  const observations = [obs(50), obs(55)] // legacy rows: variant_id null
  const base = summarizePriceEstimate({ observations, variants, now: NOW })
  assert.equal(base.headline.estimate, 52.5)
  const parallel = summarizePriceEstimate({
    observations, variants, selectedVariantId: 'parallel', now: NOW,
  })
  assert.equal(parallel.headline, null)
  assert.match(parallel.pendingReason, /Frozenfractor/)
  assert.equal(parallel.variantOptions.find((v) => v.id === 'parallel').priced, false)
  assert.equal(parallel.variantOptions.find((v) => v.id === 'base').priced, true)
})

test('stale samples are labelled stale; history is daily raw points', () => {
  const s = summarizePriceEstimate({
    observations: [obs(30, { observed_at: '2026-01-01T00:00:00Z' })],
    variants: [{ id: 'v1', variant_name: 'Base', is_default: true }],
    history: [
      { price: 28, currency: 'USD', captured_on: '2026-12-19', variant_id: 'v1', condition_kind: 'raw' },
      { price: 29, currency: 'USD', captured_on: '2026-12-19', variant_id: 'v1', condition_kind: 'raw' },
      { price: 31, currency: 'USD', captured_on: '2026-12-20', variant_id: 'v1', condition_kind: 'raw' },
      { price: 999, currency: 'USD', captured_on: '2026-12-20', variant_id: 'v1', condition_kind: 'graded' },
    ],
    now: NOW,
  })
  assert.equal(s.headline.stale, true)
  assert.equal(s.history.length, 2)
  assert.equal(s.history[0].price, 29)
  assert.equal(s.historyLatest.price, 31)
})

test('scan, manual, bulk, and detail surfaces render estimates or Price pending', () => {
  const scan = read('../src/ScanView.jsx')
  const app = read('../src/App.jsx')
  const bulk = read('../src/features/dec18/BulkScan.jsx')
  const detail = read('../src/CardDetail.jsx')
  const setSearch = read('../src/SetSearch.jsx')
  const panel = read('../src/PriceEstimate.jsx')
  assert.match(scan, /<PriceEstimate card=\{answer\}/)
  assert.ok((scan.match(/PriceEstimate card=\{c\}/g) || []).length >= 3)
  assert.match(app, /lookupPriceData/)
  assert.match(setSearch, /PriceEstimate card=\{c\}/)
  assert.match(bulk, /PriceEstimate card=\{r\.card\}/)
  assert.match(bulk, /estimated value/)
  assert.match(detail, /<PriceEstimate card=\{card\} triggerLookup/)
  for (const text of ['Price pending', 'No recent sales yet', 'CardSight', 'Variant / finish', 'price-sparkline']) {
    assert.match(panel, new RegExp(text.replace('/', '\\/')))
  }
})
