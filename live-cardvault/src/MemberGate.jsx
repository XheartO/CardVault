import { useEffect, useRef, useState } from 'react'
import { brandLeaf } from './brandLeaf'
import {
  claimUsername, getBetaAdmissionStatus, linkWithGoogle, redeemBetaInvite,
  requestPasswordReset, resendConfirmationEmail,
  secureGuestWithEmailPassword, secureWithEmail, signInWithEmailLink,
  signInWithEmailPassword, signInWithGoogle, signOut, signUpWithEmailPassword,
  updatePassword,
} from './supabase'
import {
  MEMBER_GATE_STATES, friendlyMemberAuthError, passwordProblem, validEmail, validGateUsername,
} from './memberGate.js'
import { friendlyInviteError, needsInvite, validInviteCode } from './inviteBeta.js'
import { signupBlocklistMatch } from './signupBlocklist.js'
import { HandleText, IridescentMentions } from './HandleText.jsx'

function PasswordField({ id, label, value, onChange, autoComplete, show, onToggleShow }) {
  return (
    <div className="member-field">
      <label htmlFor={id}>{label}</label>
      <div className="member-password-row">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
        />
        <button type="button" className="member-show-password" onClick={onToggleShow} aria-pressed={show}>
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  )
}

export default function MemberGate({
  state,
  user,
  profile,
  googleEnabled,
  initialMessage = '',
  onRefresh,
  onSignedOut,
}) {
  const [mode, setMode] = useState('create') // create | login | forgot | confirm
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [username, setUsername] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [inviteStatus, setInviteStatus] = useState(null)
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState(initialMessage)
  const [blockedMessage, setBlockedMessage] = useState('')
  const headingRef = useRef(null)

  useEffect(() => {
    if (initialMessage) setMessage(initialMessage)
  }, [initialMessage])

  useEffect(() => {
    headingRef.current?.focus?.()
  }, [state, mode])

  useEffect(() => {
    if (state !== MEMBER_GATE_STATES.CLAIM_USERNAME) return
    let live = true
    getBetaAdmissionStatus().then((status) => { if (live) setInviteStatus(status) })
    return () => { live = false }
  }, [state])

  const isGuest = state === MEMBER_GATE_STATES.SECURE_GUEST
  const isClaim = state === MEMBER_GATE_STATES.CLAIM_USERNAME
  const isRecovery = state === MEMBER_GATE_STATES.RECOVERY

  function resetFeedback() {
    setError('')
    setMessage('')
  }

  function blockedSignup(extra = {}) {
    const hit = signupBlocklistMatch({ email, username, name: profile?.display_name, displayName: profile?.display_name, ...extra })
    if (hit) { setBlockedMessage(hit.message); return true }
    return false
  }

  function switchMode(next) {
    resetFeedback()
    setMode(next)
  }

  async function run(label, fn) {
    resetFeedback()
    setBusy(label)
    try {
      return await fn()
    } catch (e) {
      setError(friendlyMemberAuthError(e))
      return null
    } finally {
      setBusy('')
    }
  }

  function validateEmailPassword({ confirm = false } = {}) {
    if (!validEmail(email)) {
      setError('Enter a valid email address.')
      return false
    }
    const problem = passwordProblem(password)
    if (problem) {
      setError(problem)
      return false
    }
    if (confirm && password !== confirmPassword) {
      setError('Passwords do not match.')
      return false
    }
    return true
  }

  async function submitCreate(event) {
    event.preventDefault()
    if (!validateEmailPassword({ confirm: true })) return
    if (blockedSignup()) return
    const result = await run('create', () => signUpWithEmailPassword(email.trim(), password))
    if (!result) return
    setPassword('')
    setConfirmPassword('')
    if (result.needsEmailConfirmation) {
      setMode('confirm')
      setMessage('Check your email to confirm your IridesMint account, then come back and log in.')
    } else {
      setMessage('Account created — choose your username to enter.')
      await onRefresh()
    }
  }

  async function submitLogin(event) {
    event.preventDefault()
    if (!validateEmailPassword()) return
    const result = await run('login', () => signInWithEmailPassword(email.trim(), password))
    if (!result) return
    setPassword('')
    await onRefresh()
  }

  async function submitMagicLink() {
    if (!validEmail(email)) {
      setError('Enter a valid email address.')
      return
    }
    const result = await run('magic', () => signInWithEmailLink(email.trim()))
    if (result) setMessage('Check your email — we sent a secure sign-in link.')
  }

  async function submitForgot(event) {
    event.preventDefault()
    if (!validEmail(email)) {
      setError('Enter a valid email address.')
      return
    }
    const result = await run('forgot', () => requestPasswordReset(email.trim()))
    if (result) setMessage('If that email has an IridesMint account, a password-reset link is on its way.')
  }

  async function submitResend() {
    if (!validEmail(email)) {
      setError('Enter a valid email address.')
      return
    }
    const result = await run('resend', () => resendConfirmationEmail(email.trim()))
    if (result) setMessage('Confirmation email sent again. Check your inbox and spam folder.')
  }

  async function google(action) {
    const result = await run('google', async () => {
      const url = action === 'link' ? await linkWithGoogle() : await signInWithGoogle()
      if (url) window.location.assign(url)
      return true
    })
    if (result) setMessage('Opening Google sign-in…')
  }

  async function submitSecureGuest(event) {
    event.preventDefault()
    if (!validateEmailPassword({ confirm: true })) return
    if (blockedSignup()) return
    const result = await run('secure', () => secureGuestWithEmailPassword(email.trim(), password))
    if (!result) return
    setPassword('')
    setConfirmPassword('')
    setMessage('Check your email to confirm and secure this guest account. Your profile, badges, and collection stay attached.')
  }

  async function submitSecureEmailLink() {
    if (!validEmail(email)) {
      setError('Enter a valid email address.')
      return
    }
    const result = await run('secure-link', () => secureWithEmail(email.trim()))
    if (result) setMessage('Check your email — click the confirmation link to secure this guest account without losing anything.')
  }

  async function submitUsername(event) {
    event.preventDefault()
    if (blockedSignup({ email: user?.email || email })) return
    const clean = username.trim().toLowerCase()
    if (!validGateUsername(clean)) {
      setError('Use 3–20 lowercase letters, numbers, or underscores.')
      return
    }
    const result = await run('username', () => claimUsername(clean))
    if (!result) return
    if (!result.ok) {
      setError(result.error || 'That username could not be claimed.')
      return
    }
    setMessage(`Welcome to IridesMint, @${result.profile?.username || clean}.`)
    await onRefresh()
  }

  async function submitInvite() {
    if (!validInviteCode(inviteCode)) {
      setError('Enter the invite code you were given.')
      return
    }
    resetFeedback()
    setBusy('invite')
    try {
      await redeemBetaInvite(inviteCode.trim())
      setInviteCode('')
      setInviteStatus((prev) => ({ ...(prev || {}), admitted: true }))
      setMessage('Invite accepted — now claim your username.')
    } catch (e) {
      setError(friendlyInviteError(e))
    } finally {
      setBusy('')
    }
  }

  async function submitRecovery(event) {
    event.preventDefault()
    const problem = passwordProblem(password)
    if (problem) {
      setError(problem)
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    const result = await run('recovery', () => updatePassword(password))
    if (!result) return
    setPassword('')
    setConfirmPassword('')
    setMessage('Password updated.')
    await onRefresh({ recoveryDone: true })
  }

  async function doSignOut() {
    await run('signout', async () => {
      await signOut()
      onSignedOut?.()
      return true
    })
  }

  const heading = isRecovery
    ? 'Set a new password'
    : isClaim
      ? 'Claim your username'
      : isGuest
        ? 'Secure your guest account'
        : mode === 'login'
          ? 'Welcome back'
          : mode === 'forgot'
            ? 'Reset your password'
            : mode === 'confirm'
              ? 'Confirm your email'
              : 'Join IridesMint'

  return (
    <div className="member-gate">
      <main className="member-gate-card" aria-labelledby="member-gate-heading">
        <div className="member-brand">
          <img className="member-brand-leaf" src={brandLeaf} alt="" width="54" height="72" />
          <div>
            <p className="member-wordmark"><span>Irides</span><span>Mint</span></p>
            <p className="member-tagline">Point, shoot, slabracadabra.</p>
          </div>
        </div>

        <p className="member-only-pill">Members only</p>
        <h1 id="member-gate-heading" ref={headingRef} tabIndex="-1">{heading}</h1>
        <p className="member-intro">
          {isGuest
            ? 'This device has a guest profile. Secure it to keep your collection, badges, scans, and packs — then enter the full app.'
            : isClaim
              ? 'Your account is secured. Claim the username collectors will know you by to finish entering.'
              : isRecovery
                ? 'Choose a new password for your IridesMint account.'
                : 'Scan and price cards, build your collection, open Season Zero packs, and get ready for the marketplace.'}
        </p>

        {(profile?.username || user?.email) && (
          <p className="member-account-note">
            {profile?.username ? <HandleText username={profile.username} /> : null}
            {profile?.username && user?.email ? ' · ' : null}
            {user?.email || ''}
          </p>
        )}

        {message && <p className="member-message ok" role="status"><IridescentMentions text={message} /></p>}
        {error && <p className="member-message err" role="alert">{error}</p>}

        {isRecovery && (
          <form noValidate onSubmit={submitRecovery} className="member-form">
            <PasswordField id="member-new-password" label="New password" value={password} onChange={setPassword} autoComplete="new-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
            <PasswordField id="member-confirm-new-password" label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
            <button className="btn-primary member-submit" type="submit" disabled={!!busy}>{busy === 'recovery' ? 'Updating…' : 'Update password'}</button>
          </form>
        )}

        {isClaim && (
          <form noValidate onSubmit={submitUsername} className="member-form">
            <div className="member-field">
              <label htmlFor="member-username">Username</label>
              <input
                id="member-username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                placeholder="3–20 letters, numbers or _"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            {needsInvite(inviteStatus) && (
              <div className="member-field">
                <label htmlFor="member-invite">Invite code</label>
                <input
                  id="member-invite"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck="false"
                  placeholder="im-…"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                />
                <button className="btn-ghost member-secondary" type="button" disabled={!!busy} onClick={submitInvite}>
                  {busy === 'invite' ? 'Checking invite…' : 'Redeem invite'}
                </button>
                <p className="member-fineprint">Season Zero is invite-only right now. Redeem your code, then claim your username.</p>
              </div>
            )}
            <button className="btn-primary member-submit" type="submit" disabled={!!busy || needsInvite(inviteStatus)}>{busy === 'username' ? 'Claiming…' : 'Claim username and enter'}</button>
          </form>
        )}

        {isGuest && (
          <>
            <form noValidate onSubmit={submitSecureGuest} className="member-form">
              <div className="member-field">
                <label htmlFor="member-secure-email">Email</label>
                <input id="member-secure-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <PasswordField id="member-secure-password" label="Create password" value={password} onChange={setPassword} autoComplete="new-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
              <PasswordField id="member-secure-confirm" label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
              <button className="btn-primary member-submit" type="submit" disabled={!!busy}>{busy === 'secure' ? 'Securing…' : 'Secure this account'}</button>
              <button className="btn-ghost member-secondary" type="button" disabled={!!busy} onClick={submitSecureEmailLink}>
                {busy === 'secure-link' ? 'Sending…' : 'Email me a secure link instead'}
              </button>
            </form>
            {googleEnabled && (
              <button className="member-google" type="button" disabled={!!busy} onClick={() => google('link')}>
                <span aria-hidden="true">G</span> Secure with Google
              </button>
            )}
            <p className="member-fineprint">Logging into a different account will not merge this guest profile or its collection.</p>
          </>
        )}

        {!isGuest && !isClaim && !isRecovery && (
          <>
            <div className="segmented-tabs member-tabs" role="tablist" aria-label="Member access">
              <button type="button" role="tab" aria-selected={mode === 'create'} className={mode === 'create' ? 'segmented-tab on' : 'segmented-tab'} onClick={() => switchMode('create')}>Create account</button>
              <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'segmented-tab on' : 'segmented-tab'} onClick={() => switchMode('login')}>Log in</button>
            </div>

            {mode === 'create' && (
              <form noValidate onSubmit={submitCreate} className="member-form">
                <div className="member-field">
                  <label htmlFor="member-create-email">Email</label>
                  <input id="member-create-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <PasswordField id="member-create-password" label="Password" value={password} onChange={setPassword} autoComplete="new-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
                <PasswordField id="member-create-confirm" label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} autoComplete="new-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
                <button className="btn-primary member-submit" type="submit" disabled={!!busy}>{busy === 'create' ? 'Creating account…' : 'Create account'}</button>
              </form>
            )}

            {mode === 'login' && (
              <form noValidate onSubmit={submitLogin} className="member-form">
                <div className="member-field">
                  <label htmlFor="member-login-email">Email</label>
                  <input id="member-login-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <PasswordField id="member-login-password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" show={showPassword} onToggleShow={() => setShowPassword((v) => !v)} />
                <button className="btn-primary member-submit" type="submit" disabled={!!busy}>{busy === 'login' ? 'Logging in…' : 'Log in'}</button>
                <div className="member-link-row">
                  <button type="button" onClick={() => switchMode('forgot')}>Forgot password?</button>
                  <button type="button" disabled={!!busy} onClick={submitMagicLink}>{busy === 'magic' ? 'Sending…' : 'Email me a sign-in link'}</button>
                </div>
              </form>
            )}

            {mode === 'forgot' && (
              <form noValidate onSubmit={submitForgot} className="member-form">
                <div className="member-field">
                  <label htmlFor="member-forgot-email">Email</label>
                  <input id="member-forgot-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <button className="btn-primary member-submit" type="submit" disabled={!!busy}>{busy === 'forgot' ? 'Sending…' : 'Send reset link'}</button>
                <button className="btn-ghost member-secondary" type="button" onClick={() => switchMode('login')}>Back to log in</button>
              </form>
            )}

            {mode === 'confirm' && (
              <div className="member-form">
                <div className="member-field">
                  <label htmlFor="member-confirm-email">Email</label>
                  <input id="member-confirm-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <button className="btn-primary member-submit" type="button" disabled={!!busy} onClick={submitResend}>{busy === 'resend' ? 'Sending…' : 'Resend confirmation email'}</button>
                <button className="btn-ghost member-secondary" type="button" onClick={() => switchMode('login')}>I confirmed — log in</button>
              </div>
            )}

            {(mode === 'create' || mode === 'login') && googleEnabled && (
              <>
                <div className="member-divider"><span>or</span></div>
                <button className="member-google" type="button" disabled={!!busy} onClick={() => google('signin')}>
                  <span aria-hidden="true">G</span> Continue with Google
                </button>
              </>
            )}
            {(mode === 'create' || mode === 'login') && googleEnabled === false && (
              <p className="member-fineprint">Google sign-in is not enabled yet — email works now.</p>
            )}
          </>
        )}

        {(isGuest || isClaim || isRecovery) && (
          <button className="member-signout" type="button" disabled={!!busy} onClick={doSignOut}>
            {busy === 'signout' ? 'Signing out…' : 'Sign out'}
          </button>
        )}
        <p className="member-fineprint">Season Zero beta — catalog and prices are still growing, so some cards, backs, and prices may be missing. Catalog, scanning, collection, and packs are available after sign-in and username setup.</p>
        {blockedMessage && (
          <div className="member-blocked-overlay" role="presentation">
            <div className="member-blocked-popup" role="alertdialog" aria-modal="true" aria-label="Signup declined">
              <p>{blockedMessage}</p>
              <button className="btn-primary" type="button" onClick={() => setBlockedMessage('')}>Close</button>
            </div>
          </div>
        )}
        <p className="member-fineprint member-legal-links"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a> · <a href="/copyright">Copyright</a></p>
      </main>
    </div>
  )
}
