import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeRatings, starFills, ratingLabel } from '../src/ratings.js'

test('no ratings is honest, never zero stars', () => {
  const r = normalizeRatings(null)
  assert.equal(r.buyer.hasRatings, false)
  assert.equal(r.seller.hasRatings, false)
  assert.match(ratingLabel('buyer', r.buyer), /No ratings yet/)
  assert.deepEqual(starFills(null), [0, 0, 0, 0, 0])
})

test('buyer and seller averages stay separate', () => {
  const r = normalizeRatings({
    buyer: { average: 4.5, count: 12 },
    seller: { average: 5, count: 3 },
  })
  assert.equal(r.buyer.average, 4.5)
  assert.equal(r.seller.average, 5)
  assert.deepEqual(starFills(4.5), [1, 1, 1, 1, 0.5])
  assert.match(ratingLabel('seller', r.seller), /5\.0 of 5 stars from 3 reviews/)
})

test('migration blocks self-rating and duplicate reviews', () => {
  const sql = readFileSync(new URL(
    '../migrations/0024_user_ratings.sql', import.meta.url), 'utf8')
  assert.match(sql, /check \(reviewer_id <> reviewee_id\)/)
  assert.match(sql, /unique \(transaction_id, reviewer_id\)/)
  assert.match(sql, /rating between 1 and 5/)
  assert.match(sql, /status <> 'completed'/)
  assert.match(sql, /enable row level security/)
})

test('ratings are visible on main own profile and public profile', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  assert.match(app, /<UserRatings userId=\{profile\.id\} \/>/)
  assert.match(app, /<UserRatings userId=\{myProfile\.id\} \/>/)
  const ratings = readFileSync(new URL('../src/UserRatings.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(ratings, /if \(!ratings\) return null/)
  assert.match(ratings, /Ratings/)
})
