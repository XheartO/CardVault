import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isBadTitle, looksParallel, isValidUuid, baseRawPool, toObservations,
} from '../supabase/functions/cardsight-price-lookup/classify.js'

test('graded slabs are rejected with or without a space before the grade', () => {
  for (const t of ['2018 Prizm Luka PSA 10', 'Luka Doncic PSA10 Silver', 'BGS9.5 rookie', 'SGC-98 card', 'CGC 10 gem', 'graded lot of 5', 'Reprint card', 'custom proxy']) {
    assert.ok(isBadTitle(t), t)
  }
  for (const t of ['Luka Doncic 2018 Prizm Base RC #280', 'Topps Chrome Rookie', 'Psalms Hall of Fame']) {
    assert.ok(!isBadTitle(t), t)
  }
})

test('parallel words match whole words only and ignore team/award names', () => {
  assert.ok(looksParallel('Mookie Betts Gold Refractor /50'))
  assert.ok(looksParallel('Luka Silver Prizm'))
  for (const t of ['Boston Red Sox Ted Williams base', 'Toronto Blue Jays Vladimir Guerrero Jr', 'Green Bay Packers Brett Favre', 'Golden State Warriors Stephen Curry', 'Gold Glove winner Ozzie Smith', 'Fred Jared scored']) {
    assert.ok(!looksParallel(t), t)
  }
})

test('base raw pool keeps team-name base cards, drops parallels, slabs and tagged parallels', () => {
  const pool = baseRawPool([
    { title: 'Ted Williams Boston Red Sox 1954 Topps', price: 10 },
    { title: 'Stephen Curry PSA10', price: 900 },
    { title: 'Curry Blue Refractor', price: 80 },
    { title: 'Curry base', price: 5, parallel_id: 'p1' },
  ])
  assert.deepEqual(pool.map((r) => r.price), [10])
})

test('observations skip undated/unpriced records instead of stamping now', () => {
  const rows = toObservations([
    { listing_type: 'auction', price: '12.50', date: '2026-12-10', url: 'u1' },
    { listing_type: 'auction', price: '9', url: 'u2' }, // no date
    { listing_type: 'auction', price: '0', date: '2026-12-11', url: 'u3' },
    { listing_type: 'auction', price: '99999999', date: '2026-12-11', url: 'u4' },
    { listing_type: 'fixed', price: '7', date: '2026-12-11', url: 'u5' },
  ], { listingType: 'auction', saleType: 'auction', cardId: 'c', variantId: null, matchId: 'm' })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].sale_price, 12.5)
  assert.equal(rows[0].observed_at, '2026-12-10T00:00:00.000Z')
  assert.equal(rows[0].source_record_id, 'cardsight:m:auction:u1')
})

test('job id must be a UUID before it reaches a PostgREST filter', () => {
  assert.ok(isValidUuid('3f2b8c1e-9a4d-4c7e-8b1a-0d5e6f7a8b9c'))
  for (const v of ['x&id=neq.0', '', null, undefined, 123, '3f2b8c1e-9a4d-4c7e-8b1a-0d5e6f7a8b9c&select=*']) assert.ok(!isValidUuid(v))
})
