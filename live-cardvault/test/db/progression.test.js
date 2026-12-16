// Progression tests against a REAL Postgres (no mocks), running on the REAL
// seed (migrations/2026-12-11-progression-seed.sql), so they check the product's
// actual numbers: check-in 10 (cap 1), scan 8 (cap 3), new card 10 (cap 4),
// streak milestones 3/7/14/30 = 15/30/60/125, 10 ranks, 24 badges.
//   PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres npm run test:db
// Without a reachable server these are skipped, not failed.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const read = (p) => readFileSync(join(here, p), 'utf8')
const DB = `cv_prog_test_${process.pid}`
const env = { ...process.env, PGDATABASE: 'postgres' }

function run(args, input, db = DB) {
  const r = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db, ...args], { env, input, encoding: 'utf8' })
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }
}
const available = spawnSync('psql', ['-X', '-At', '-d', 'postgres', '-c', 'select 1'], { env, encoding: 'utf8' }).status === 0
const T = { skip: available ? false : 'no Postgres reachable (set PGHOST/PGPORT/PGUSER)' }

const prelude = (role, uid) => role ? `set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);` : ''
function q(sql, { role, uid } = {}) {
  const r = run(['-c', `${prelude(role, uid)} ${sql}`])
  if (!r.ok) throw new Error(r.err)
  return r.out.split('\n').pop()
}
function qErr(sql, opts = {}) {
  const r = run(['-c', `${prelude(opts.role, opts.uid)} ${sql}`])
  assert.equal(r.ok, false, `expected an error from: ${sql}`)
  return r.err
}
const asUser = (uid) => ({ role: 'authenticated', uid })
const tzArg = (tz) => (tz === undefined ? 'null' : `'${tz}'`)
const sync = (uid, tz) => JSON.parse(q(`select public.progress_sync(${tzArg(tz)})`, asUser(uid)))
const mine = (uid) => JSON.parse(q('select public.get_my_progress()', asUser(uid)))
const setNow = (iso) => q(`delete from test_clock; ${iso ? `insert into test_clock values ('${iso}')` : 'select 1'}`)
// Phoenix local time (UTC-7, no DST): December day n at hour h
const day = (n, h = 12) => `2026-12-${String(n).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00-07:00`
const LAUNCH = day(1, 0)

let n = 0
const uuid = () => { n++; return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` }
function newUser({ anon = true } = {}) { const id = uuid(); q(`insert into auth.users (id, is_anonymous) values ('${id}', ${anon})`); return id }
function newCard({ complete = true } = {}) {
  const id = uuid()
  q(`insert into cards (id, name, set_id, card_number) values ('${id}', 'c${n}', ${complete ? `'${uuid()}'` : 'null'}, ${complete ? `'${n}'` : 'null'})`)
  return id
}
// scans are written by the worker (superuser here), never by the user
function scan(uid, card, { status = 'done', verified = true, auto = false, at = day(1) } = {}) {
  const cand = auto ? `'{"auto_accept": true}'::jsonb` : 'null'
  return q(`insert into scan_sessions (user_id, status, identified_card_id, ocr_verified, candidates, created_at, completed_at)
            values ('${uid}', '${status}', ${status === 'failed' ? 'null' : `'${card}'`}, ${verified}, ${cand}, '${at}', '${at}') returning id`)
}
const addItem = (uid, card, at = day(1)) => q(`insert into collection_items (user_id, card_id, created_at) values ('${uid}', '${card}', '${at}') returning id`)
const grantXp = (uid, key, track, xp) => q(`insert into progression_events (user_id,event_key,event_type,track,xp,occurred_on) values ('${uid}','${key}','daily_check_in','${track}',${xp},'2026-12-01')`)
const badge = (s, code) => s.badges.find((b) => b.code === code)

before(() => {
  if (!available) return
  spawnSync('createdb', [DB], { env })
  for (const f of ['supabase_stub.sql', '../../migrations/2026-12-11-progression.sql', '../../migrations/2026-12-11-progression-seed.sql', 'clock_override.sql']) {
    const r = run(['-f', join(here, f)])
    if (!r.ok) throw new Error(`${f}: ${r.err}`)
  }
})
after(() => { if (available) spawnSync('dropdb', ['--if-exists', DB], { env }) })

// launched = true puts the launch moment at LAUNCH (before all test activity)
function reset({ launched = true } = {}) {
  q(`truncate progression_events, progression_days, user_achievements, user_flair, user_timezones, collection_items, scan_sessions, cards, test_clock restart identity cascade;
     delete from auth.users;
     update progression_settings set launched_at = ${launched ? `'${LAUNCH}'` : 'null'};`)
}

// ---------------------------------------------------------------- seed ---
test('seed matches the final configuration exactly and invents nothing', T, () => {
  const rules = JSON.parse(q(`select jsonb_object_agg(event_type, jsonb_build_array(track, xp, daily_cap)) from progression_rules`))
  assert.deepEqual(rules, { daily_check_in: ['daily', 10, 1], scan_identified: ['daily', 8, 3], card_added_new: ['collection', 10, 4] })
  assert.equal(q(`select string_agg(days || ':' || xp, ',' order by days) from progression_streak_milestones`), '3:15,7:30,14:60,30:125')
  assert.equal(q(`select string_agg(rank_no || ':' || name || ':' || min_xp, ',' order by rank_no) from progression_ranks`),
    '1:Card Cadet:0,2:Binder Builder:200,3:Pack Pioneer:500,4:Slab Specialist:1000,5:Rookie Royalty:1800,6:Grading Guardian:2900,7:Hobby Headliner:4300,8:Collection Champion:6100,9:Vault Vanguard:8300,10:Hobby Hall-of-Famer:11000')
  assert.equal(q(`select count(*) from progression_achievements`), '24')
  assert.equal(q(`select count(*) from progression_achievements where bonus_xp <> 0`), '0')
  assert.equal(q(`select count(*) from progression_achievements where flair is not null`) + q(`select count(*) from progression_ranks where flair is not null`), '00')
  assert.equal(q(`select default_timezone from progression_settings`), 'America/Phoenix')
})

// -------------------------------------------------------------- launch ---
test('10. before activation nothing is recorded or earned', T, () => {
  reset({ launched: false }); const u = newUser(); setNow(day(1))
  addItem(u, newCard()); scan(u, newCard())
  const s = sync(u)
  assert.equal(s.ready, false); assert.equal(s.total_xp, 0); assert.equal(s.launched_at, null)
  assert.equal(q(`select count(*) from progression_days`), '0')
  assert.equal(q(`select count(*) from progression_events`), '0')
})

test('10. activation records the server time once and cannot be moved or called by clients', T, () => {
  reset({ launched: false }); const u = newUser()
  setNow(day(3, 9)); const first = q('select public.activate_progression()')
  setNow(day(20)); const again = q('select public.activate_progression()')
  assert.equal(first, again)
  assert.equal(new Date(q('select launched_at from progression_settings')).toISOString(), new Date(day(3, 9)).toISOString())
  assert.match(qErr('select public.activate_progression()', asUser(u)), /permission denied/)
  assert.match(qErr(`update progression_settings set launched_at = '2020-01-01'`, asUser(u)), /permission denied/)
})

test('10. existing activity never qualifies: scans, cards, badges and streaks start at launch', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  scan(u, newCard(), { at: '2026-11-20T12:00:00-07:00' })
  addItem(u, newCard(), '2026-11-20T12:00:00-07:00')
  let s = sync(u)
  assert.equal(s.total_xp, 10)                          // check-in only
  assert.equal(badge(s, 'first_find').unlocked, false)  // a pre-launch card does not count toward badges
  assert.equal(badge(s, 'first_scan').unlocked, false)
  addItem(u, newCard(), day(2, 13)); scan(u, newCard(), { at: day(2, 13) })
  setNow(day(2, 14)); s = sync(u)
  assert.equal(s.total_xp, 10 + 10 + 8)
  assert.equal(badge(s, 'first_find').unlocked, true)
  assert.equal(badge(s, 'first_scan').unlocked, true)
})

test('10. activity just before the activation moment does not count, just after does', T, () => {
  reset({ launched: false }); const u = newUser()
  setNow(day(3, 9)); q('select public.activate_progression()')
  addItem(u, newCard(), day(3, 8)); addItem(u, newCard(), day(3, 10))
  setNow(day(3, 11)); assert.equal(sync(u).total_xp, 10 + 10)
})

// ------------------------------------------------------------ check-in ---
test('check-in: 10 Daily XP, once per local day, idempotent', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  let s = sync(u)
  assert.equal(s.total_xp, 10); assert.equal(s.daily_xp, 10); assert.equal(s.collection_xp, 0)
  assert.equal(sync(u).total_xp, 10); assert.equal(sync(u).xp_awarded, 0)
  setNow(day(3)); assert.equal(sync(u).total_xp, 20)
})

// --------------------------------------- 5/9. caps, attribution, maximum ---
test('9. maximum in one day is exactly 34 Daily and 40 Collection; extra activity earns nothing', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  for (let i = 0; i < 5; i++) scan(u, newCard(), { at: day(2, 10 + i) })
  for (let i = 0; i < 6; i++) addItem(u, newCard(), day(2, 10 + i))
  setNow(day(2, 18))
  const s = sync(u)
  assert.equal(s.today.daily_xp, 34)          // 10 check-in + 3 scans x 8
  assert.equal(s.today.collection_xp, 40)     // 4 cards x 10
  assert.equal(s.total_xp, 74)
  assert.equal(sync(u).total_xp, 74)
})

test('9. scan XP is Daily-track and card XP is Collection-track', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  scan(u, newCard(), { at: day(2, 10) })
  let s = sync(u); assert.equal(s.daily_xp, 18); assert.equal(s.collection_xp, 0)
  addItem(u, newCard(), day(2, 11)); setNow(day(2, 12)); s = sync(u)
  assert.equal(s.daily_xp, 18); assert.equal(s.collection_xp, 10); assert.equal(s.total_xp, 28)
})

// ----------------------------------------------------- 2. duplicate scans ---
test('2. failed, pending and unverified scans never award; verified and auto-accepted do', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  scan(u, newCard(), { status: 'failed', at: day(2, 9) })
  scan(u, newCard(), { status: 'pending', at: day(2, 9) })
  scan(u, newCard(), { verified: false, at: day(2, 9) })
  assert.equal(sync(u).total_xp, 10)
  scan(u, newCard(), { at: day(2, 10) }); setNow(day(2, 11)); assert.equal(sync(u).total_xp, 18)
  scan(u, newCard(), { verified: false, auto: true, at: day(2, 12) }); setNow(day(2, 13)); assert.equal(sync(u).total_xp, 26)
})

test('2. the same card scanned repeatedly in one day awards once; the next day awards again', T, () => {
  reset(); const u = newUser(); const c = newCard(); setNow(day(2))
  scan(u, c, { at: day(2, 9) }); scan(u, c, { at: day(2, 10) }); scan(u, c, { at: day(2, 11) })
  setNow(day(2, 12)); assert.equal(sync(u).total_xp, 10 + 8)
  scan(u, c, { at: day(3, 9) }); setNow(day(3, 10)); assert.equal(sync(u).total_xp, 10 + 8 + 10 + 8)
})

test('2. a deleted scan session cannot be farmed: the ledger remembers it', T, () => {
  reset(); const u = newUser(); const c = newCard(); setNow(day(2))
  const id = scan(u, c, { at: day(2, 9) }); setNow(day(2, 10)); sync(u)
  q(`delete from scan_sessions where id='${id}'`, asUser(u))
  scan(u, c, { at: day(2, 11) }); setNow(day(2, 12))
  assert.equal(sync(u).total_xp, 18)
})

// ------------------------------------------------ 3. duplicate collection ---
test('3. a card awards once ever: quantity edits, delete + re-add and second copies do not re-award', T, () => {
  reset(); const u = newUser(); const c = newCard(); setNow(day(2))
  const id = addItem(u, c, day(2, 9)); setNow(day(2, 10))
  assert.equal(sync(u).total_xp, 20)
  q(`update collection_items set quantity = 5 where id='${id}'`, asUser(u))
  q(`delete from collection_items where id='${id}'`, asUser(u))
  addItem(u, c, day(2, 11)); addItem(u, c, day(2, 12)); setNow(day(2, 13))
  assert.equal(sync(u).total_xp, 20)
  setNow(day(5)); addItem(u, c, day(5, 9)); setNow(day(5, 10))
  assert.equal(sync(u).total_xp, 30)   // only the day-5 check-in; the card never pays again
})

test('3. catalog entries without a set or card number do not award', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  addItem(u, newCard({ complete: false }), day(2, 9)); setNow(day(2, 10))
  assert.equal(sync(u).total_xp, 10)
})

// ------------------------------------------------ 1. caps across time zones ---
test('1. caps reset at the user\'s local midnight (Phoenix)', T, () => {
  reset(); const u = newUser()
  for (let i = 0; i < 5; i++) scan(u, newCard(), { at: day(2, 22) })
  setNow(day(2, 23)); assert.equal(sync(u).total_xp, 10 + 3 * 8)
  for (let i = 0; i < 5; i++) scan(u, newCard(), { at: day(3, 0) })   // local 00:00, the next day
  setNow(day(3, 1)); assert.equal(sync(u).total_xp, 10 + 24 + 10 + 24)
})

test('1. the same instants fall on different days in different zones (Auckland vs Phoenix)', T, () => {
  reset(); const a = newUser(), p = newUser()
  const t1 = '2026-12-02T10:30:00Z', t2 = '2026-12-02T11:30:00Z'   // Auckland 23:30 Dec 2 and 00:30 Dec 3; Phoenix 03:30 and 04:30 Dec 2
  for (const [u, tz] of [[a, 'Pacific/Auckland'], [p, 'America/Phoenix']]) {
    for (let i = 0; i < 3; i++) scan(u, newCard(), { at: t1 })
    for (let i = 0; i < 3; i++) scan(u, newCard(), { at: t2 })
    setNow(t1); sync(u, tz); setNow(t2); sync(u, tz)
  }
  assert.equal(mine(a).total_xp, 2 * 10 + 6 * 8)     // two local days: two check-ins, two scan caps
  assert.equal(mine(p).total_xp, 10 + 3 * 8)         // one local day: one check-in, one scan cap
  assert.equal(mine(a).streak.current, 2)
  assert.equal(mine(a).timezone, 'Pacific/Auckland')
})

test('1. time zones are IANA names only; invalid or offset values are ignored; changes are limited to once per 7 days', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  for (const bad of ['Not/AZone', '+05:00', 'UTC+5', '']) { sync(u, bad); assert.equal(mine(u).timezone, 'America/Phoenix', bad) }
  sync(u, 'America/Los_Angeles'); assert.equal(mine(u).timezone, 'America/Los_Angeles')
  setNow(day(4)); sync(u, 'Asia/Tokyo'); assert.equal(mine(u).timezone, 'America/Los_Angeles')   // too soon
  setNow(day(10)); sync(u, 'Asia/Tokyo'); assert.equal(mine(u).timezone, 'Asia/Tokyo')
  assert.match(qErr(`insert into user_timezones (user_id, tz) values ('${uuid()}', 'UTC')`, asUser(u)), /permission denied/)
})

// -------------------------------------------------------- 4/5. streaks ---
test('4. streak: consecutive days build it, a missed day resets it, longest is kept separately', T, () => {
  reset(); const u = newUser()
  for (const d of [2, 3, 4]) { setNow(day(d)); sync(u) }
  assert.equal(mine(u).streak.current, 3)
  setNow(day(7)); const s = sync(u)          // days 5 and 6 missed
  assert.equal(s.streak.current, 1); assert.equal(s.streak.longest, 3)
})

test('4/5. milestones pay once per run and again on a new run: 3->15, 7->30, 14->60, 30->125', T, () => {
  reset(); const u = newUser()
  let expected = 0
  for (let d = 1; d <= 30; d++) {
    setNow(day(d)); sync(u); expected += 10
    if ([3, 7, 14, 30].includes(d)) expected += { 3: 15, 7: 30, 14: 60, 30: 125 }[d]
  }
  assert.equal(mine(u).total_xp, expected)
  assert.equal(mine(u).daily_xp, expected)              // milestones are Daily-track
  setNow(day(30, 18)); assert.equal(sync(u).total_xp, expected)   // re-syncing never repays
  // break the streak, build a new run: the 3-day milestone pays again
  const u2 = newUser()
  for (const d of [1, 2, 3]) { setNow(day(d)); sync(u2) }
  const a = mine(u2).total_xp
  for (const d of [8, 9, 10]) { setNow(day(d)); sync(u2) }
  assert.equal(mine(u2).total_xp, a + 30 + 15)
})

// ----------------------------------------------------------- 6. ranks ---
test('6. rank comes from combined XP across both tracks, thresholds exact, never decreases', T, () => {
  reset(); const u = newUser(); setNow(day(2)); sync(u)                // 10 XP
  grantXp(u, 'g1', 'daily', 100); grantXp(u, 'g2', 'collection', 89)  // 199
  let s = mine(u); assert.equal(s.total_xp, 199); assert.equal(s.rank.name, 'Card Cadet'); assert.equal(s.next_rank.name, 'Binder Builder')
  grantXp(u, 'g3', 'collection', 1)                                   // 200
  s = mine(u); assert.equal(s.rank.rank_no, 2); assert.equal(s.rank.name, 'Binder Builder')
  grantXp(u, 'g4', 'daily', 10800)                                    // 11000
  s = mine(u); assert.equal(s.rank.rank_no, 10); assert.equal(s.rank.name, 'Hobby Hall-of-Famer'); assert.equal(s.next_rank, null)
  addItem(u, newCard(), day(2, 9)); sync(u)
  q(`delete from collection_items`, asUser(u))
  assert.equal(mine(u).rank.rank_no, 10)                              // deleting activity never lowers it
  assert.equal(s.ladder.length, 10)
})

// ---------------------------------------------------------- 7. badges ---
test('7. badges unlock at their thresholds, once, with progress on locked ones and no bonus XP', T, () => {
  reset(); const u = newUser(); setNow(day(2))
  for (let i = 0; i < 12; i++) addItem(u, newCard(), day(2, 9))
  setNow(day(2, 10)); const s = sync(u)
  assert.equal(badge(s, 'first_find').unlocked, true)
  assert.equal(badge(s, 'binder_beginnings').unlocked, true)          // 10 cards, uncapped by the 4/day XP cap
  assert.equal(badge(s, 'binder_builder').unlocked, false)
  assert.equal(badge(s, 'binder_builder').progress, 12); assert.equal(badge(s, 'binder_builder').threshold, 25)
  assert.equal(badge(s, 'daily_devotee').unlocked, true)
  assert.equal(s.total_xp, 10 + 40)                                   // badges add no XP
  assert.deepEqual(sync(u).new_achievements.map((b) => b.code).sort(), ['binder_beginnings', 'daily_devotee', 'first_find'])
})

test('7. unlock notifications persist until acknowledged; unlocked badges persist forever', T, () => {
  reset(); const u = newUser(); setNow(day(2)); addItem(u, newCard(), day(2, 9)); setNow(day(2, 10))
  assert.equal(sync(u).new_achievements.length, 2)
  assert.equal(sync(u).new_achievements.length, 2)        // not lost if the first response was dropped
  const acked = JSON.parse(q('select public.ack_achievements()', asUser(u)))
  assert.equal(badge(acked, 'first_find').seen, true)
  assert.equal(sync(u).new_achievements.length, 0)
  q(`delete from collection_items`, asUser(u)); setNow(day(3)); const s = sync(u)
  assert.equal(badge(s, 'first_find').unlocked, true)     // permanent
  assert.equal(s.new_achievements.length, 0)
})

test('7. streak, check-in-day and total-XP badges', T, () => {
  reset(); const u = newUser()
  for (const d of [2, 3, 4]) { setNow(day(d)); sync(u) }
  const s = mine(u)
  assert.equal(badge(s, 'streak_starter').unlocked, true)
  assert.equal(badge(s, 'streak_seeker').unlocked, false); assert.equal(badge(s, 'streak_seeker').progress, 3)
  assert.equal(badge(s, 'week_warrior').progress, 3)
  grantXp(u, 'big', 'daily', 480); setNow(day(5)); const s2 = sync(u)
  assert.equal(badge(s2, 'xp_rising').unlocked, true)     // 30 + 10 + 480 >= 500
  assert.equal(badge(s2, 'xp_elite').unlocked, false)
})

test('7. cards-identified badges count distinct verified scans after launch', T, () => {
  reset(); const u = newUser(); setNow(day(2)); const c = newCard()
  scan(u, c, { at: day(2, 9) }); scan(u, c, { at: day(3, 9) })
  for (let i = 0; i < 9; i++) scan(u, newCard(), { at: day(2, 10) })
  setNow(day(3, 10)); const s = sync(u)
  assert.equal(badge(s, 'first_scan').unlocked, true)
  assert.equal(badge(s, 'scan_scout').unlocked, true)     // 10 distinct cards
})

// -------------------------------------------- 8. server-side enforcement ---
test('8. clients cannot write progress tables, config, time zones or settings', T, () => {
  reset(); const u = newUser()
  for (const sql of [
    `insert into progression_events (user_id,event_key,event_type,track,xp,occurred_on) values ('${u}','h','daily_check_in','daily',9999,'2026-12-01')`,
    `update progression_events set xp = 9999`, `delete from progression_events`,
    `insert into progression_days (user_id, day) values ('${u}','2026-12-01')`,
    `insert into user_achievements (user_id, code) values ('${u}','first_find')`,
    `update user_achievements set seen_at = now()`,
    `insert into user_flair (user_id, flair_code) values ('${u}','rank:10')`,
    `insert into progression_rules (event_type,track,xp) values ('daily_check_in','daily',9999)`,
    `update progression_rules set xp = 9999`, `update progression_ranks set min_xp = 0`,
    `update progression_streak_milestones set xp = 9999`, `update progression_achievements set bonus_xp = 9999`,
    `update progression_settings set default_timezone = 'UTC'`,
  ]) assert.match(qErr(sql, asUser(u)), /permission denied|violates row-level/, sql)
})

test('8. clients cannot fake a finished scan (the XP source)', T, () => {
  reset(); const u = newUser(); const c = newCard()
  assert.match(qErr(`insert into scan_sessions (user_id, status, identified_card_id, ocr_verified) values ('${u}','done','${c}',true)`, asUser(u)), /row-level/)
  const id = scan(u, c, { status: 'pending', verified: false })
  assert.match(qErr(`update scan_sessions set status='done', ocr_verified=true where id='${id}'`, asUser(u)), /permission denied/)
})

test('8. the client cannot choose the day: a back-dated clock or time zone trick pays nothing extra', T, () => {
  reset(); const u = newUser(); setNow(day(2)); sync(u, 'America/Phoenix')
  assert.equal(sync(u, 'Pacific/Kiritimati').total_xp, 10)     // +14h zone, but the change is refused and the day is the same
  assert.equal(mine(u).total_xp, 10)
})

test('8. logged-out (anon) role cannot call any progression function; helpers are internal', T, () => {
  reset()
  for (const f of ['progress_sync(null)', 'get_my_progress()', 'ack_achievements()', "set_flair('rank:1')", `get_public_progress('${uuid()}')`, 'activate_progression()']) {
    assert.match(qErr(`select public.${f}`, { role: 'anon' }), /permission denied/, f)
  }
  assert.match(qErr(`select public._progress_summary('${uuid()}')`, asUser(uuid())), /permission denied/)
})

test('8. two syncs at the exact same time never double-award', T, async () => {
  reset(); const u = newUser(); setNow(day(2))
  for (let i = 0; i < 2; i++) addItem(u, newCard(), day(2, 9))
  setNow(day(2, 10))
  const one = () => new Promise((resolve) => {
    const p = spawn('psql', ['-X', '-q', '-At', '-d', DB, '-c', `${prelude('authenticated', u)} select public.progress_sync(null)`], { env })
    p.on('close', resolve)
  })
  await Promise.all([one(), one(), one(), one()])
  assert.equal(q(`select count(*) from progression_events where user_id='${u}'`), '3')   // check-in + 2 cards
  assert.equal(mine(u).total_xp, 30)
})

// ---------------------------------------------- isolation, guests, flair ---
test('users only see their own progress rows; public progress shows rank, flair and badges only', T, () => {
  reset(); const a = newUser(), b = newUser(); setNow(day(2))
  addItem(a, newCard(), day(2, 9)); setNow(day(2, 10)); sync(a); sync(b, 'America/Phoenix')
  for (const t of ['progression_events', 'progression_days', 'user_achievements', 'user_flair', 'user_timezones']) {
    assert.equal(q(`select count(*) from ${t} where user_id='${a}'`, asUser(b)), '0', t)
  }
  assert.ok(Number(q(`select count(*) from progression_events where user_id='${a}'`, asUser(a))) > 0)
  const pub = JSON.parse(q(`select public.get_public_progress('${a}')`, asUser(b)))
  assert.deepEqual(Object.keys(pub).sort(), ['badges', 'flair', 'rank'])
  assert.ok(pub.badges.map((x) => x.code).includes('first_find'))
})

test('guest accounts earn XP; linking keeps the same user_id and all progress', T, () => {
  reset(); const g = newUser({ anon: true }); setNow(day(2))
  addItem(g, newCard(), day(2, 9)); setNow(day(2, 10)); const before = sync(g)
  assert.ok(before.total_xp > 0)
  q(`update auth.users set is_anonymous = false, email = 'a@b.test' where id='${g}'`)   // what linking does
  setNow(day(2, 20)); const after = sync(g)
  assert.equal(after.total_xp, before.total_xp); assert.equal(after.xp_awarded, 0)
  assert.equal(after.badges.filter((b) => b.unlocked).length, before.badges.filter((b) => b.unlocked).length)
})

test('flair: none is configured, so nothing can be equipped; with a temporary flair only unlocked ones can', T, () => {
  reset(); const u = newUser(); setNow(day(2)); sync(u)
  assert.match(qErr(`select public.set_flair('rank:1')`, asUser(u)), /not unlocked/)
  q(`update progression_ranks set flair = 'F1' where rank_no = 1; update progression_ranks set flair = 'F3' where rank_no = 3`)
  assert.equal(JSON.parse(q(`select public.set_flair('rank:1')`, asUser(u))).flair, 'F1')
  assert.match(qErr(`select public.set_flair('rank:3')`, asUser(u)), /not unlocked/)
  assert.match(qErr(`select public.set_flair('rank:1; drop table x')`, asUser(u)), /not unlocked/)
  assert.equal(JSON.parse(q(`select public.set_flair(null)`, asUser(u))).flair, null)
  q(`update progression_ranks set flair = null`)
})

test('deleting a user removes their progress rows (no orphans)', T, () => {
  reset(); const u = newUser(); setNow(day(2)); sync(u, 'America/Phoenix')
  q(`delete from auth.users where id='${u}'`)
  for (const t of ['progression_events', 'progression_days', 'user_timezones']) assert.equal(q(`select count(*) from ${t}`), '0', t)
})

test('existing tables are untouched: no triggers on scans/collection, same columns and policies', T, () => {
  assert.equal(q(`select count(*) from information_schema.triggers where event_object_table in ('collection_items','scan_sessions','cards')`), '0')
  assert.equal(q(`select count(*) from pg_policies where tablename in ('scan_sessions','collection_items')`), '7')
  assert.equal(q(`select count(*) from information_schema.columns where table_name='scan_sessions'`), '9')
})
