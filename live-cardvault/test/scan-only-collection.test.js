import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('catalog detail has no save/add; scan detail does', () => {
  const detail = read('src/CardDetail.jsx')
  assert.match(detail, /scanSessionId \? \(/)
  assert.match(detail, /Save scanned card to Collection/)
  assert.match(detail, /Scan this card to add it to your collection/)
  assert.doesNotMatch(detail, />Save to Collection</)
  assert.doesNotMatch(detail, />Add another</)
})

test('every saveToCollection caller passes a scan session', () => {
  for (const f of ['src/CardDetail.jsx', 'src/features/dec18/BulkScan.jsx']) {
    const src = read(f)
    for (const m of src.matchAll(/saveToCollection\(\{([^}]*)\}\)/g)) {
      assert.match(m[1], /scanSessionId/, `${f}: ${m[0]}`)
    }
  }
  const api = read('src/supabase.js')
  assert.match(api, /if \(!scanSessionId\) throw/)
  assert.match(api, /\/rpc\/add_scanned_card_to_collection/)
  assert.doesNotMatch(api, /api\('\/collection_items', \{\s*method: 'POST'/)
})

test('collection add menu and manual lookup cannot add', () => {
  const app = read('src/App.jsx')
  assert.doesNotMatch(app, /Look up by set and number<\/button>/)
  assert.match(app, /Only scanned cards can join your collection/)
  const scan = read('src/ScanView.jsx')
  assert.match(scan, /scan the card to add it to your collection/)
  assert.doesNotMatch(app, /manual manual-lookup/)
})

test('migration enforces scan ownership/match and revokes direct insert', () => {
  const sql = read('migrations/0032_scan_only_collection.sql')
  assert.match(sql, /add_scanned_card_to_collection/)
  assert.match(sql, /user_id = v_uid/)
  assert.match(sql, /status <> 'done'/)
  assert.match(sql, /identified_card_id = p_card_id/)
  assert.match(sql, /candidates -> 'top3'/)
  assert.match(sql, /revoke insert on public\.collection_items from anon, authenticated/)
  assert.match(sql, /quantity cannot be increased/)
  assert.match(sql, /collection_items_scan_session_unique/)
})
