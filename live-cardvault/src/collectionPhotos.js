// The owner's own scan photos on a collection item (migration 0048).
// Paths point into the PRIVATE card-scans bucket; they are only ever
// shown to the owner after re-signing (signScanPhotoPaths in supabase.js).
// Catalog/reference images are the fallback, never the primary, when the
// user actually scanned the copy they own.

/** { front, back } storage paths stored on the item (either may be null). */
export function collectionPhotoPaths(item) {
  return {
    front: item?.user_photo_front_path || null,
    back: item?.user_photo_back_path || null,
  }
}

/**
 * Pick what the detail photo area shows for one side.
 * userUrl: signed URL of the owner's scan photo for that side (or null).
 * catalogUrl: reference image for that side (or null).
 * Returns { url, isUserPhoto } — user photo primary, catalog fallback.
 */
export function detailPhoto({ userUrl, catalogUrl } = {}) {
  if (userUrl) return { url: userUrl, isUserPhoto: true }
  if (catalogUrl) return { url: catalogUrl, isUserPhoto: false }
  return { url: null, isUserPhoto: false }
}

/** Marker string shipped in the bundle so deploys can be verified. */
export const COLLECTION_USER_PHOTO_MARKER = 'collection-user-photo-v1'
