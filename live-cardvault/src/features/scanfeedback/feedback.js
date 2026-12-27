// Scan-feedback logging client helper (Lane D, Dec 16, 2026).
// Spec: ~/workspace/proactivity/scan-learning-dec15/iridesmint-scan-learning-spec.md
// DB:   migrations/0016_scan_feedback.sql — append-only public.scan_feedback,
//       written only through the record_scan_feedback() RPC.
//
// Fire-and-forget by design: this NEVER throws into the UI and never blocks
// a tap. Call it without awaiting (or await it — it resolves to the new
// feedback row id, or null if anything went wrong / input was unusable).
// A lost feedback row is acceptable; a broken scan flow is not. This also
// means the client is safe to ship before migration 0016 is applied: calls
// will fail quietly (RPC not found) until the coordinator applies it.

import { api } from '../../supabase'

export const SCAN_FEEDBACK_ACTIONS = [
  'confirmed_top1',
  'picked_candidate',
  'corrected_search',
  'rejected_none',
  'saved_to_collection',
  'abandoned_result',
]

function platform() {
  try {
    return (
      navigator.userAgentData?.platform ||
      navigator.platform ||
      null
    )
  } catch {
    return null
  }
}

/**
 * Record what the user did with a scan result.
 *
 * @param {object}  args
 * @param {string}  args.sessionId  scan_sessions.id the result came from (required)
 * @param {string}  args.action     one of SCAN_FEEDBACK_ACTIONS (required)
 * @param {string} [args.cardId]    chosen cards.id — required except rejected_none,
 *                                  which must pass no card
 * @param {string} [args.variantId] chosen card_variants.id, if the UI knows it
 * @param {number} [args.rank]      1-3, only for picked_candidate
 * @param {boolean}[args.slabbed]   true/false if the UI knows, else omit (null)
 * @returns {Promise<string|null>}  feedback row id, or null on any failure
 */
export async function recordScanFeedback({ sessionId, action, cardId, variantId, rank, slabbed } = {}) {
  try {
    if (!sessionId || !SCAN_FEEDBACK_ACTIONS.includes(action)) return null
    if (action === 'rejected_none' || action === 'abandoned_result') {
      if (cardId || variantId || rank != null) return null
    } else if (!cardId) {
      return null
    }
    if (action === 'picked_candidate') {
      if (!Number.isInteger(rank) || rank < 1 || rank > 3) return null
    } else if (rank != null) {
      return null
    }

    const { data } = await api('/rpc/record_scan_feedback', {
      method: 'POST',
      body: {
        p_scan_session_id: sessionId,
        p_action: action,
        p_chosen_card_id: cardId || null,
        p_chosen_variant_id: variantId || null,
        p_picked_rank: rank ?? null,
        p_slabbed: typeof slabbed === 'boolean' ? slabbed : null,
        p_platform: platform(),
      },
    })
    // RPC returns the new row id (uuid scalar).
    return typeof data === 'string' ? data : null
  } catch {
    return null // logging must never break scanning
  }
}
