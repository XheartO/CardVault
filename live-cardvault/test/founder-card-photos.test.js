const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const migration = read('migrations/0055_founder_card_photos.sql')
const rollback = read('migrations/0055_founder_card_photos_rollback.sql')
const panel = read('src/FounderAdmin.jsx')
const supabase = read('src/supabase.js')

test('card photo RPCs are Founder-locked and audit-logged', () => {
  for (const fn of ['founder_admin_card_photos', 'founder_admin_set_card_photo',
    'founder_admin_remove_card_photo']) {
    assert.match(migration, new RegExp(`create or replace function public\\.${fn}`))
  }
  assert.strictEqual(
    (migration.match(/founder_admin_actor\(\)/g) || []).length >= 3, true)
  assert.match(migration, /founder_admin_reason\(p_reason\)/)
  assert.match(migration, /'card_photo_add'/)
  assert.match(migration, /'card_photo_replace'/)
  assert.match(migration, /'card_photo_remove'/)
  assert.match(migration, /revoke all on function public\.founder_admin_set_card_photo\(\s*uuid, uuid, text, text, uuid, text\) from public, anon/)
  assert.match(migration, /grant execute on function public\.founder_admin_remove_card_photo\(uuid, text\)\s+to authenticated/)
})

test('uploads are folder-locked, T3/beta unverified, replace clears embedding', () => {
  assert.match(migration, /card_images_founder_upload_insert/)
  assert.match(migration, /card_images_founder_upload_delete/)
  assert.match(migration, /\(storage\.foldername\(name\)\)\[1\] = 'founder-uploads'/)
  assert.match(migration, /\(storage\.foldername\(name\)\)\[2\] = auth\.uid\(\)::text/)
  assert.match(migration, /founder_admin_is_actor\(\)/)
  assert.match(migration, /'founder_upload',\s*'founder_upload', 'unverified', 'T3', 'beta'/)
  assert.match(migration, /embedding = null/)
  assert.match(migration, /variant does not belong to this card/)
  // Remove only flags founder-upload objects for client deletion.
  assert.match(migration, /'delete_storage_object',\s*v_row\.storage_path like 'founder-uploads\/%'/)
  assert.match(rollback, /drop function if exists public\.founder_admin_set_card_photo/)
  assert.match(rollback, /drop policy if exists card_images_founder_upload_insert/)
})

test('photo helpers group sides and label rights/embedding state', async () => {
  const { groupCardPhotos, cardPhotoLabel, isFounderUploadPath } =
    await import('../src/founderAdmin.js')
  const images = [
    { id: '1', side: 'front', variant_id: null, rights_tier: 'T3', display_scope: 'beta', source_name: 'founder_upload', embedded: false },
    { id: '2', side: 'back', variant_id: 'v1', rights_tier: 'T4', display_scope: 'hidden', source_name: 'comc', embedded: true },
  ]
  assert.deepStrictEqual(groupCardPhotos(images).front.map((i) => i.id), ['1'])
  assert.deepStrictEqual(groupCardPhotos(images).back.map((i) => i.id), ['2'])
  assert.match(cardPhotoLabel(images[0]), /Base \/ no variant · T3 · beta · founder_upload · embedding pending/)
  assert.match(cardPhotoLabel(images[1], [{ id: 'v1', variant_name: 'Silver Prizm' }]),
    /Silver Prizm · T4 · hidden · comc · embedded/)
  assert.strictEqual(isFounderUploadPath(
    'founder-uploads/63eda009-74e9-488b-862c-687fbfe6b705/123-abc.jpg'), true)
  assert.strictEqual(isFounderUploadPath('basketball/1994-hoops/1.jpg'), false)
})

test('Founder Admin panel wires card photo add/replace/remove', () => {
  assert.match(panel, /<h3>Card photos<\/h3>/)
  assert.match(panel, /searchCards\(cardQuery, 12\)/)
  assert.match(panel, /founderAdminCardPhotos\(cardId\)/)
  assert.match(panel, /uploadFounderCardPhoto\(file\)/)
  assert.match(panel, /founderAdminSetCardPhoto\(/)
  assert.match(panel, /founderAdminRemoveCardPhoto\(image\.id, reason\)/)
  assert.match(panel, /Add \{side\} photo/)
  assert.match(panel, /Replace/)
  assert.match(panel, /Remove this \$\{image\.side\} photo/)
  assert.match(supabase, /rpcJson\('founder_admin_card_photos'/)
  assert.match(supabase, /rpcJson\('founder_admin_set_card_photo'/)
  assert.match(supabase, /rpcJson\('founder_admin_remove_card_photo'/)
  assert.match(supabase, /founder-uploads\/\$\{s\.user_id\}\//)
})
