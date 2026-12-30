// Dec 18 feature components: Home value header, Explore category chips,
// graded-value slider, set heat-map rings, trade fairness meter/builder.
import { useEffect, useMemo, useRef, useState } from 'react'
import { fmtPrice, getPriceHistoryForCards, getSales, getCategoryHeroImages } from '../../supabase.js'
import {
  getValueSnapshots, recordValueSnapshot, todayKey,
} from '../collection/intelligence.js'
import {
  homeValueSummary, categoryChip, gradedValueEstimate,
  heatTier, ringGeometry, heatMapGroups, tradeFairness,
} from './dec18.js'
import './dec18.css'
import { LiveCount, LiveDot } from '../../LiveCount.jsx'

// ---- 2. Home collection value header ----
export function HomeValueHeader({ collection, prices, onOpenCollection }) {
  const [historyRows, setHistoryRows] = useState([])
  const [snapshots, setSnapshots] = useState(() => getValueSnapshots())
  const recorded = useRef(false)
  const items = collection || []
  const summary = useMemo(
    () => homeValueSummary(items, prices, { historyRows, snapshots, today: todayKey() }),
    [items, prices, historyRows, snapshots],
  )

  useEffect(() => {
    const ids = [...new Set(items.map((i) => i.card_id).filter((id) => id != null))]
    if (!ids.length) return undefined
    let live = true
    getPriceHistoryForCards(ids).then((rows) => { if (live) setHistoryRows(rows) }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => i.card_id).join(',')])

  // One honest local point per day, same store the value graph uses.
  useEffect(() => {
    if (recorded.current || !collection || summary.pricedCount === 0) return
    recorded.current = true
    setSnapshots(recordValueSnapshot({
      date: todayKey(), value: summary.total,
      pricedCount: summary.pricedCount, unpricedCount: summary.unpricedCount,
    }))
  }, [collection, summary])

  if (!collection) return null
  const change = summary.change
  return (
    <button type="button" className="d18-value" onClick={onOpenCollection} aria-label="Estimated collection value from recorded sales — open valuation breakdown">
      <span className="d18-value-label">Estimated collection value</span>
      <span className="d18-value-total">{summary.pricedCount ? fmtPrice(summary.total) : '—'}</span>
      {change != null ? (
        <span className={`d18-value-change ${change >= 0 ? 'd18-up' : 'd18-down'}`}>
          {change >= 0 ? '▲ +' : '▼ −'}{fmtPrice(Math.abs(change))}
          {summary.changePct != null ? ` (${change >= 0 ? '+' : ''}${summary.changePct.toFixed(1)}%)` : ''}
        </span>
      ) : (
        <span className="d18-value-sub">
          {summary.pricedCount
            ? 'Tracking started — daily change appears once price history builds up.'
            : items.length
              ? 'No recorded sale prices for your cards yet.'
              : 'Scan your first card and watch its value here.'}
        </span>
      )}
      <span className="d18-value-sub">
        {items.length} card{items.length === 1 ? '' : 's'}
        {summary.unpricedCount > 0 ? ` · ${summary.unpricedCount} without sale data excluded` : ''} · estimate from recorded sales, not verified sale proceeds · tap for breakdown
        {change != null ? ` · vs ${summary.changeBasis === 'price-history' ? 'previous price-history day' : summary.changeSince}` : ''}
      </span>
    </button>
  )
}

// ---- 3. Explore category chips with real live counts ----
export function CategoryChips({ cats, active, onPick, live, variant }) {
  const [heroes, setHeroes] = useState({})
  const slugsKey = (cats || []).map((c) => categoryChip(c).slug).join(',')
  useEffect(() => {
    if (variant !== 'carousel' || !slugsKey) return undefined
    let live2 = true
    getCategoryHeroImages(slugsKey.split(','))
      .then((h) => { if (live2) setHeroes(h) }).catch(() => {})
    return () => { live2 = false }
  }, [variant, slugsKey])
  if (!cats?.length) return null
  // Dec 30 (Travis): keep rotating hero tile backgrounds, but bring back
  // the carousel as 2 rows x 8 columns, horizontally scrolling, on Home
  // and Explore. Inline styles so layout cannot be lost to stale CSS.
  const grid = variant === 'carousel'
  return (
    <div className={`d18-chips${grid ? ' d18-chips-carousel' : ''}`} role="list" aria-label="Categories by card count"
      style={grid ? { display: 'grid', gridTemplateRows: 'repeat(2, auto)', gridAutoFlow: 'column', gridAutoColumns: '112px', gap: 8, overflowX: 'auto', overflowY: 'hidden', padding: '2px 2px 10px', scrollSnapType: 'x proximity', WebkitOverflowScrolling: 'touch' } : undefined}>
      {live && <span className="d18-chip-live"><LiveDot live={live} /></span>}
      {cats.map((cat) => {
        const chip = categoryChip(cat)
        const hero = grid ? heroes[chip.slug] : null
        return (
          <button
            key={chip.slug} type="button" role="listitem"
            className={`d18-chip${active === chip.slug ? ' on' : ''}`}
            data-cat={chip.slug}
            data-hero={hero?.name || undefined}
            title={hero?.name ? `${chip.name} — ${hero.name}` : chip.name}
            style={grid ? { minWidth: 0, width: '100%', minHeight: 88, padding: '8px 6px', scrollSnapAlign: 'start', borderRadius: 14, gap: 2, justifyContent: 'flex-end', textAlign: 'center', flexDirection: 'column', alignItems: 'center', display: 'flex', ...(hero?.url ? { backgroundImage: `linear-gradient(180deg,rgba(5,5,16,.04) 0%,rgba(5,5,16,.14) 42%,rgba(5,5,16,.66) 100%),url("${hero.url}")`, backgroundSize: 'cover', backgroundPosition: 'center 18%' } : {}) } : undefined}
            onClick={() => onPick(cat)}
          >
            <span className="d18-chip-ic" aria-hidden="true" style={grid ? { fontSize: 14, lineHeight: 1 } : undefined}>◈</span><b style={grid ? { fontSize: 11.5, lineHeight: 1.15, overflowWrap: 'break-word' } : undefined}>{chip.name}</b><span style={grid ? { fontSize: 10.5, lineHeight: 1.1 } : undefined}><LiveCount value={chip.count} /></span>
          </button>
        )
      })}
    </div>
  )
}

// ---- 5. Card detail graded-value slider (raw vs PSA 9 vs PSA 10) ----
export function GradedValueSlider({ card, price }) {
  const [grade, setGrade] = useState(9)
  const [sales, setSales] = useState([])
  useEffect(() => {
    let live = true
    if (card?.id != null) getSales(card.id, 100).then((rows) => { if (live) setSales(rows) }).catch(() => {})
    return () => { live = false }
  }, [card?.id])
  const raw = Number(price?.sale_price) > 0 ? Number(price.sale_price) : null
  const at = (g) => gradedValueEstimate({ rawPrice: raw, grade: g, sales })
  const selected = at(grade)
  const cell = (label, value, basis, sel) => (
    <div className={`d18-graded-cell${sel ? ' sel' : ''}`}>
      <span>{label}</span>
      <b>{value != null ? fmtPrice(value) : '—'}</b>
      <small>{basis === 'recorded' ? 'recorded sales' : basis === 'estimate' ? 'estimate' : 'no data'}</small>
    </div>
  )
  return (
    <section className="d18-graded" aria-label="What it is worth graded">
      <h3>What&apos;s it worth graded?</h3>
      <p className="muted small">
        Slide to a PSA grade. Recorded graded sales are used when they exist;
        otherwise this is a heuristic <b>estimate only</b> from the raw price — never a promised value.
      </p>
      <label className="muted small">
        PSA {grade}
        <input
          type="range" min="6" max="10" step="0.5" value={grade}
          onChange={(e) => setGrade(Number(e.target.value))}
          aria-label="PSA grade"
        />
      </label>
      <div className="d18-graded-row">
        {cell('Raw', raw, raw != null ? 'recorded' : null, false)}
        {cell('PSA 9', at(9).value, at(9).basis, grade === 9)}
        {cell('PSA 10', at(10).value, at(10).basis, grade === 10)}
      </div>
      <p className="muted small">
        At PSA {grade}: <b>{selected.value != null ? fmtPrice(selected.value) : 'no honest estimate yet'}</b>
        {selected.basis === 'recorded' ? ` — median of ${selected.sampleCount} recorded PSA ${grade} sale${selected.sampleCount === 1 ? '' : 's'}.` : ''}
        {selected.basis === 'estimate' && selected.multiplier ? ` — about ${selected.multiplier.toFixed(1)}× raw, before grading fees.` : ''}
        {raw == null && selected.basis == null ? ' No raw sale price on file for this card.' : ''}
      </p>
    </section>
  )
}

// ---- 7. Set completion heat map (progress rings) ----
export function SetHeatMap({ groups, onPick }) {
  const shown = heatMapGroups(groups, 8)
  if (!shown.length) return null
  return (
    <div>
      <h3>Closest to complete</h3>
      <div className="d18-heat" aria-label="Set completion heat map">
        {shown.map((g) => {
          const ring = ringGeometry(g.pct, 26)
          const title = g.setName || 'Unknown set'
          return (
            <button
              key={g.setId ?? 'unknown'} type="button"
              className={`d18-ring d18-ring-${heatTier(g.pct)}`}
              onClick={() => onPick?.(g)}
              aria-label={`${title}: ${g.pct == null ? 'completion unknown' : `${Math.floor(g.pct)} percent complete`}`}
            >
              <span className="d18-ring-wrap">
                <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
                  <circle className="d18-ring-track" cx="32" cy="32" r="26" />
                  <circle
                    className="d18-ring-arc" cx="32" cy="32" r="26"
                    strokeDasharray={ring.circumference}
                    strokeDashoffset={ring.dashOffset}
                  />
                </svg>
                <span className="d18-ring-pct">{g.pct == null ? '—' : `${Math.floor(g.pct)}%`}</span>
              </span>
              <span className="d18-ring-name">{title}</span>
              <span className="d18-ring-sub">
                {g.total ? `${g.ownedCount}/${g.total}` : `${g.ownedCount} owned`}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---- 8. Trade fairness meter + builder (local/demo, no offers sent) ----
export function TradeFairnessMeter({ giveItems, getItems }) {
  const f = tradeFairness(giveItems, getItems)
  return (
    <div className="d18-meter" aria-label={`Trade fairness: ${f.verdict}`}>
      <div className="d18-meter-bar" role="img" aria-hidden="true">
        <span className="d18-meter-give" style={{ width: `${f.giveShare}%` }} />
        <span className="d18-meter-get" style={{ width: `${f.getShare}%` }} />
      </div>
      <div className="d18-meter-labels">
        <span>You give {f.give.priced ? fmtPrice(f.give.total) : '—'}{f.give.unpriced ? ` (+${f.give.unpriced} unpriced)` : ''}</span>
        <span>You get {f.get.priced ? fmtPrice(f.get.total) : '—'}{f.get.unpriced ? ` (+${f.get.unpriced} unpriced)` : ''}</span>
      </div>
      <div className="d18-meter-verdict">
        {f.verdict}
        {f.diffPct != null && f.give.priced && f.get.priced && f.diff !== 0
          ? ` · ${fmtPrice(Math.abs(f.diff))} ${f.diff > 0 ? 'to you' : 'to them'}`
          : ''}
      </div>
    </div>
  )
}

export function TradeFairnessBuilder({ duplicates, wants, nameOf }) {
  const [giveIds, setGiveIds] = useState(new Set())
  const [getIds, setGetIds] = useState(new Set())
  const toggle = (set, setSet, id) => {
    const next = new Set(set)
    if (next.has(id)) next.delete(id); else next.add(id)
    setSet(next)
  }
  const giveItems = (duplicates || []).filter((d) => giveIds.has(d.card.id)).map((d) => ({ price: d.price }))
  const getItems = (wants || []).filter((w) => getIds.has(w.card.id)).map((w) => ({ price: w.price }))
  if (!duplicates?.length || !wants?.length) return null
  return (
    <div>
      <h4>Build a trade</h4>
      <p className="eng-muted">Pick spares you&apos;d give and wishlist cards you&apos;d get. Local preview only — no offer is sent.</p>
      <div className="d18-trade-builder">
        <div>
          <h4>You give</h4>
          {duplicates.map((d) => (
            <label key={d.card.id} className="d18-trade-pick">
              <input type="checkbox" checked={giveIds.has(d.card.id)} onChange={() => toggle(giveIds, setGiveIds, d.card.id)} />
              <span>{nameOf(d.card)}<br /><span className="eng-muted">{d.price ? fmtPrice(d.price) : 'No recent sale'}</span></span>
            </label>
          ))}
        </div>
        <div>
          <h4>You get</h4>
          {wants.map((w) => (
            <label key={w.card.id} className="d18-trade-pick">
              <input type="checkbox" checked={getIds.has(w.card.id)} onChange={() => toggle(getIds, setGetIds, w.card.id)} />
              <span>{nameOf(w.card)}<br /><span className="eng-muted">{w.price ? fmtPrice(w.price) : 'No recent sale'}</span></span>
            </label>
          ))}
        </div>
      </div>
      {(giveItems.length > 0 || getItems.length > 0) && (
        <TradeFairnessMeter giveItems={giveItems} getItems={getItems} />
      )}
    </div>
  )
}
