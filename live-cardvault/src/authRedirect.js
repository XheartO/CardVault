// What Supabase puts in the URL when Google sends the user back to the app:
//   success: #access_token=...&refresh_token=...&expires_in=3600&type=...
//   failure: #error=server_error&error_code=identity_already_exists&error_description=...
// (some failures arrive in the query string instead). Pure, so it is testable.

const AUTH_KEYS = ['access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'provider_token',
  'provider_refresh_token', 'type', 'error', 'error_code', 'error_description', 'sb']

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
    return 'That Google account is already linked to another CardVault account, so it can’t be added to this one.'
  }
  if (code === 'access_denied' || /access_denied/i.test(description || '')) return 'Google sign-in was cancelled.'
  return description ? `Google sign-in failed: ${description}` : 'Google sign-in failed. Please try again.'
}

/** { present, error, session } for a returning OAuth redirect. present is false
 * for ordinary URLs (including our own #/u/<name> profile links). */
export function parseAuthRedirect(hash = '', search = '') {
  const h = new URLSearchParams(strip(hash, '#'))
  const q = new URLSearchParams(strip(search, '?'))
  const get = (k) => h.get(k) ?? q.get(k)
  const error = get('error') || get('error_description')
  const accessToken = get('access_token')
  if (!error && !accessToken) return { present: false, error: null, session: null }
  if (error) return { present: true, error: friendlyAuthError(get('error_code') || get('error'), get('error_description')), session: null }
  const refresh = get('refresh_token')
  const userId = jwtSubject(accessToken)
  if (!refresh || !userId) return { present: true, error: 'Google sign-in returned an unreadable session. Please try again.', session: null }
  const expiresIn = Number(get('expires_in')) || 3600
  return {
    present: true,
    error: null,
    session: { access_token: accessToken, refresh_token: refresh, user_id: userId, expires_in: expiresIn },
  }
}

/** The query string with the auth parameters removed (the hash is simply dropped). */
export function stripAuthParams(search = '') {
  const q = new URLSearchParams(strip(search, '?'))
  for (const k of AUTH_KEYS) q.delete(k)
  const s = q.toString()
  return s ? `?${s}` : ''
}
