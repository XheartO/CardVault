import { useEffect, useMemo, useState } from 'react'
import { getSeasonZeroPacks, openSeasonZeroPack, IMG_BASE } from '../../supabase.js'
import {
  SEASON_ZERO_SET, SEASON_ZERO_BY_CODE, RARITY_ODDS, FIRST_PACK_GUARANTEE_ODDS,
  DUPLICATE_SHARDS, SHARD_PACK_COST, rarityRank, setCompletion, variantLabel,
} from './seasonZero.js'
import './season-zero.css'

export function seasonZeroArtUrl(code) { return `${IMG_BASE}/season-zero/${code}.jpg` }
function CreatureArt({ card, silhouette = false }) {
  return (
    <span className={`sz-art-wrap ${silhouette ? 'silhouette' : ''}`}>
      <img className="sz-art" src={seasonZeroArtUrl(card.code)} alt={silhouette ? 'Undiscovered creature' : card.name} loading="lazy" decoding="async" />
      {silhouette && <span className="sz-sil-q" aria-hidden="true">?</span>}
    </span>
  )
}

export function SeasonZeroCard({ card, variant = 'standard', owned = true, copies, isNew, shards }) {
  return (
    <article className={`sz-card rarity-${card.rarity.toLowerCase()} variant-${variant} ${owned ? '' : 'missing'}`}>
      <div className="sz-card-top"><span>{card.setCode} · {card.number}</span><b>{card.rarity}</b></div>
      <CreatureArt card={card} silhouette={!owned} />
      <div className="sz-card-body">
        <h4>{owned ? card.name : 'Undiscovered'}</h4>
        <p>{owned ? `${card.element} · ${variantLabel(variant)}` : 'Pull it from a Season Zero pack'}</p>
        {owned && <small>{card.lore}</small>}
        {(isNew || shards > 0 || copies > 1) && <div className="sz-pull-note">{isNew ? '✨ NEW' : ''}{shards > 0 ? `Duplicate → +${shards} shards` : ''}{copies > 1 ? ` · ×${copies} pulled` : ''}</div>}
      </div>
    </article>
  )
}

export default function SeasonZeroPacks() {
  const [state, setState] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState('sealed') // sealed | tearing | reveal
  const [pulls, setPulls] = useState([])
  const [revealed, setRevealed] = useState(0)
  const [lastLabel, setLastLabel] = useState('')
  const [showOdds, setShowOdds] = useState(false)
  const [tear, setTear] = useState(0)
  const [current, setCurrent] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [summary, setSummary] = useState(false)
  const dragRef = useMemo(() => ({ x: null, t: 0, timer: null, sx: null }), [])
  const [filter, setFilter] = useState('All')

  async function load() {
    try { setState(await getSeasonZeroPacks()); setErr('') }
    catch (e) { setErr(e.message || 'Season Zero packs could not load.') }
  }
  useEffect(() => { load() }, [])

  const inventory = state?.inventory || []
  const completion = setCompletion(inventory)
  const ownedByCode = useMemo(() => {
    const map = {}
    for (const row of inventory) {
      if (!map[row.card_code] || rarityRank(SEASON_ZERO_BY_CODE[row.card_code]?.rarity) > -1) map[row.card_code] = row
      if (row.variant !== 'standard') map[row.card_code] = row
    }
    return map
  }, [inventory])
  const showcase = inventory
    .map((row) => ({ row, card: SEASON_ZERO_BY_CODE[row.card_code] }))
    .filter((x) => x.card)
    .sort((a, b) => rarityRank(b.card.rarity) - rarityRank(a.card.rarity))[0]
  const eligible = state?.eligible || []

  async function rip(source) {
    if (busy) return
    setBusy(true); setErr(''); setPhase('tearing'); setPulls([]); setRevealed(0); setCurrent(0); setFlipped(false); setSummary(false); navigator.vibrate?.(35)
    try {
      const result = await openSeasonZeroPack(source.key)
      setLastLabel(result.source_label)
      setPulls(result.pulls || [])
      setState(result.state)
      setTimeout(() => { setPhase('reveal'); setTear(0) }, 850)
    } catch (e) {
      setPhase('sealed'); setErr(e.message || 'Pack could not open.'); load()
    } finally { setBusy(false) }
  }

  function tearStart(e) {
    if (!eligible.length || busy) return
    dragRef.x = e.clientX; dragRef.t = Date.now()
    dragRef.timer = setTimeout(() => { setTear(1); navigator.vibrate?.([20,30,60]); rip(eligible[0]) }, 750)
  }
  function tearMove(e) {
    if (dragRef.x == null || busy) return
    const p = Math.min(1, Math.max(0, (e.clientX - dragRef.x) / 180))
    setTear(p)
    if (p > .25) clearTimeout(dragRef.timer)
    if (p >= .92) { dragRef.x = null; clearTimeout(dragRef.timer); navigator.vibrate?.([20,30,70]); rip(eligible[0]) }
  }
  function tearEnd() { clearTimeout(dragRef.timer); dragRef.x = null; if (!busy) setTear(0) }
  function flipCurrent() { if (!flipped) { setFlipped(true); setRevealed(current + 1); navigator.vibrate?.(25) } }
  function nextCard() {
    if (current + 1 >= pulls.length) { setSummary(true); navigator.vibrate?.([30,40,30]) }
    else { setCurrent(current + 1); setFlipped(false) }
  }

  return (
    <section className="eng-card sz-hub" aria-label="Season Zero exclusive packs">
      <div className="sz-hero">
        <div>
          <p className="sz-eyebrow">IRIDESMINT EXCLUSIVE · SEASON ZERO</p>
          <h3>Mythical creature packs</h3>
          <p>Original creatures you can only pull here — Aurora Wyrm, Lunar Kitsune, Prism Shard and 29 more.</p>
          <p className="sz-no-value"><b>No purchase. No cash-out. No real-world value.</b> Earned by playing, scanning and showing up.</p>
        </div>
        <div className="sz-ring" style={{ '--pct': `${completion.pct}%` }}><b>{completion.owned}/{completion.total}</b><span>set complete</span></div>
      </div>

      <div className="eng-stats sz-stats">
        <div><b>{eligible.length}</b><span>packs ready</span></div>
        <div><b>{state?.packs_opened ?? '…'}</b><span>packs opened</span></div>
        <div><b>{state?.shards ?? '…'}</b><span>duplicate shards</span></div>
        <div><b>{completion.pct}%</b><span>collection</span></div>
      </div>
      {err && <p className="eng-err">{err}</p>}
      {!state && !err && <p className="eng-muted">Loading your Season Zero binder…</p>}

      <div className={`sz-stage phase-${phase}`}>
        {phase !== 'reveal' && (
          <div className="sz-foil-wrap">
            <button className="sz-sealed-pack sz-foil-pack" style={{ '--tear': tear }} disabled={!eligible.length || busy}
              onPointerDown={tearStart} onPointerMove={tearMove} onPointerUp={tearEnd} onPointerCancel={tearEnd}
              aria-label={eligible.length ? 'Drag across or press and hold to tear open Season Zero pack' : 'No Season Zero pack ready'}>
              <span className="sz-crimp sz-crimp-top" /><span className="sz-tear-strip" />
              <span className="sz-pack-leaf">🍃</span><b>SEASON ZERO</b><small>5 MYTHICAL CREATURES</small>
              <span className="sz-pack-art" aria-hidden="true"><i /><i /><i /></span>
              <em>{busy ? 'Ripping…' : eligible.length ? `Drag to tear · or press & hold — ${eligible[0].label}` : 'Next pack earned daily / by milestones'}</em>
              <span className="sz-crimp sz-crimp-bottom" />
            </button>
            {eligible.length > 0 && <div className="sz-tear-meter" aria-hidden="true"><span style={{ width: `${Math.round(tear * 100)}%` }} /></div>}
          </div>
        )}
        {phase === 'reveal' && !summary && pulls[current] && (() => {
          const pull = pulls[current]; const card = SEASON_ZERO_BY_CODE[pull.card_code]; if (!card) return null
          const finalSlot = current === pulls.length - 1
          return (
            <div className={`sz-stack-scene ${finalSlot ? 'final-slot' : ''}`}>
              <p className="sz-reveal-title">{finalSlot ? '✨ Final card…' : `${lastLabel} — card ${current + 1} of ${pulls.length}`}</p>
              <div className="sz-stack" aria-hidden="true"><span /><span /><span /></div>
              {!flipped ? (
                <button className={`sz-facedown sz-stack-card glow-${card.rarity.toLowerCase()}`} onClick={flipCurrent}
                  onPointerDown={(e) => { dragRef.sx = e.clientX }} onPointerUp={(e) => { if (dragRef.sx != null && Math.abs(e.clientX - dragRef.sx) > 45) flipCurrent(); dragRef.sx = null }}
                  aria-label={`Flip card ${current + 1}`}>
                  <span>🍃</span><small>SEASON ZERO</small><em>{['Holo','Ultra','Mythic'].includes(card.rarity) ? 'Something is glowing…' : 'Tap or swipe to flip'}</em>
                </button>
              ) : (
                <div className="sz-flip sz-stack-card"><SeasonZeroCard card={card} variant={pull.variant} isNew={pull.is_new} shards={pull.shards} /></div>
              )}
              <div className="sz-dots">{pulls.map((_, i) => <span key={i} className={i < current || (i === current && flipped) ? 'done' : i === current ? 'now' : ''} />)}</div>
              {flipped && <button className="eng-btn eng-btn-primary" onClick={nextCard}>{finalSlot ? 'See pack summary' : 'Next card →'}</button>}
              <button className="eng-btn" onClick={() => { setRevealed(pulls.length); setSummary(true) }}>Reveal all</button>
            </div>
          )
        })()}
        {phase === 'reveal' && summary && (
          <div className="sz-summary">
            <p className="sz-reveal-title">Pack summary — added to your binder ✓</p>
            <div className="sz-reveal-row">{pulls.map((pull, i) => { const card = SEASON_ZERO_BY_CODE[pull.card_code]; return card ? <div key={`${pull.card_code}-${i}`} className="sz-flip"><SeasonZeroCard card={card} variant={pull.variant} isNew={pull.is_new} shards={pull.shards} /></div> : null })}</div>
            <button className="eng-btn eng-btn-primary" onClick={() => { setPhase('sealed'); setPulls([]); setRevealed(0); setSummary(false) }}>Done</button>
          </div>
        )}
      </div>

      {eligible.length > 1 && phase === 'sealed' && (
        <div className="sz-earn-list">{eligible.slice(1).map((s) => <button key={s.key} className="eng-btn" disabled={busy} onClick={() => rip(s)}>Rip: {s.label}</button>)}</div>
      )}
      <p className="eng-muted">Earn packs: welcome pack, one daily, verified-scan milestones (10/25/50/100/250), collector XP milestones, 7-day streaks, or {SHARD_PACK_COST} duplicate shards. First pack final slot is guaranteed Holo or better.</p>
      <button className="eng-btn" onClick={() => setShowOdds((v) => !v)}>{showOdds ? 'Hide odds' : 'Show pull odds'}</button>
      {showOdds && (
        <div className="sz-odds">
          <p><b>Each normal slot:</b> {Object.entries(RARITY_ODDS).map(([r, o]) => `${r} ${o}%`).join(' · ')}</p>
          <p><b>First-pack final slot:</b> {Object.entries(FIRST_PACK_GUARANTEE_ODDS).map(([r, o]) => `${r} ${o}%`).join(' · ')}</p>
          <p><b>Duplicates:</b> {Object.entries(DUPLICATE_SHARDS).map(([r, o]) => `${r} +${o} shards`).join(' · ')}. OG/Beta accounts can pull stamped OG/Beta variants.</p>
        </div>
      )}

      {showcase && (
        <div className="sz-showcase"><h4>Showcase pull</h4><SeasonZeroCard card={showcase.card} variant={showcase.row.variant} copies={showcase.row.copies} /></div>
      )}
      <div className="sz-binder-head"><h4>Season Zero binder</h4><div>{['All', ...Object.keys(RARITY_ODDS)].map((r) => <button key={r} className={filter === r ? 'active' : ''} onClick={() => setFilter(r)}>{r}</button>)}</div></div>
      <div className="sz-binder">
        {SEASON_ZERO_SET.filter((c) => filter === 'All' || c.rarity === filter).map((card) => {
          const row = ownedByCode[card.code]
          return <SeasonZeroCard key={card.code} card={card} owned={Boolean(row)} variant={row?.variant || 'standard'} copies={row?.copies} />
        })}
      </div>
    </section>
  )
}
