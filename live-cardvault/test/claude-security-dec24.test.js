import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const mig = readFileSync(new URL('../migrations/0037_claude_security_fixes.sql', import.meta.url), 'utf8')
const edge = readFileSync(new URL('../supabase/functions/cardsight-price-lookup/index.ts', import.meta.url), 'utf8')

test('0037 reconciles stale Claude numbering (0033 waitlist already exists)', () => {
  assert.match(mig, /0033.*waitlist|waitlist.*0033/i)
  assert.match(mig, /0035 founder/)
  assert.match(mig, /0036 scanner/)
})

test('B1 client price submit inserts nothing', () => {
  const submit = mig.split('create or replace function public.submit_price_lookup')[1]
    .split('create or replace function public.request_price_lookup')[0]
  assert.doesNotMatch(submit, /insert into public\.price_observations/)
  assert.match(submit, /observations_inserted', 0/)
  assert.match(submit, /client price submissions are disabled/)
})

test('M7/M8 invite-only price jobs and stale reaping', () => {
  assert.match(mig, /require_price_lookup_member/)
  assert.match(mig, /v_admitted is null/)
  assert.match(mig, /is_anonymous/)
  assert.match(mig, /stale job reaped/)
  assert.match(mig, /interval '10 minutes'/)
})

test('M2/M3 variant immutable, graded needs cert, scan delete allowed', () => {
  assert.match(mig, /new\.variant_id is distinct from old\.variant_id/)
  assert.match(mig, /graded cards need a grade company, grade, and certification number/)
  assert.match(mig, /not exists \(select 1 from public\.scan_sessions/)
})

test('M5 listing photo must exist in storage; manual listings kept', () => {
  assert.match(mig, /storage\.objects/)
  assert.match(mig, /bucket_id = 'listing-photos'/)
  assert.match(mig, /Manual listings KEPT/)
})

test('worker completion drops future-dated and id-less rows', () => {
  assert.match(mig, /v_observed > now\(\) \+ interval '1 day'/)
  assert.match(mig, /source_record_id/)
})

test('CardSight edge fails closed and gates non-invited before quota', () => {
  assert.doesNotMatch(edge, /allowed: true/)
  assert.match(edge, /invite_required/)
  assert.ok(edge.indexOf('invite_required') < edge.indexOf('const q1 = await reserveCall()'))
})
