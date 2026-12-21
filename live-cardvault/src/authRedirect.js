// What Supabase puts in the URL when Google sends the user back to the app:
//   success: #access_token=...&refresh_token=...&expires_in=3600&type=...
//   failure: #error=server_error&error_code=identity_already_exists&error_description=...
// (some failures arrive in the query string instead). Pure, so it is testable.

const AUTH_KEYS = ['access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'provider_token',
  'provider_refresh_token', 'type', 'error', 'error_code', 'error_description', 'sb', 'code', 'token_hash']

const strip = (s, ch) => (s.startsWith(ch) ? s.slice(1) : s)

function jwtSubject(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(atob(part).split('').map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''))
    const sub = JSON.parse(json).sub
    return typeof sub === 'string' && sub ? sub : null
  } catch { return null }
}

export function friendlyAuthError(code, description) {
  if (code === 'identity_already_exists' || /already (been )?linked|already exists/i.test(description || '')) {
    return 'That Google account is already linked to another IridesMint account, so it can’t be added to this one.'
  }
  if (code === 'access_denied' || /access_denied/i.test(description || '')) return 'Sign-in was cancelled.'
  return description ? `Sign-in failed: ${description}` : 'Sign-in failed. Please try again.'
}

/** { present, error, session } for a returning OAuth redirect. present is false
 * for ordinary URLs (including our own #/u/<name> profile links). */
export function parseAuthRedirect(hash = '', search = '') {
  const h = new URLSearchParams(strip(hash, '#'))
  const q = new URLSearchParams(strip(search, '?'))
  const get = (k) => h.get(k) ?? q.get(k)
  const error = get('error') || get('error_description')
  const accessToken = get('access_token')
  const authType = get('type') || null
  if (!error && !accessToken) return { present: false, error: null, session: null, authType }
  if (error) return { present: true, error: friendlyAuthError(get('error_code') || get('error'), get('error_description')), session: null, authType }
  const refresh = get('refresh_token')
  const userId = jwtSubject(accessToken)
  if (!refresh || !userId) return { present: true, error: 'Sign-in returned an unreadable session. Please try again.', session: null, authType }
  const expiresIn = Number(get('expires_in')) || 3600
  return {
    present: true,
    error: null,
    session: { access_token: accessToken, refresh_token: refresh, user_id: userId, expires_in: expiresIn },
    authType,
  }
}

/** The query string with the auth parameters removed (the hash is simply dropped). */
export function stripAuthParams(search = '') {
  const q = new URLSearchParams(strip(search, '?'))
  for (const k of AUTH_KEYS) q.delete(k)
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** Claims of a JWT payload, or null. Signature is the server's job; this
 * only reads is_anonymous/sub to decide whether a returned session may
 * replace the one already stored on this device. */
export function jwtClaims(token) {
  try {
    const part = String(token || '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(atob(part).split('').map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join(''))
    const claims = JSON.parse(json)
    return claims && typeof claims === 'object' ? claims : null
  } catch { return null }
}

/** May a session arriving in the URL (Google return, email magic link,
 * email-confirmation click) replace the stored session?
 * - Yes when this tab started the flow (pending flag).
 * - Yes when there is no stored session, or the stored one is an
 *   anonymous guest: email links usually open in a mail app / new tab
 *   where the pending flag does not exist, and replacing a guest with
 *   the secured account is exactly what the user asked for.
 * - No when a secured (non-anonymous) account is already signed in and
 *   this tab did not start a flow: a crafted link must not silently
 *   swap someone out of their real account. */
export function shouldAdoptAuthSession({ pending, storedAccessToken } = {}) {
  if (pending) return true
  if (!storedAccessToken) return true
  return jwtClaims(storedAccessToken)?.is_anonymous === true
}

export const NATIVE_AUTH_REDIRECT = 'com.iridesmint.app://auth'

/** Redirect target for Supabase Google/email flows. Native must return via
 * the registered custom scheme; web keeps the exact current origin+path. */
export function authRedirectUrl({ isNative = false, origin = '', pathname = '/' } = {}) {
  return isNative ? NATIVE_AUTH_REDIRECT : `${origin}${pathname}`
}

export function isNativeAuthUrl(url = '') {
  try {
    const u = new URL(String(url))
    return u.protocol === 'com.iridesmint.app:' && u.hostname === 'auth'
  } catch { return false }
}

/** Parse a native deep-link callback. Supabase implicit/magic-link returns
 * carry tokens in the fragment; PKCE/email-verification variants may carry
 * code or token_hash+type in the query. Returns parseAuthRedirect's shape
 * plus { code, tokenHash, verifyType } for server exchange when present. */
export function parseNativeAuthUrl(url = '') {
  if (!isNativeAuthUrl(url)) return { present: false, error: null, session: null, code: null, tokenHash: null, verifyType: null, authType: null }
  const u = new URL(String(url))
  const parsed = parseAuthRedirect(u.hash, u.search)
  const q = new URLSearchParams(strip(u.search, '?'))
  const h = new URLSearchParams(strip(u.hash, '#'))
  const code = q.get('code') || h.get('code')
  const tokenHash = q.get('token_hash') || h.get('token_hash')
  const verifyType = q.get('type') || h.get('type')
  if (parsed.present) return { ...parsed, code, tokenHash, verifyType }
  if (code || tokenHash) return { present: true, error: null, session: null, code, tokenHash, verifyType, authType: verifyType }
  return { present: true, error: 'Sign-in returned without a session. Please try again.', session: null, code: null, tokenHash: null, verifyType, authType: verifyType }
}
