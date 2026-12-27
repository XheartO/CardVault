const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
const migration = read('migrations/0042_risk_shadow.sql')
const rollback = read('migrations/0042_risk_shadow_rollback.sql')
const app = read('src/App.jsx')
const panel = read('src/FounderAdmin.jsx')
const supabase = read('src/supabase.js')
const risk = read('src/riskSignals.js')

test('scoring thresholds: allow/watch/verify/restrict/block', async () => {
  const { scoreRiskMatches } = await import('../src/riskSignals.js')
  assert.deepStrictEqual(scoreRiskMatches([]), { score: 0, wouldBeAction: 'allow' })
  assert.strictEqual(scoreRiskMatches(['install_id']).wouldBeAction, 'watch') // 30
  assert.strictEqual(scoreRiskMatches(['email', 'install_id']).wouldBeAction, 'verify') // 70
  assert.strictEqual(scoreRiskMatches(['phone', 'install_id']).wouldBeAction, 'block') // 100
  assert.strictEqual(scoreRiskMatches(['payout']).wouldBeAction, 'block') // 100
  assert.strictEqual(scoreRiskMatches(['device_id', 'install_id']).wouldBeAction, 'restrict') // 75
  assert.strictEqual(scoreRiskMatches(['device_token']).wouldBeAction, 'verify') // 60
})

test('mom rule: address + IP alone never restricts', async () => {
  const { scoreRiskMatches } = await import('../src/riskSignals.js')
  const r = scoreRiskMatches(['address', 'ip'])
  assert.strictEqual(r.wouldBeAction, 'allow')
  assert.ok(r.score < 30)
  // Even every weak signal together stays allow.
  assert.strictEqual(
    scoreRiskMatches(['address', 'ip', 'fingerprint']).wouldBeAction, 'allow')
})

test('founder/allowlist exemption forces allow but keeps score', async () => {
  const { scoreRiskMatches } = await import('../src/riskSignals.js')
  const r = scoreRiskMatches(['payout', 'phone'], true)
  assert.strictEqual(r.wouldBeAction, 'allow')
  assert.strictEqual(r.score, 170)
})

test('JS weights mirror SQL weights in 0042', async () => {
  const { RISK_SIGNAL_WEIGHTS } = await import('../src/riskSignals.js')
  for (const [type, weight] of Object.entries(RISK_SIGNAL_WEIGHTS)) {
    assert.match(migration, new RegExp(`when '${type}' then ${weight}`))
  }
  assert.match(migration, /least\(v_score, 29\)/) // mom rule cap
  assert.match(migration, /v_score >= 90/)
  assert.match(migration, /v_score >= 30/)
})

test('migration is shadow-only: no enforcement writes', () => {
  assert.doesNotMatch(migration, /update public\.profiles/i)
  assert.doesNotMatch(migration, /moderation_status\s*=/i)
  assert.doesNotMatch(migration, /delete from public\.(listings|profiles)/i)
  assert.match(migration, /SHADOW ONLY/)
  assert.match(migration, /insert into public\.risk_observations/)
})

test('risk tables are deny-all and never granted to anon', () => {
  for (const table of [
    'risk_config', 'risk_signals', 'account_risk_signals',
    'risk_observations', 'risk_allowlist',
  ]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`))
    assert.match(migration, new RegExp(
      `revoke all on table public\\.${table} from public, anon, authenticated`))
  }
  assert.doesNotMatch(migration, /grant .* to anon/)
  assert.doesNotMatch(migration, /create policy/i)
})

test('signals hashed with server pepper; raw values never stored', () => {
  assert.match(migration, /hmac\(p_type/)
  assert.match(migration, /gen_random_bytes\(32\)/)
  assert.match(migration, /signal_hash text not null/)
  assert.doesNotMatch(migration, /^\s+(raw_value|email|ip_address|install_id) text/m)
  // Email + IP derived server-side, not client-reported.
  assert.match(migration, /risk_normalize_email\(u\.email\)/)
  assert.match(migration, /x-forwarded-for/)
})

test('RPCs: authenticated record, founder-only overview, no score leak', () => {
  assert.match(migration, /function public\.record_risk_signals/)
  assert.match(migration, /function public\.founder_risk_shadow_overview/)
  assert.match(migration, /v_actor := public\.founder_admin_actor\(\)/)
  assert.match(migration, /grant execute on function public\.record_risk_signals\(text, text, text\) to authenticated/)
  assert.match(migration, /revoke all on function public\.record_risk_signals\(text, text, text\) from public, anon/)
  // Client only ever gets {ok:true}.
  assert.ok((migration.match(/jsonb_build_object\('ok', true\)/g) || []).length >= 3)
  assert.doesNotMatch(migration, /jsonb_build_object\('ok', true, 'score'/)
})

test('client report is fire-and-forget and light-fingerprint only', async () => {
  const { reportRiskSignals, buildFingerprint, getInstallId } =
    await import('../src/riskSignals.js')
  assert.strictEqual(await reportRiskSignals(async () => { throw new Error('down') }), false)
  assert.strictEqual(await reportRiskSignals(null), false)
  let sent = null
  const store = new Map()
  const fakeStorage = {
    getItem: (k) => store.get(k) || null,
    setItem: (k, v) => store.set(k, v),
  }
  const id1 = getInstallId(fakeStorage)
  assert.strictEqual(getInstallId(fakeStorage), id1) // stable per install
  const fp = buildFingerprint({
    navigator: { userAgent: 'UA', language: 'en-US', hardwareConcurrency: 8, maxTouchPoints: 5 },
    screen: { width: 390, height: 844, colorDepth: 24 },
    timeZone: 'America/Phoenix',
  })
  assert.match(fp, /America\/Phoenix/)
  assert.doesNotMatch(risk, /createElement\(.canvas|AudioContext|getContext\(/)
  assert.match(app, /reportRiskSignals\(recordRiskSignals, 'session'\)/)
  assert.match(supabase, /rpcJson\('record_risk_signals'/)
})

test('Founder Admin shows Risk (shadow) section, labeled no-enforcement', () => {
  assert.match(panel, /Risk \(shadow\)/)
  assert.match(panel, /Nothing is enforced/)
  assert.match(panel, /founderRiskShadowOverview/)
  assert.match(supabase, /founder_risk_shadow_overview/)
})

test('rollback drops everything 0042 created', () => {
  for (const name of [
    'founder_risk_shadow_overview', 'record_risk_signals', 'risk_observations',
    'account_risk_signals', 'risk_signals', 'risk_allowlist', 'risk_config',
  ]) {
    assert.match(rollback, new RegExp(`drop (function|table) if exists public\\.${name}`))
  }
})
