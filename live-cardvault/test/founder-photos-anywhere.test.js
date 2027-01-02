const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

test('founder photo sheet reuses the audited 0055 RPCs', () => {
  const sheet = read('src/FounderCardPhotoSheet.jsx')
  for (const fn of ['founderAdminCardPhotos', 'founderAdminSetCardPhoto',
    'founderAdminRemoveCardPhoto', 'uploadFounderCardPhoto']) {
    assert.match(sheet, new RegExp(fn))
  }
  assert.match(sheet, /Add \$\{side\} photo/)
  assert.match(sheet, /audit-logged/)
  // Failed RPC cleans up the just-uploaded object.
  assert.match(sheet, /deleteFounderCardPhotoObject\(uploaded\)/)
})

test('card detail shows founder tools only for Travis founder accounts', async () => {
  const { isFounderAdminProfile } = await import('../src/founderAdmin.js')
  assert.strictEqual(isFounderAdminProfile(
    { is_founder: true, username: 'starboytravi' }), true)
  assert.strictEqual(isFounderAdminProfile(
    { is_founder: true, username: 'xhearto' }), true)
  assert.strictEqual(isFounderAdminProfile(
    { is_founder: true, username: 'someoneelse' }), false)
  assert.strictEqual(isFounderAdminProfile(
    { is_founder: false, username: 'starboytravi' }), false)
  assert.strictEqual(isFounderAdminProfile(null), false)

  const detail = read('src/CardDetail.jsx')
  assert.match(detail, /isFounderAdminProfile\(founderProfile\)/)
  assert.match(detail, /founderTools && \(/)
  assert.match(detail, /FounderCardPhotoSheet/)
  // Missing-photo tile is tappable for the founder.
  assert.match(detail, /founder-photo-add-tile/)
  assert.match(detail, /Tap to add the \{side\} photo/)
})

test('every card surface funnels founder profile into card detail', () => {
  const app = read('src/App.jsx')
  // App detail overlay (home/explore/collection/marketplace/profile)
  assert.match(app, /founderProfile=\{myProfile\}/)
  // Scanner surface too.
  assert.match(app, /<ScanView userId=\{uid\} founderProfile=\{myProfile\}/)
  const scan = read('src/ScanView.jsx')
  assert.strictEqual(
    (scan.match(/<CardDetail founderProfile=\{founderProfile\}/g) || []).length, 2)
})
