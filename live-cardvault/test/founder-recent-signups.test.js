const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const migration = read('migrations/0053_founder_recent_signups.sql')
const rollback = read('migrations/0053_founder_recent_signups_rollback.sql')
const panel = read('src/FounderAdmin.jsx')
const supabase = read('src/supabase.js')

test('recent sign-ups RPC is Founder-locked and read-only', () => {
  assert.match(migration, /create or replace function public\.founder_admin_recent_signups/)
  assert.match(migration, /v_actor := public\.founder_admin_actor\(\)/)
  assert.match(migration, /from auth\.users u/)
  assert.match(migration, /left join public\.profiles p on p\.id = u\.id/)
  assert.match(migration, /order by u\.created_at desc/)
  assert.match(migration, /least\(greatest\(coalesce\(p_limit, 50\), 1\), 100\)/)
  assert.match(migration, /'unclaimed_secured'/)
  assert.match(migration, /'signups_24h'/)
  assert.match(migration, /revoke all on function public\.founder_admin_recent_signups\(integer\)\s+from public, anon/)
  assert.match(migration, /grant execute on function public\.founder_admin_recent_signups\(integer\)\s+to authenticated/)
})

test('admit-before-username is audited and refuses anonymous guests', () => {
  assert.match(migration, /create or replace function public\.founder_admin_set_signup_admission/)
  assert.match(migration, /anonymous guest sessions cannot be admitted/)
  assert.match(migration, /Travis Founder accounts keep beta admission/)
  assert.match(migration, /founder_admin_audit\(v_actor/)
  assert.match(migration, /'via', 'recent_signups'/)
  assert.match(rollback, /drop function if exists public\.founder_admin_recent_signups\(integer\)/)
  assert.match(rollback, /drop function if exists public\.founder_admin_set_signup_admission\(uuid, boolean, text\)/)
})

test('signup helpers hide anonymous guests and label unclaimed secured accounts', async () => {
  const { visibleSignups, signupStatusLabel, signupTitle } =
    await import('../src/founderAdmin.js')
  const rows = [
    { id: '1', email: 'trevor@example.com', is_anonymous: false, email_confirmed: true, username: null, beta_admitted: false },
    { id: '2', email: null, is_anonymous: true, email_confirmed: false, username: null, beta_admitted: false },
    { id: '3', email: 'a@example.com', is_anonymous: false, email_confirmed: true, username: 'someone', beta_admitted: true },
  ]
  assert.deepStrictEqual(visibleSignups(rows).map((r) => r.id), ['1', '3'])
  assert.deepStrictEqual(visibleSignups(rows, { hideAnonymous: false }).map((r) => r.id), ['1', '2', '3'])
  assert.strictEqual(signupTitle(rows[0]), 'trevor@example.com')
  assert.strictEqual(signupTitle(rows[2]), '@someone')
  assert.match(signupStatusLabel(rows[0]), /Email confirmed · No username yet · Not admitted/)
  assert.match(signupStatusLabel(rows[1]), /Anonymous guest session/)
})

test('Founder Admin panel wires recent sign-ups section', () => {
  assert.match(panel, /<h3>Recent sign-ups<\/h3>/)
  assert.match(panel, /founderAdminRecentSignups\(50\)/)
  assert.match(panel, /Hide anonymous guest sessions/)
  assert.match(panel, /Refresh sign-ups/)
  assert.match(panel, /founderAdminSetSignupAdmission\(s\.id, !s\.beta_admitted, reason\)/)
  assert.match(panel, /Grant admission works before a username is claimed/)
  assert.match(supabase, /rpcJson\('founder_admin_recent_signups'/)
  assert.match(supabase, /rpcJson\('founder_admin_set_signup_admission'/)
})
