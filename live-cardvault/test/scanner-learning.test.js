// 0040 scanner learning: capture hooks, anti-poisoning rules, exemplar
// matching, RLS/grants — asserted against migration + client sources
// (DB behavior verified live Dec 27: dry-run rollback, 3 backfilled
// founder exemplars embedded by worker and active, match sim 1.0000).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const mig = readFileSync(new URL('../migrations/0040_scanner_learning.sql', import.meta.url), 'utf8')
const scan = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')
const bulk = readFileSync(new URL('../src/features/dec18/BulkScan.jsx', import.meta.url), 'utf8')
const feedback = readFileSync(new URL('../src/features/scanfeedback/feedback.js', import.meta.url), 'utf8')
const founder = readFileSync(new URL('../src/FounderAdmin.jsx', import.meta.url), 'utf8')
const legal = readFileSync(new URL('../src/LegalPages.jsx', import.meta.url), 'utf8')

test('feedback capture is idempotent and enriched', () => {
  assert.match(mig, /scan_feedback_idempotent_idx/)
  assert.match(mig, /on conflict \(scan_session_id, action/)
  for (const col of ['predicted_card_id', 'predicted_confidence', 'top3', 'category', 'ocr_text', 'photo_url']) {
    assert.match(mig, new RegExp(`add column if not exists ${col}`))
  }
  assert.match(mig, /abandoned_result/)
})

test('exemplars: anti-poisoning activation rules', () => {
  assert.match(mig, /create table if not exists public\.scan_exemplars/)
  assert.match(mig, /scan_learning_member/) // admitted non-anonymous only
  assert.match(mig, /beta_admitted_at is not null/)
  assert.match(mig, /'founder'/)
  assert.match(mig, /'ocr_agree'/)
  assert.match(mig, /'corroborated'/)
  assert.match(mig, /pending_review/) // single uncorroborated stays pending
  assert.match(mig, /v_active >= 20/) // cap 20 active per card
  assert.match(mig, /duplicate_photo/) // exact-hash dedupe
  assert.match(mig, /unique \(scan_session_id, card_id\)/)
})

test('match_cards includes active exemplars only, all scope branches', () => {
  const unions = mig.match(/e\.status='active' and e\.embedding is not null/g) || []
  assert.equal(unions.length, 3)
  assert.match(mig, /exemplar_candidates/)
})

test('RLS and grants: no anon exemplar/feedback writes, worker gated', () => {
  assert.match(mig, /alter table public\.scan_exemplars enable row level security/)
  assert.match(mig, /revoke all on public\.scan_exemplars from public, anon, authenticated/)
  assert.match(mig, /assert_scan_worker\(\)/)
  assert.doesNotMatch(mig, /grant execute on function public\.(claim_next_scan|complete_scan|fail_scan|requeue_stale_scans)/)
  assert.match(mig, /revoke all on function public\.claim_next_exemplar\(\) from public, anon/)
  assert.match(mig, /founder_admin_actor\(\)/) // stats founder-only
})

test('client hooks: confirm/pick/manual/reject/abandon/bulk, fire-and-forget', () => {
  for (const action of ['confirmed_top1', 'picked_candidate', 'corrected_search', 'rejected_none', 'abandoned_result']) {
    assert.match(scan, new RegExp(`logFeedback\\('${action}'`))
  }
  assert.match(bulk, /recordScanFeedback\(\{ sessionId: r\.sessionId, action: 'saved_to_collection'/)
  assert.match(feedback, /never break scanning/)
  assert.match(feedback, /abandoned_result/)
})

test('founder stats UI and privacy copy', () => {
  assert.match(founder, /Scanner learning/)
  assert.match(founder, /founderScannerLearningStats/)
  assert.match(founder, /Pending exemplar/)
  assert.match(legal, /used to improve the scanner/)
})
