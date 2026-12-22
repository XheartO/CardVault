// Invite-only beta helpers (migration 0026). Pure logic, tested without
// a browser. The server is the authority: invite_only defaults to false
// (capability installed, not activated) and the trigger/RPC enforce it.

export const BETA_MEMBER_LIMIT = 15

/** Show the invite field only when the server says invite-only is on
 * and this account is not already admitted. Missing/failed status
 * (e.g. migration not applied yet) hides the field, never blocks. */
export function needsInvite(status) {
  return Boolean(status?.invite_only) && !status?.admitted
}

export function validInviteCode(value) {
  return /^im-[a-z0-9]{16,64}$/i.test(String(value || '').trim())
}

/** Plain-language invite errors. Server raises stable invite_* codes. */
export function friendlyInviteError(error) {
  const raw = String(error?.message || error || '')
  if (/invite_invalid/.test(raw)) return 'That invite code is not valid. Check it and try again.'
  if (/invite_expired/.test(raw)) return 'That invite code has expired. Ask for a fresh one.'
  if (/invite_revoked/.test(raw)) return 'That invite code was revoked. Ask for a fresh one.'
  if (/invite_exhausted/.test(raw)) return 'That invite code has already been used.'
  if (/beta_full/.test(raw)) return 'The Season Zero beta is full right now.'
  if (/invite_required/.test(raw)) return 'IridesMint is invite-only right now. Enter your invite code to claim your username.'
  if (/invite_secured_account_required/.test(raw)) return 'Secure your account with email or Google before redeeming an invite.'
  if (/invite_sign_in_required/.test(raw)) return 'Sign in before redeeming an invite.'
  return 'That invite could not be redeemed. Please try again.'
}
