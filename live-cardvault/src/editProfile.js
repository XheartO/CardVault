// Edit Profile popup model: one draft for every editable profile field.
// Server-owned fields (display name, avatar, cover, collection visibility)
// save through updateProfile; customization fields keep the existing
// local-first store and best-effort server sync used by ProfileHub.

export const EDIT_PROFILE_TABS = [
  ['profile', 'Profile'],
  ['photos', 'Photos'],
  ['style', 'Style'],
  ['privacy', 'Privacy'],
]

export function editProfileDraft(profile, custom) {
  return {
    username: profile?.username || '',
    displayName: profile?.display_name || '',
    avatarUrl: profile?.avatar_url || null,
    coverUrl: profile?.cover_url || null,
    bio: custom?.bio || '',
    favorite: custom?.favorite || '',
    goat: custom?.goat || '',
    accent: custom?.accent || 'violet',
    banner: custom?.banner || 'void-violet',
    showcaseIds: [...(custom?.showcaseIds || [])],
    pinnedBadgeIds: [...(custom?.pinnedBadgeIds || [])],
    visibility: {
      collection: profile?.collection_public !== false && custom?.visibility?.collection !== false,
      showcase: custom?.visibility?.showcase !== false,
      badges: custom?.visibility?.badges !== false,
      wishlist: custom?.visibility?.wishlist !== false,
    },
  }
}

export function validateEditProfile(draft, profile) {
  const username = String(draft?.username || '').trim().toLowerCase()
  if (!profile?.username && username && !/^[a-z0-9_]{3,20}$/.test(username)) {
    return 'Use 3–20 lowercase letters, numbers or underscores for your username.'
  }
  if (String(draft?.displayName || '').trim().length > 60) return 'Display name must be 60 characters or less.'
  if (String(draft?.bio || '').length > 160) return 'Bio must be 160 characters or less.'
  if (String(draft?.favorite || '').length > 60) return 'Favorite must be 60 characters or less.'
  if (String(draft?.goat || '').length > 60) return 'GOAT pick must be 60 characters or less.'
  return ''
}

export function profilePatchFromDraft(draft) {
  return {
    display_name: String(draft.displayName || '').trim() || null,
    avatar_url: draft.avatarUrl || null,
    cover_url: draft.coverUrl || null,
    collection_public: draft.visibility.collection !== false,
  }
}

export function customizationFromDraft(draft) {
  return {
    accent: draft.accent,
    banner: draft.banner,
    bio: String(draft.bio || '').trim(),
    favorite: String(draft.favorite || '').trim(),
    goat: String(draft.goat || '').trim(),
    showcaseIds: [...draft.showcaseIds],
    pinnedBadgeIds: [...draft.pinnedBadgeIds],
    visibility: { ...draft.visibility },
  }
}

export function editProfileDirty(draft, initial) {
  return JSON.stringify(draft) !== JSON.stringify(initial)
}
