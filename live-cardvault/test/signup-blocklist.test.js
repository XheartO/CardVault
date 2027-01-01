import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { JOSEPH_CELIO_MESSAGE, signupBlocklistMatch } from '../src/signupBlocklist.js'
const gate = readFileSync(new URL('../src/MemberGate.jsx', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../migrations/0051_founder_signup_blocklist.sql', import.meta.url), 'utf8')

test('exact petty popup text', () => {
  assert.equal(JOSEPH_CELIO_MESSAGE, "Your returned Michael Jordan's 1990s hoops + MY Collx account ban = FUCK YOU !")
})
test('matches name username and email variants, not others', () => {
  assert.ok(signupBlocklistMatch({ name: 'Joseph Celio' }))
  assert.ok(signupBlocklistMatch({ username: 'joseph_celio' }))
  assert.ok(signupBlocklistMatch({ email: 'joseph.celio@example.com' }))
  assert.ok(signupBlocklistMatch({ email: 'josephcelio99@example.com' }))
  assert.equal(signupBlocklistMatch({ name: 'Joseph Smith', email: 'joe@example.com' }), null)
  assert.equal(signupBlocklistMatch({}), null)
})
test('gate declines before create secure and username claim with popup', () => {
  assert.match(gate, /blockedSignup\(\)/)
  assert.match(gate, /role="alertdialog"/)
  assert.match(gate, /blockedMessage/)
})
test('migration stages founder-only blocklist seeded Joseph Celio', () => {
  assert.match(migration, /founder_signup_blocklist/)
  assert.match(migration, /Joseph Celio/)
  assert.match(migration, /revoke all on table public\.founder_signup_blocklist from public, anon, authenticated/)
})
