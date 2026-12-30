import { useEffect, useState } from 'react'
import { progressSync, ackAchievements, setFlair, getPublicProgress, getBetaExplorerMission, startBetaExplorerMission, syncBetaExplorerMission } from './supabase'
import { missionProgress, missionTimeLeft } from './betaExplorer.js'

// Profile progression: one XP balance, two tracks (daily + collection), rank
// ladder, streak, badges and flair. All numbers come from the server; with no
// rewards configured yet the panel says so instead of showing zeros.

const nf = (n) => Number(n || 0).toLocaleString()

// One place that talks to progress_sync, so every caller (app start, after a
// save, the Profile tab) feeds the same listeners (the Profile panel and the
// unlock notification). Calls are coalesced while one is in flight.
const listeners = new Set()
let inFlight = null
export function syncProgress() {
  if (!inFlight) {
    inFlight = progressSync()
      .then((d) => { listeners.forEach((fn) => fn(d)); return d })
      .finally(() => { inFlight = null })
  }
  return inFlight
}

/** Sync on mount and whenever refreshKey changes (e.g. after a card is saved). */
export function useProgress(uid, refreshKey) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const fn = (d) => { setData(d); setErr('') }
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [])
  useEffect(() => {
    if (!uid) return
    syncProgress().catch(() => setErr('Could not load progress. Check your connection.'))
  }, [uid, refreshKey])
  return { data, err, setData }
}

/** Banner for newly unlocked badges. The server remembers which unlocks the
 * user has not been shown, so a dropped response never loses one. */
export function UnlockToast() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const fn = (d) => { if (d?.new_achievements?.length) setItems(d.new_achievements) }
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [])
  if (!items.length) return null
  const dismiss = () => { setItems([]); ackAchievements().catch(() => {}) }
  return (
    <div className="unlock-toast" role="status" aria-live="polite">
      <div>
        <b>{items.length === 1 ? 'Badge unlocked' : `${items.length} badges unlocked`}</b>
        <ul>{items.map((a) => <li key={a.code}>{a.flair ? `${a.flair} ` : '🏅 '}{a.name}{a.description ? ` — ${a.description}` : ''}</li>)}</ul>
      </div>
      <button className="btn-ghost" onClick={dismiss} aria-label="Dismiss badge notification">OK</button>
    </div>
  )
}

function flairOptions(d) {
  const rankNo = d.rank?.rank_no || 0
  const opts = []
  for (const r of d.ladder || []) if (r.flair && r.rank_no <= rankNo) opts.push({ code: `rank:${r.rank_no}`, label: `${r.flair} ${r.name}` })
  for (const b of d.badges || []) if (b.unlocked && b.flair) opts.push({ code: `ach:${b.code}`, label: `${b.flair} ${b.name}` })
  return opts
}

export function ProgressPanel({ uid, refreshKey }) {
  const { data: d, err, setData } = useProgress(uid, refreshKey)
  const [flairMsg, setFlairMsg] = useState('')
  const [showLadder, setShowLadder] = useState(false)

  if (err && !d) return <section className="panel progress"><h2>Progress</h2><p className="err">{err}</p></section>
  if (!d) return <section className="panel progress"><h2>Progress</h2><p className="muted">Loading…</p></section>
  if (!d.ready) {
    return (
      <section className="panel progress">
        <h2>Progress</h2>
        <p className="muted">Ranks, streaks and badges are coming soon. Keep scanning and saving cards.</p>
      </section>
    )
  }

  const rank = d.rank
  const next = d.next_rank
  const span = next ? next.min_xp - (rank?.min_xp || 0) : 0
  const pct = next && span > 0 ? Math.max(0, Math.min(100, Math.round(((d.total_xp - (rank?.min_xp || 0)) / span) * 100))) : 100
  const unlocked = (d.badges || []).filter((b) => b.unlocked)
  const opts = flairOptions(d)

  async function pickFlair(code) {
    setFlairMsg('')
    try { setData(await setFlair(code || null)) } catch { setFlairMsg('Could not change flair.') }
  }

  return (
    <section className="panel progress" aria-label="Progress">
      <div className="prog-today" role="status">
        <span className={d.today.checked_in ? 'chip chip-ok' : 'chip'}>{d.today.checked_in ? '✓ Checked in today' : 'Not checked in yet'}</span>
        {d.streak.current > 0 && <span className="chip chip-streak">🔥 {d.streak.current}-day streak</span>}
        <span className="chip">+{nf(d.today.xp)} XP today</span>
      </div>

      <div className="prog-rank">
        {d.flair && <span className="prog-flair" aria-hidden="true">{d.flair}</span>}
        <div>
          <p className="prog-rank-name">{rank ? rank.name : 'Unranked'}</p>
          <p className="muted small">{nf(d.total_xp)} XP{rank ? ` · Rank ${rank.rank_no} of ${d.ladder.length}` : ''}</p>
        </div>
      </div>

      {next ? (
        <>
          <progress className="prog-bar" max="100" value={pct} aria-label={`Progress to ${next.name}`} />
          <p className="muted small">{nf(next.min_xp - d.total_xp)} XP to {next.name}</p>
        </>
      ) : rank ? <p className="muted small">Top rank reached.</p> : null}

      <div className="prog-tracks">
        <div><b>{nf(d.daily_xp)}</b><span>Daily track</span></div>
        <div><b>{nf(d.collection_xp)}</b><span>Collection track</span></div>
        <div><b>{nf(d.streak.longest)}</b><span>Best streak</span></div>
      </div>
      {d.today.xp > 0 && <p className="muted small">Today: {nf(d.today.daily_xp)} daily · {nf(d.today.collection_xp)} collection</p>}

      {(d.badges || []).length > 0 && (
        <>
          <h3 className="prog-h">Badges · {unlocked.length}/{d.badges.length}</h3>
          <ul className="prog-badges">
            {d.badges.map((b) => (
              <li key={b.code} className={b.unlocked ? 'badge-on' : 'badge-off'} title={b.description || b.name}>
                <span className="badge-icon" aria-hidden="true">{b.unlocked ? (b.flair || '🏅') : '🔒'}</span>
                <span className="badge-body">
                  <span>{b.name}</span>
                  {!b.unlocked && (
                    <>
                      <progress className="badge-bar" max={b.threshold} value={b.progress} aria-label={`${b.name} progress`} />
                      <span className="muted small">{nf(b.progress)} / {nf(b.threshold)}</span>
                    </>
                  )}
                </span>
                <span className="sr-only">{b.unlocked ? 'unlocked' : `locked, ${b.progress} of ${b.threshold}`}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {opts.length > 0 && (
        <label className="prog-flair-pick">
          <span>Profile flair</span>
          <select value={d.flair_code || ''} onChange={(e) => pickFlair(e.target.value)}>
            <option value="">None</option>
            {opts.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
          </select>
        </label>
      )}
      {flairMsg && <p className="err small">{flairMsg}</p>}

      {d.ladder.length > 0 && (
        <>
          <button className="btn-ghost" onClick={() => setShowLadder((v) => !v)} aria-expanded={showLadder}>{showLadder ? 'Hide rank ladder' : 'Show rank ladder'}</button>
          {showLadder && (
            <ol className="prog-ladder">
              {d.ladder.map((r) => (
                <li key={r.rank_no} className={rank && r.rank_no === rank.rank_no ? 'here' : ''}>
                  <span>{r.flair ? `${r.flair} ` : ''}{r.name}</span><span className="muted">{nf(r.min_xp)} XP</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}

/** Rank, flair and unlocked badges on someone else's profile. Renders nothing
 * until the project has progression configured. */
export function PublicProgress({ userId }) {
  const [p, setP] = useState(null)
  useEffect(() => {
    if (!userId) return
    let live = true
    setP(null)
    getPublicProgress(userId).then((d) => live && setP(d)).catch(() => {})
    return () => { live = false }
  }, [userId])
  if (!p || (!p.rank && !(p.badges || []).length)) return null
  return (
    <p className="prog-public">
      {p.flair && <span aria-hidden="true">{p.flair} </span>}
      {p.rank && <b>{p.rank.name}</b>}
      {(p.badges || []).length > 0 && <span className="muted small"> · {p.badges.length} badge{p.badges.length === 1 ? '' : 's'}</span>}
    </p>
  )
}

/** Beta Explorer Challenge (0049): 20 distinct server-verified cards in
 * 7 days, 5 hard. Explicit start; progress syncs from the server. */
export function BetaExplorerCard({ uid }) {
  const [m, setM] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!uid) return
    let live = true
    getBetaExplorerMission()
      .then((d) => (d?.status === 'active' ? syncBetaExplorerMission() : d))
      .then((d) => live && setM(d))
      .catch(() => {})
    return () => { live = false }
  }, [uid])
  if (!m || (m.status === 'not_started' && !m.eligible)) return null
  const prog = missionProgress(m)
  const left = missionTimeLeft(m)
  async function start() {
    setBusy(true); setErr('')
    try { setM(await startBetaExplorerMission()) }
    catch { setErr('Could not start the challenge. Try again.') }
    finally { setBusy(false) }
  }
  return (
    <section className="panel beta-explorer" aria-label="Beta Explorer Challenge">
      <h2>🧭 Beta Explorer Challenge</h2>
      {m.status === 'not_started' && (<>
        <p className="muted">Identify {m.target_distinct} different cards in 7 days — at least {m.target_hard} hard ones — and earn the permanent Beta Explorer badge + {m.xp_reward} XP. Duplicates don't count.</p>
        <button type="button" className="btn-primary" disabled={busy} onClick={start}>{busy ? 'Starting…' : 'Start the 7-day challenge'}</button>
      </>)}
      {m.status === 'active' && (<>
        <p className="muted small">{left} · {prog.remaining} distinct to go{prog.hardRemaining > 0 ? ` · ${prog.hardRemaining} hard to go` : ' · hard cards done ✓'}</p>
        <progress className="prog-bar" max="100" value={prog.distinctPct} aria-label="Distinct cards progress" />
        <p className="muted small">{m.distinct_count} / {m.target_distinct} distinct cards</p>
        <progress className="prog-bar" max="100" value={prog.hardPct} aria-label="Hard cards progress" />
        <p className="muted small">{m.hard_count} / {m.target_hard} hard cards</p>
      </>)}
      {m.status === 'completed' && <p>🧭 <b>Beta Explorer earned.</b> <span className="muted">Badge + {m.xp_reward} XP are yours forever, founding family.</span></p>}
      {m.status === 'expired' && <p className="muted">Challenge ended at {m.distinct_count} / {m.target_distinct} distinct ({m.hard_count} / {m.target_hard} hard). The badge stays founding-family exclusive.</p>}
      {err && <p className="err small">{err}</p>}
    </section>
  )
}
