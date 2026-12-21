// Member-only entry-gate state and validation. Pure helpers so the gate
// rules can be tested without a browser or a live Supabase session.

export const MEMBER_GATE_STATES = {
  LOADING: 'loading',
  SIGNED_OUT: 'signed-out',
  SECURE_GUEST: 'secure-guest',
  CLAIM_USERNAME: 'claim-username',
  RECOVERY: 'recovery',
  MEMBER: 'member',
  ERROR: 'error',
}

/** A member may enter only with a secured (non-anonymous) account and a
 * claimed username. Existing anonymous sessions are preserved for the
 * secure/upgrade path instead of being silently replaced. */
export function deriveMemberGateState({ loading = false, user = null, profile = null, error = '', recovery = false } = {}) {
  if (loading) return MEMBER_GATE_STATES.LOADING
  if (error && !user) return MEMBER_GATE_STATES.ERROR
  if (!user) return MEMBER_GATE_STATES.SIGNED_OUT
  if (recovery && !user.is_anonymous) return MEMBER_GATE_STATES.RECOVERY
  if (user.is_anonymous) return MEMBER_GATE_STATES.SECURE_GUEST
  if (!profile?.username) return MEMBER_GATE_STATES.CLAIM_USERNAME
  return MEMBER_GATE_STATES.MEMBER
}

export function isMemberState(state) {
  return state === MEMBER_GATE_STATES.MEMBER
}

export function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim())
}

export function passwordProblem(value) {
  const password = String(value || '')
  if (password.length < 8) return 'Use at least 8 characters for your password.'
  if (password.length > 72) return 'Use 72 characters or fewer for your password.'
  return ''
}

export function validGateUsername(value) {
  return /^[a-z0-9_]{3,20}$/.test(String(value || '').trim().toLowerCase())
}

/** Plain-language auth errors. Never expose raw GoTrue payloads in the UI. */
export function friendlyMemberAuthError(error, fallback = 'Something went wrong. Please try again.') {
  const raw = String(error?.message || error || '')
  const code = String(error?.code || error?.error_code || '')
  if (code === 'google-not-enabled' || raw === 'google-not-enabled') {
    return 'Google sign-in is not enabled yet. Use email instead.'
  }
  if (/invalid login credentials|invalid_grant/i.test(raw)) {
    return 'That email or password is not correct.'
  }
  if (/email not confirmed|email_not_confirmed/i.test(raw)) {
    return 'Confirm your email first — check your inbox for the IridesMint link.'
  }
  if (/user already registered|already registered|email.*already.*exists|identity_already_exists/i.test(raw)) {
    return 'An account already uses that email. Log in instead.'
  }
  if (/password.*(weak|short|at least)|weak_password/i.test(raw)) {
    return 'That password is too weak. Use at least 8 characters.'
  }
  if (/rate limit|too many requests|over_email_send_rate_limit/i.test(raw)) {
    return 'Too many attempts. Wait a few minutes and try again.'
  }
  if (/otp_disabled|signups not allowed|no.*account.*email/i.test(raw)) {
    return 'No IridesMint account uses that email yet. Create an account instead.'
  }
  if (/manual linking/i.test(raw)) {
    return 'Linking Google to this guest account is switched off in auth settings. Secure it with email instead.'
  }
  if (/failed to fetch|network|load failed/i.test(raw)) {
    return 'Could not reach IridesMint. Check your connection and try again.'
  }
  if (/member.*required|sign in required|auth required/i.test(raw)) {
    return 'Sign in to enter IridesMint.'
  }
  // Our own already-friendly messages can pass through; JSON/server payloads cannot.
  if (raw && !raw.startsWith('{') && !/^Auth \d+:/.test(raw) && !/^Supabase \d+/.test(raw) && raw.length <= 220) return raw
  return fallback
}
