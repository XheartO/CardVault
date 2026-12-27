// 0041 scanner learning layer 2: negative learning + confidence
// calibration. DB behavior verified live Dec 27 in dry-run transaction:
// Piplup exemplar top-1 sim 1.0000 unchanged; synthetic negative for
// top-2 Froakie (0.7065) dropped it from top-3 (bounded 0.08 penalty);
// calibration global 4 labeled/1 correct, basketball 3/0, pokemon 1/1,
// thresholds null under 30 samples; anon execute=false on worker RPCs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  clampThreshold, effectiveThreshold, calibrationLabel, bucketLabel,
  CALIBRATION_DEFAULT, CALIBRATION_FLOOR, CALIBRATION_CEILING,
} from '../src/scanCalibration.js'

const mig = readFileSync(new URL('../migrations/0041_scanner_learning_layer2.sql', import.meta.url), 'utf8')
const founder = readFileSync(new URL('../src/FounderAdmin.jsx', import.meta.url), 'utf8')
const supa = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')

test('negative exemplars: captured on correction/rejection only', () => {
  assert.match(mig, /add column if not exists polarity/)
  assert.match(mig, /chosen_card_id uuid references public\.cards/)
  assert.match(mig, /p_chosen_card_id <> v_predicted/)
  assert.match(mig, /or p_action = 'rejected_none'/)
  assert.match(mig, /'negative'\)\s*\n?\s*on conflict \(scan_session_id, card_id, polarity\)/)
})

test('negative activation: same anti-poisoning rules, cap per polarity', () => {
  assert.match(mig, /'ocr_disagree'/)
  assert.match(mig, /e\.polarity = v_ex\.polarity/)
  assert.match(mig, /polarity=v_ex\.polarity\s*\n?\s*and status='active'/)
  assert.match(mig, /v_active >= 20/)
  assert.match(mig, /scan_learning_member/)
})

test('match_cards: positive-only union, bounded penalty, never deletes', () => {
  const unions = mig.match(/e\.polarity='positive' and e\.embedding is not null/g) || []
  assert.equal(unions.length, 3)
  const penalties = mig.match(/0\.08 \* least\(1\.0, \(n\.maxcos - 0\.90\) \/ 0\.10\)/g) || []
  assert.equal(penalties.length, 3)
  assert.match(mig, /e\.polarity='negative'/)
  assert.match(mig, /match_cards_scoped/) // scoped path no longer bypasses
  assert.doesNotMatch(mig, /grant execute on function public\.(claim_next_scan|complete_scan|fail_scan|requeue_stale_scans)/)
})

test('calibration: min samples, precision target, floor/ceiling in SQL', () => {
  assert.match(mig, /create table if not exists public\.scan_calibration/)
  assert.match(mig, /v_samples >= 30/)
  assert.match(mig, /v_prec >= 0\.98/)
  assert.match(mig, /v_t := 0\.82/) // floor: never loosen below
  assert.match(mig, /v_best_t := 0\.95/) // ceiling when target unreachable
  assert.match(mig, /distinct on \(f\.scan_session_id\)/) // one label per session
  assert.match(mig, /revoke all on public\.scan_calibration from public, anon, authenticated/)
  assert.match(mig, /revoke all on function public\.get_scan_calibration\(\) from public, anon/)
  assert.match(mig, /founder_admin_actor\(\)/) // founder refresh gated
})

test('calibration math helpers: clamp, category > global > default', () => {
  assert.equal(clampThreshold(0.70), CALIBRATION_FLOOR)
  assert.equal(clampThreshold(0.99), CALIBRATION_CEILING)
  assert.equal(clampThreshold(null), CALIBRATION_DEFAULT)
  const rows = [
    { category: '__global__', samples: 100, correct: 90, threshold: 0.90 },
    { category: 'pokemon', samples: 40, correct: 39, threshold: 0.83 },
    { category: 'basketball', samples: 3, correct: 0, threshold: null },
  ]
  assert.equal(effectiveThreshold(rows, 'pokemon'), 0.83)
  assert.equal(effectiveThreshold(rows, 'basketball'), 0.90) // global fallback
  assert.equal(effectiveThreshold([], 'pokemon'), 0.85) // default unchanged
  assert.match(calibrationLabel(rows[2]), /needs 30 labels/)
  assert.equal(bucketLabel({ lo: 0.85, hi: 0.90, n: 10, correct: 9, accuracy: 0.9 }),
    '0.85–0.90: 9/10 (90%)')
  assert.equal(bucketLabel({ lo: 0.9, hi: 0.95, n: 0, correct: 0 }), null)
})

test('founder UI: negatives, calibration rows, refresh', () => {
  assert.match(founder, /Negatives active/)
  assert.match(founder, /Pending negative: NOT/)
  assert.match(founder, /calibrationLabel/)
  assert.match(founder, /Refresh calibration/)
  assert.match(supa, /founder_scan_calibration_refresh/)
})
