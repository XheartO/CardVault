import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { collectionPhotoPaths, detailPhoto } from '../src/collectionPhotos.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('collection item exposes stored front/back user photo paths', () => {
  assert.deepEqual(
    collectionPhotoPaths({ user_photo_front_path: 'u/f.jpg', user_photo_back_path: 'u/b.jpg' }),
    { front: 'u/f.jpg', back: 'u/b.jpg' },
  )
  assert.deepEqual(collectionPhotoPaths({}), { front: null, back: null })
  assert.deepEqual(collectionPhotoPaths(null), { front: null, back: null })
})

test('detail photo: user photo primary, catalog fallback', () => {
  assert.deepEqual(detailPhoto({ userUrl: 'mine', catalogUrl: 'ref' }), { url: 'mine', isUserPhoto: true })
  assert.deepEqual(detailPhoto({ userUrl: null, catalogUrl: 'ref' }), { url: 'ref', isUserPhoto: false })
  assert.deepEqual(detailPhoto({}), { url: null, isUserPhoto: false })
})

test('save sends front/back scan sessions; detail signs stored paths', () => {
  const supa = read('src/supabase.js')
  assert.match(supa, /p_front_scan_session_id: frontScanSessionId \|\| null/)
  assert.match(supa, /p_back_scan_session_id: backScanSessionId \|\| null/)
  assert.match(supa, /export async function signScanPhotoPaths/)
  const detail = read('src/CardDetail.jsx')
  assert.match(detail, /signScanPhotoPaths\(\[paths\.front, paths\.back\]\)/)
  assert.match(detail, /Your photo/)
  assert.match(detail, /await recordScanFeedback\(\{ sessionId: scanSessionId, action: 'saved_to_collection'/)
  const scan = read('src/ScanView.jsx')
  assert.match(scan, /back: backSessionId \? \{ sessionId: backSessionId, url: backPhotoUrl \} : null/)
})

test('collection grid keys user photos by item, not by card', () => {
  const app = read('src/App.jsx')
  assert.match(app, /scanPhotos\[it\.id\]/)
  assert.doesNotMatch(app, /scanPhotos\[it\.card_id\]/)
})

test('migration 0048: photos stored, exemplars in-transaction, purge exempts collection', () => {
  const sql = read('migrations/0048_collection_user_photos.sql')
  assert.match(sql, /user_photo_front_path text/)
  assert.match(sql, /user_photo_back_path text/)
  assert.match(sql, /insert into public\.scan_feedback/)
  assert.match(sql, /'saved_to_collection'/)
  assert.match(sql, /insert into public\.scan_exemplars/)
  assert.match(sql, /ci\.user_photo_front_path = o\.name/)
  assert.match(sql, /ci\.user_photo_front_path = v_path/)
  // never re-grant worker RPCs / anon execute
  assert.doesNotMatch(sql, /grant execute[^;]*to anon/i)
  assert.doesNotMatch(sql, /claim_next_scan|complete_scan|fail_scan|requeue_stale_scans/)
  const rollback = read('migrations/0048_collection_user_photos_rollback.sql')
  assert.match(rollback, /drop column if exists user_photo_front_path/)
})
