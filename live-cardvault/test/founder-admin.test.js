const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const migration = read('migrations/0038_founder_admin.sql')
const rollback = read('migrations/0038_founder_admin_rollback.sql')
const app = read('src/App.jsx')
const panel = read('src/FounderAdmin.jsx')
const supabase = read('src/supabase.js')
const plans = read('src/SubscriptionPlans.jsx')
const marketplace = read('src/MarketplaceView.jsx')
const css = read('src/styles.css')

test('Founder admin UI helper only recognizes Travis Founder accounts', async () => {
  const { isFounderAdminProfile, entitlementLabel, tierRank } =
    await import('../src/founderAdmin.js')
  assert.strictEqual(isFounderAdminProfile({ username: 'starboytravi', is_founder: true }), true)
  assert.strictEqual(isFounderAdminProfile({ username: 'XHEARTO', is_founder: true }), true)
  assert.strictEqual(isFounderAdminProfile({ username: 'starboytravi', is_founder: false }), false)
  assert.strictEqual(isFounderAdminProfile({ username: 'someoneelse', is_founder: true }), false)
  assert.strictEqual(
    entitlementLabel({ tier: 'dealer', source: 'founder_comp', permanent: true }),
    'Dealer · Founder comp · permanent',
  )
  assert.ok(tierRank('dealer') > tierRank('pro'))
  assert.ok(tierRank('pro') > tierRank('free'))
})

test('server actor check locks admin RPCs to secured Travis Founder accounts', () => {
  assert.match(migration, /create or replace function public\.founder_admin_actor\(\)/)
  assert.match(migration, /lower\(coalesce\(v_actor\.username, ''\)\) not in \('starboytravi', 'xhearto'\)/)
  assert.match(migration, /not coalesce\(v_actor\.is_founder, false\)/)
  assert.match(migration, /coalesce\(u\.is_anonymous, false\) = false/)
  assert.match(migration, /u\.email_confirmed_at is not null/)
  assert.match(migration, /raise exception 'founder_admin_required' using errcode = '42501'/)
  for (const fn of [
    'founder_admin_overview', 'founder_admin_search_users',
    'founder_admin_set_badge', 'founder_admin_set_beta_admission',
    'founder_admin_set_premium', 'founder_admin_set_moderation',
    'founder_admin_set_limits', 'founder_admin_moderate_listing',
    'founder_admin_resolve_report',
  ]) {
    assert.match(migration, new RegExp(`function public\\.${fn}`))
  }
  assert.ok((migration.match(/founder_admin_actor\(\)/g) || []).length >= 10)
})

test('permanent premium comps are separate from paid subscriptions', () => {
  assert.match(migration, /create table if not exists public\.premium_entitlements/)
  assert.match(migration, /source text not null check \(source in \('founder_comp', 'paid'\)\)/)
  assert.match(migration, /check \(source <> 'founder_comp' or expires_at is null\)/)
  assert.match(migration, /premium_entitlements_one_active_comp/)
  assert.match(migration, /revoke all on table public\.premium_entitlements from public, anon, authenticated/)
  assert.match(migration, /create or replace function public\.get_my_entitlement\(\)/)
  assert.match(migration, /'dealer', 'founder_comp', 'active', now\(\), null/)
  assert.match(migration, /Travis Founder accounts keep permanent Dealer/)
  assert.match(plans, /getMyEntitlement/)
  assert.match(plans, /No subscription or payment is required for this grant/)
})

test('badges, admission, moderation, limits, reports and featuring are audited', () => {
  assert.match(migration, /create table if not exists public\.admin_audit_log/)
  assert.match(migration, /revoke all on table public\.admin_audit_log from public, anon, authenticated/)
  assert.match(migration, /founder_admin_reason/)
  assert.ok((migration.match(/founder_admin_audit\(v_actor/g) || []).length >= 7)
  assert.match(migration, /badge must be og or beta; Founder is locked to Travis/)
  assert.match(migration, /beta_admission_grant/)
  assert.match(migration, /account_moderation/)
  assert.match(migration, /marketplace access is restricted for this account/)
  assert.match(migration, /beta member limit cannot be below admitted members/)
  assert.match(migration, /listing_' \|\| v_action/)
  assert.match(migration, /report_resolve/)
  assert.match(migration, /featured_at is not null/)
  assert.match(migration, /p_sort = 'featured'/)
})

test('client guards preserve privileged profile fields', () => {
  assert.match(migration, /current_setting\('app\.founder_admin', true\)/)
  assert.match(migration, /new\.moderation_status := old\.moderation_status/)
  assert.match(migration, /new\.is_founder := old\.is_founder/)
  assert.match(migration, /new\.beta_admitted_at := old\.beta_admitted_at/)
  assert.match(migration, /revoke all on function public\.founder_admin_actor\(\) from public, anon, authenticated/)
  assert.match(migration, /grant execute on function public\.founder_admin_overview\(\) to authenticated/)
})

test('Preview UI wires Founder Admin, entitlement and featured listings', () => {
  assert.match(app, /import FounderAdmin from '.\/FounderAdmin\.jsx'/)
  assert.match(app, /isFounderAdminProfile\(myProfile\)/)
  assert.match(app, /\['founder-admin', 'crown', 'Founder Admin', 'Founder'\]/)
  assert.match(panel, /Locked server-side to @starboytravi and/)
  assert.match(panel, /Comp Dealer forever/)
  assert.match(panel, /Audit log/)
  assert.match(supabase, /founder_admin_set_premium/)
  assert.match(marketplace, /value="featured">Featured first/)
  assert.match(marketplace, /listing\.featured/)
  assert.match(css, /\.founder-admin-counts/)
})

test('rollback restores prior functions and drops admin state', () => {
  assert.match(rollback, /drop function if exists public\.founder_admin_overview\(\)/)
  assert.match(rollback, /create or replace function public\.guard_founding_og\(\)/)
  assert.match(rollback, /create or replace function public\.marketplace_require_member\(\)/)
  assert.match(rollback, /drop table if exists public\.admin_audit_log/)
  assert.match(rollback, /drop table if exists public\.premium_entitlements/)
})
