import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  EDIT_PROFILE_TABS, customizationFromDraft, editProfileDirty, editProfileDraft,
  profilePatchFromDraft, validateEditProfile,
} from '../src/editProfile.js'

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const modal = readFileSync(new URL('../src/EditProfileModal.jsx', import.meta.url), 'utf8')
const hub = readFileSync(new URL('../src/features/profile/ProfileHub.jsx', import.meta.url), 'utf8')

test('edit profile draft covers every editable profile field', () => {
  const draft = editProfileDraft(
    { username: 'starboytravi', display_name: 'Travis', avatar_url: 'a.png', cover_url: 'cover:x', collection_public: false },
    { bio: 'Collector', favorite: 'LeBron James', goat: 'Jordan', accent: 'mint', banner: 'iridescent', showcaseIds: ['1'], pinnedBadgeIds: ['og'], visibility: { collection: true, showcase: false, badges: true, wishlist: false } },
  )
  assert.deepEqual(EDIT_PROFILE_TABS.map(([id]) => id), ['profile', 'photos', 'style', 'privacy'])
  assert.equal(draft.displayName, 'Travis')
  assert.equal(draft.visibility.collection, false) // server privacy wins
  assert.deepEqual(profilePatchFromDraft({ ...draft, displayName: ' Travis ' }), {
    display_name: 'Travis', avatar_url: 'a.png', cover_url: 'cover:x', collection_public: false,
  })
  assert.equal(customizationFromDraft(draft).favorite, 'LeBron James')
  assert.equal(editProfileDirty(draft, draft), false)
  assert.equal(editProfileDirty({ ...draft, bio: 'New' }, draft), true)
})

test('edit profile validation protects username and field limits', () => {
  const base = editProfileDraft(null, null)
  assert.match(validateEditProfile({ ...base, username: 'Bad Name' }, null), /3–20/)
  assert.equal(validateEditProfile({ ...base, username: 'good_name1' }, null), '')
  assert.match(validateEditProfile({ ...base, bio: 'x'.repeat(161) }, null), /160/)
})

test('profile tab Edit profile opens one modal with all sections', () => {
  assert.match(app, /onClick=\{openEditProfile\}>Edit profile<\/button>/)
  assert.match(app, /<EditProfileModal/)
  assert.match(app, /onEditCover=\{openEditProfile\}/)
  assert.doesNotMatch(app, /coverPickerOpen|openProfileCustomize/)
  for (const marker of ['role="dialog"', 'aria-modal="true"', 'Display name', 'Username', 'Bio', 'Favorite team', 'GOAT pick', 'Avatar', 'Cover photo', 'Accent color', 'Banner', 'Showcase shelf', 'Visibility', 'Save profile', 'Discard your unsaved profile changes']) {
    assert.ok(modal.includes(marker), marker)
  }
  assert.match(modal, /claimUsername/)
  assert.match(modal, /updateProfile\(profilePatchFromDraft\(draft\)\)/)
  assert.match(modal, /writeCustomization\(customizationFromDraft\(draft\)\)/)
  assert.match(hub, /onClick=\{onEditProfile\}>Edit profile<\/button>/)
  assert.doesNotMatch(hub, /saveCustomization|editCustom/)
})

test('edit profile save cannot 42501 on RETURNING * and returns to profile', () => {
  const supa = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')
  // authenticated lacks SELECT on beta_admitted_at/moderation columns, so
  // profile upserts must return only granted columns, never RETURNING *.
  assert.match(supa, /api\(`\/profiles\?select=\$\{PROFILE_COLS\}`, \{\s+method: 'POST',\s+body: \{ id: s\.user_id, username: name \}/)
  assert.match(supa, /api\(`\/profiles\?select=\$\{PROFILE_COLS\}`, \{\s+method: 'POST',\s+body,/)
  assert.doesNotMatch(modal, /showcase_card_ids/)
  assert.doesNotMatch(modal, /disabled=\{!!busy \|\| !dirty\}/)
  assert.match(modal, /edit-profile-msg/)
  assert.match(app, /setProfilePane\('posts'\)\s+goTab\('profile'\)/)
})
