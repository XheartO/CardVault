import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  BETA_MEMBER_LIMIT, friendlyInviteError, needsInvite, validInviteCode,
} from '../src/inviteBeta.js'

const migration = readFileSync(
  new URL('../migrations/0026_invite_only_beta.sql', import.meta.url), 'utf8')
const gate = readFileSync(new URL('../src/MemberGate.jsx', import.meta.url), 'utf8')

test('invite field only appears when server enables invite-only and user is unadmitted', () => {
  assert.equal(needsInvite(null), false)
  assert.equal(needsInvite({ invite_only: false, admitted: false }), false)
  assert.equal(needsInvite({ invite_only: true, admitted: true }), false)
  assert.equal(needsInvite({ invite_only: true, admitted: false }), true)
})

test('invite code shape and friendly errors', () => {
  assert.equal(validInviteCode('im-' + 'a'.repeat(32)), true)
  assert.equal(validInviteCode('nope'), false)
  assert.equal(validInviteCode(''), false)
  assert.match(friendlyInviteError(new Error('invite_expired')), /expired/)
  assert.match(friendlyInviteError(new Error('invite_invalid')), /not valid/)
  assert.match(friendlyInviteError(new Error('beta_full')), /full/)
  assert.equal(BETA_MEMBER_LIMIT, 15)
})

test('migration installs capability disabled, grandfathers claimed, caps at 15', () => {
  assert.match(migration, /invite_only boolean not null default false/)
  assert.match(migration, /beta_member_limit integer not null default 15/)
  assert.match(migration, /update public\.profiles[\s\S]*where username is not null/)
  assert.match(migration, /code_hash   text not null unique/)
  assert.match(migration, /invite_expired/)
  assert.match(migration, /invite_required/)
  assert.match(migration, /revoke all on public\.beta_invites from public, anon, authenticated/)
  assert.match(migration, /grant execute on function public\.redeem_beta_invite\(text\) to authenticated/)
  assert.match(migration, /revoke all on function public\.create_beta_invite\(text, integer, timestamptz\)\s+from public, anon, authenticated/)
})

test('member gate wires invite redemption into username claim only', () => {
  assert.match(gate, /needsInvite\(inviteStatus\)/)
  assert.match(gate, /redeemBetaInvite/)
  assert.match(gate, /getBetaAdmissionStatus/)
})
