import { useEffect, useMemo, useState } from 'react'
import { getSeasonZeroPacks, openSeasonZeroPack } from '../../supabase.js'
import {
  SEASON_ZERO_SET, SEASON_ZERO_BY_CODE, RARITY_ODDS, FIRST_PACK_GUARANTEE_ODDS,
  DUPLICATE_SHARDS, SHARD_PACK_COST, rarityRank, setCompletion, variantLabel,
} from './seasonZero.js'
import './season-zero.css'

const FAMILY = {
  wyrm: 'serpent', serpent: 'serpent', drake: 'serpent', leviathan: 'serpent',
  fox: 'beast', wolf: 'beast', kirin: 'beast', stag: 'beast', hare: 'beast', chimera: 'beast', sovereign: 'serpent',
  phoenix: 'wing', roc: 'wing', moth: 'wing', bat: 'wing', seraph: 'wing',
  sprite: 'sprite', dryad: 'sprite', imp: 'sprite',
  gem: 'gem', tortoise: 'tortoise', fungi: 'fungi', fish: 'fish', jelly: 'jelly', golem: 'golem', bloom: 'bloom',
}
function CreatureArt({ card, silhouette = false }) {
  const [a, b, c] = card.palette
  const id = `${card.code}-${silhouette ? 'sil' : 'art'}`
  const fam = FAMILY[card.archetype] || 'sprite'
  const fill = silhouette ? '#171722' : `url(#${id}-body)`
  const accent = silhouette ? '#262636' : b
  return (
    <svg className="sz-art" viewBox="0 0 200 240" role="img" aria-label={silhouette ? 'Undiscovered creature' : card.name}>
      <defs>
        <radialGradient id={`${id}-bg`} cx="50%" cy="32%"><stop offset="0%" stopColor={b} stopOpacity=".85" /><stop offset="48%" stopColor={a} stopOpacity=".55" /><stop offset="100%" stopColor={c} /></radialGradient>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={b} /><stop offset="52%" stopColor={a} /><stop offset="100%" stopColor={c} /></linearGradient>
      </defs>
      <rect width="200" height="240" fill={silhouette ? '#0b0b12' : `url(#${id}-bg)`} />
      {!silhouette && <><circle cx="34" cy="42" r="2" fill="#fff" /><circle cx="162" cy="58" r="2.5" fill="#fff" /><circle cx="142" cy="28" r="1.6" fill="#fff" /><path d="M0 196 Q55 150 105 188 T200 178 V240 H0Z" fill="#000" opacity=".28" /></>}
      <g fill={fill} stroke={accent} strokeWidth="3" strokeLinejoin="round">
        {fam === 'serpent' && <><path d="M35 178 C70 118 52 96 92 72 C126 52 112 30 148 24 L170 48 C132 54 146 78 116 98 C82 120 104 142 68 190Z" /><path d="M148 24 L184 34 L160 58 L132 42Z" /><path d="M92 72 L62 38 L112 52Z" opacity=".75" /></>}
        {fam === 'beast' && <><path d="M48 176 L66 112 L96 88 L142 92 L166 122 L148 176 L122 160 L82 164Z" /><path d="M132 92 L154 42 L174 88 L146 112Z" /><path d="M66 112 L28 82 L38 142 L64 150Z" opacity=".8" /><path d="M82 164 L72 205 M132 162 L146 205" fill="none" strokeWidth="10" /></>}
        {fam === 'wing' && <><path d="M100 92 C58 34 24 38 14 54 C42 66 38 94 18 112 C54 118 76 132 94 154Z" /><path d="M100 92 C142 34 176 38 186 54 C158 66 162 94 182 112 C146 118 124 132 106 154Z" /><ellipse cx="100" cy="132" rx="28" ry="54" /><circle cx="100" cy="76" r="22" /><path d="M82 178 L100 222 L118 178Z" /></>}
        {fam === 'sprite' && <><circle cx="100" cy="78" r="34" /><path d="M100 108 C62 126 58 178 76 210 L100 184 L124 210 C142 178 138 126 100 108Z" /><path d="M70 124 L24 92 L42 150Z M130 124 L176 92 L158 150Z" opacity=".8" /><path d="M78 52 Q100 12 124 52 Q100 38 78 52Z" /></>}
        {fam === 'gem' && <><path d="M100 22 L158 78 L132 202 L68 202 L42 78Z" /><path d="M42 78 H158 M100 22 L76 78 L100 202 L124 78Z" fill="none" opacity=".75" /></>}
        {fam === 'tortoise' && <><path d="M28 158 Q100 58 172 158 Q100 190 28 158Z" /><circle cx="166" cy="142" r="24" /><path d="M62 176 L52 206 M138 176 L150 206" fill="none" strokeWidth="12" /><path d="M66 132 L100 96 L134 132 L100 164Z" opacity=".65" /></>}
        {fam === 'fungi' && <><path d="M28 112 Q100 18 172 112 Q100 142 28 112Z" /><path d="M76 126 L66 208 H134 L124 126Z" /><circle cx="72" cy="82" r="12" fill={accent} /><circle cx="126" cy="66" r="9" fill={accent} /></>}
        {fam === 'fish' && <><path d="M22 126 Q82 58 150 112 L184 78 L174 126 L184 174 L150 140 Q82 194 22 126Z" /><path d="M74 92 L104 48 L116 96Z" opacity=".8" /></>}
        {fam === 'jelly' && <><path d="M42 112 Q100 24 158 112 Q128 92 100 112 Q72 92 42 112Z" /><path d="M62 112 Q48 158 66 204 M100 112 Q88 164 104 216 M138 112 Q152 158 134 204" fill="none" strokeWidth="9" /></>}
        {fam === 'golem' && <><path d="M58 78 L142 78 L158 202 L42 202Z" /><path d="M42 104 L10 164 L42 178 M158 104 L190 164 L158 178" fill="none" strokeWidth="18" /><circle cx="100" cy="52" r="30" /><path d="M100 104 L128 142 L100 184 L72 142Z" fill={accent} /></>}
        {fam === 'bloom' && <><path d="M100 118 C52 92 42 42 72 24 C92 54 104 82 100 118 C96 82 108 54 128 24 C158 42 148 92 100 118Z" /><path d="M100 118 C54 118 28 152 36 184 C70 178 94 152 100 118 C106 152 130 178 164 184 C172 152 146 118 100 118Z" opacity=".85" /><path d="M100 118 L88 218 H112Z" /></>}
      </g>
      {!silhouette && <><circle cx="88" cy="82" r="4" fill="#fff" /><circle cx="116" cy="82" r="4" fill="#fff" /></>}
      {silhouette && <text x="100" y="138" textAnchor="middle" fill="#55556e" fontSize="54" fontWeight="800">?</text>}
    </svg>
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
    setBusy(true); setErr(''); setPhase('tearing'); setPulls([]); setRevealed(0)
    try {
      const result = await openSeasonZeroPack(source.key)
      setLastLabel(result.source_label)
      setPulls(result.pulls || [])
      setState(result.state)
      setTimeout(() => setPhase('reveal'), 650)
    } catch (e) {
      setPhase('sealed'); setErr(e.message || 'Pack could not open.'); load()
    } finally { setBusy(false) }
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
          <button className="sz-sealed-pack" disabled={!eligible.length || busy} onClick={() => eligible[0] && rip(eligible[0])}>
            <span className="sz-pack-leaf">🍃</span><b>SEASON ZERO</b><small>5 mythical creatures</small>
            <em>{busy ? 'Tearing…' : eligible.length ? `Tap to rip · ${eligible[0].label}` : 'Next pack earned daily / by milestones'}</em>
          </button>
        )}
        {phase === 'reveal' && (
          <>
            <p className="sz-reveal-title">{lastLabel} — tap cards to reveal</p>
            <div className="sz-reveal-row">
              {pulls.map((pull, i) => {
                const card = SEASON_ZERO_BY_CODE[pull.card_code]
                if (!card) return null
                return i < revealed
                  ? <div key={`${pull.card_code}-${i}`} className="sz-flip revealed"><SeasonZeroCard card={card} variant={pull.variant} isNew={pull.is_new} shards={pull.shards} /></div>
                  : <button key={`${pull.card_code}-${i}`} className="sz-facedown" onClick={() => setRevealed(i + 1)} aria-label={`Reveal card ${i + 1}`}><span>🍃</span><small>Season Zero</small></button>
              })}
            </div>
            {revealed < pulls.length
              ? <button className="eng-btn" onClick={() => setRevealed(pulls.length)}>Reveal all</button>
              : <button className="eng-btn eng-btn-primary" onClick={() => { setPhase('sealed'); setPulls([]); setRevealed(0) }}>Done</button>}
          </>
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
