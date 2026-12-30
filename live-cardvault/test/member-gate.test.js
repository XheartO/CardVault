import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MEMBER_GATE_STATES, deriveMemberGateState, friendlyMemberAuthError,
  isMemberState, passwordProblem, validEmail, validGateUsername,
} from '../src/memberGate.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const app = read('../src/App.jsx')
const gate = read('../src/MemberGate.jsx')
const supabase = read('../src/supabase.js')
const browse = read('../src/Browse.jsx')
const styles = read('../src/styles.css')

test('only a secured account with a username is a member', () => {
  assert.equal(deriveMemberGateState({ loading: true }), MEMBER_GATE_STATES.LOADING)
  assert.equal(deriveMemberGateState({}), MEMBER_GATE_STATES.SIGNED_OUT)
  assert.equal(deriveMemberGateState({ error: 'boom' }), MEMBER_GATE_STATES.ERROR)
  assert.equal(
    deriveMemberGateState({ user: { is_anonymous: true }, profile: { username: 'guest1' } }),
    MEMBER_GATE_STATES.SECURE_GUEST,
  )
  assert.equal(
    deriveMemberGateState({ user: { is_anonymous: false }, profile: {} }),
    MEMBER_GATE_STATES.CLAIM_USERNAME,
  )
  assert.equal(
    deriveMemberGateState({ user: { is_anonymous: false }, profile: { username: 'starboytravi' } }),
    MEMBER_GATE_STATES.MEMBER,
  )
  assert.equal(
    deriveMemberGateState({ user: { is_anonymous: false }, profile: { username: 'starboytravi' }, recovery: true }),
    MEMBER_GATE_STATES.RECOVERY,
  )
  assert.equal(isMemberState(MEMBER_GATE_STATES.MEMBER), true)
  assert.equal(isMemberState(MEMBER_GATE_STATES.SECURE_GUEST), false)
})

test('gate validation is plain and bounded', () => {
  assert.equal(validEmail('travis@example.com'), true)
  assert.equal(validEmail('not-an-email'), false)
  assert.match(passwordProblem('short'), /at least 8/)
  assert.equal(passwordProblem('long-enough'), '')
  assert.match(passwordProblem('x'.repeat(73)), /72/)
  assert.equal(validGateUsername('starboytravi'), true)
  assert.equal(validGateUsername('ab'), false)
  assert.equal(validGateUsername('has space'), false)
})

test('auth errors are friendly and never raw server payloads', () => {
  assert.match(friendlyMemberAuthError(new Error('Invalid login credentials')), /not correct/)
  assert.match(friendlyMemberAuthError(new Error('Email not confirmed')), /Confirm your email/)
  assert.match(friendlyMemberAuthError(new Error('User already registered')), /Log in instead/)
  assert.equal(
    friendlyMemberAuthError(new Error('{"code":400,"msg":"secret-ish payload"}')),
    'Something went wrong. Please try again.',
  )
})

test('app renders the gate before detail/catalog and starts no live poller signed out', () => {
  const gateAt = app.indexOf('<MemberGate')
  const detailAt = app.indexOf('if (detail)')
  assert.ok(gateAt > 0 && gateAt < detailAt)
  assert.match(app, /useCategories\(memberReady\)/)
  assert.match(app, /useLiveCatalog\(memberReady\)/)
  assert.match(browse, /if \(!liveEnabled \|\| polling/)
  assert.match(browse, /stopLivePoller\(\)/)
  assert.doesNotMatch(app, /startAuth|guest session/i)
})

test('anonymous auto-signup is gone; existing guests secure in place', () => {
  assert.doesNotMatch(supabase, /signInAnonymously|anonymous signup|createAnonymous/i)
  assert.match(supabase, /export function restoreSession/)
  assert.match(supabase, /member_required/)
  assert.match(supabase, /export async function secureGuestWithEmailPassword/)
  assert.match(gate, /Secure your guest account/)
  assert.match(gate, /will not merge/)
})

test('gate covers create, login, Google, forgot, confirm, claim, recovery, sign-out', () => {
  for (const text of [
    'Point, shoot, slabracadabra.', 'Members only', 'Create account', 'Log in',
    'Continue with Google', 'Forgot password', 'Confirm your email',
    'Claim your username', 'Set a new password', 'Sign out',
  ]) assert.match(gate, new RegExp(text.replace('.', '\\.')))
  assert.match(app, /member-settings-signout/)
  assert.match(styles, /\.member-gate\{[^}]*100dvh/)
  assert.match(styles, /\.member-field input[^{]*\{[^}]*min-height:48px/)
  assert.match(styles, /prefers-reduced-motion:reduce\)\{\s*\.member-gate/)
})
