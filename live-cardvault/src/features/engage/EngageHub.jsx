// Engagement lane (feature ideas 3, 4, 5, 7, 8).
// Coordinator mounts <EngageHub collection onDetail /> as a tab/section, and
// can mount <ShareCardButton card price /> / <GradingEstimator card price />
// standalone in card detail or profile. All state here is localStorage-only
// except real catalog reads for the daily pack and trade prices.
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getCardsByCategory, getRookieCards, getCardsByIds, getFrontImages,
  getLatestPrices, currentUserId, fmtPrice,
} from '../../supabase.js'
import {
  KEYS, PACK_SIZE, VIRTUAL_DUP_XP, loadJSON, saveJSON, dayKey, recordCheckIn,
  computeStreak, pickDailyPack, applyPackToBinder, emptyBinder,
  preferredCategories, CONDITION_LEVELS, estimateGrade, gradingRoi,
  duplicatesFromCollection, normalizeWishlist, tradeSuggestions,
  MEETUP_SPOTS, MEETUP_CHECKLIST, MEETUP_RED_FLAGS, checklistProgress,
  cardDisplayName, shareFileName,
} from './engage.js'
import './engage.css'
import { TradeFairnessMeter, TradeFairnessBuilder } from '../dec18/Dec18.jsx'
import SeasonZeroPacks from './SeasonZeroPacks.jsx'

const priceNum = (p) => {
  const n = Number(typeof p === 'object' && p !== null ? p.sale_price : p)
  return Number.isFinite(n) && n > 0 ? n : null
}

// ---------------------------------------------------------------- streak + pack
export function DailyPack({ collection, onDetail }) {
  const today = dayKey()
  const [checkins, setCheckins] = useState(() => loadJSON(KEYS.checkins, []))
  const [binder, setBinder] = useState(() => loadJSON(KEYS.binder, emptyBinder()))
  const [pack, setPack] = useState(null) // { cards, images, prices, newIds, dupIds, xpEarned }
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [showBinder, setShowBinder] = useState(false)

  const scanDates = loadJSON(KEYS.scanDates, [])
  const streak = useMemo(
    () => computeStreak([...checkins, ...(Array.isArray(scanDates) ? scanDates : [])], today),
    [checkins, today], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const openedToday = Boolean(binder.packs?.[today])
  const binderCards = Object.values(binder.cards || {}).sort((a, b) => (a.firstSeen < b.firstSeen ? 1 : -1))

  function checkIn() {
    const next = recordCheckIn(checkins, today)
    setCheckins(next); saveJSON(KEYS.checkins, next)
  }

  async function openPack() {
    if (busy) return
    setBusy(true); setErr('')
    try {
      const prefs = preferredCategories(collection)
      const pools = await Promise.all([
        ...prefs.map((c) => getCardsByCategory(c, { limit: 80 }).catch(() => [])),
        getRookieCards(80).catch(() => []),
        prefs.length ? Promise.resolve([]) : getCardsByCategory(null, { limit: 80 }).catch(() => []),
      ])
      const pool = pools.flat()
      if (!pool.length) throw new Error('Catalog did not return any cards — try again in a moment.')
      const seed = `${today}|${currentUserId() || 'guest'}`
      const cards = pickDailyPack(pool, { seed, count: PACK_SIZE, preferredCategories: prefs })
      const [images, prices] = await Promise.all([
        getFrontImages(cards.map((c) => c.id)).catch(() => ({})),
        getLatestPrices(cards.map((c) => c.id)).catch(() => ({})),
      ])
      const result = applyPackToBinder(binder, cards, today)
      setBinder(result.binder); saveJSON(KEYS.binder, result.binder)
      checkIn()
      setPack({
        cards, images, prices,
        newIds: new Set(result.newCards.map((c) => c.id)),
        dupIds: new Set(result.duplicates.map((c) => c.id)),
        xpEarned: result.xpEarned,
        alreadyOpened: result.alreadyOpened,
      })
    } catch (e) {
      setErr(e.message || 'Could not open today\u2019s pack.')
    } finally { setBusy(false) }
  }

  // Re-show today's already-opened pack from the binder record.
  async function viewTodaysPack() {
    const ids = binder.packs?.[today] || []
    if (!ids.length) return
    setBusy(true); setErr('')
    try {
      const cards = ids.map((id) => binder.cards[id]?.card).filter(Boolean)
      const [images, prices] = await Promise.all([
        getFrontImages(cards.map((c) => c.id)).catch(() => ({})),
        getLatestPrices(cards.map((c) => c.id)).catch(() => ({})),
      ])
      setPack({ cards, images, prices, newIds: new Set(), dupIds: new Set(), xpEarned: 0, alreadyOpened: true })
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <section className="eng-card">
      <h3>Scan streak &amp; daily pack</h3>
      <div className="eng-stats">
        <div><b>{streak.current}🔥</b><span>day streak</span></div>
        <div><b>{streak.longest}</b><span>best streak</span></div>
        <div><b>{binderCards.length}</b><span>virtual binder</span></div>
        <div><b>{binder.xp || 0}</b><span>binder XP</span></div>
      </div>
      {!streak.checkedInToday && (
        <button className="eng-btn" onClick={checkIn}>Check in for today</button>
      )}
      {streak.checkedInToday && <p className="eng-muted">Checked in today — streak safe. Come back tomorrow to keep it alive.</p>}

      <p className="eng-note">
        Daily virtual pack: {PACK_SIZE} real catalog cards, weighted toward the categories you collect.
        <b> Virtual only — no real value</b>, nothing is added to your collection, and duplicates convert
        to +{VIRTUAL_DUP_XP} virtual-binder XP each (separate from your account level).
      </p>
      {!openedToday && (
        <button className="eng-btn eng-btn-primary" onClick={openPack} disabled={busy}>
          {busy ? 'Ripping pack…' : 'Open today\u2019s free pack'}
        </button>
      )}
      {openedToday && !pack && (
        <button className="eng-btn" onClick={viewTodaysPack} disabled={busy}>
          {busy ? 'Loading…' : 'See today\u2019s pack (next pack tomorrow)'}
        </button>
      )}
      {err && <p className="eng-err">{err}</p>}
      {pack && (
        <>
          <div className="eng-pack">
            {pack.cards.map((c) => (
              <button key={c.id} className="eng-pack-card" onClick={() => onDetail?.(c)}>
                {pack.images[c.id]
                  ? <img src={pack.images[c.id]} alt={cardDisplayName(c)} />
                  : <span className="eng-noimg">No image</span>}
                <span className="eng-pack-name">{cardDisplayName(c)}</span>
                <span className="eng-muted">
                  {priceNum(pack.prices[c.id]) ? fmtPrice(priceNum(pack.prices[c.id])) : 'No recent sale'}
                  {pack.newIds.has(c.id) ? ' · NEW' : ''}{pack.dupIds.has(c.id) ? ` · duplicate +${VIRTUAL_DUP_XP} XP` : ''}
                </span>
              </button>
            ))}
          </div>
          {pack.xpEarned > 0 && <p className="eng-muted">Duplicates converted to +{pack.xpEarned} virtual-binder XP.</p>}
        </>
      )}
      {binderCards.length > 0 && (
        <>
          <button className="eng-btn" onClick={() => setShowBinder((v) => !v)}>
            {showBinder ? 'Hide' : 'Show'} virtual binder ({binderCards.length})
          </button>
          {showBinder && (
            <div className="eng-binder">
              {binderCards.map(({ card, count }) => (
                <button key={card.id} className="eng-binder-row" onClick={() => onDetail?.(card)}>
                  <span>{cardDisplayName(card)}</span>
                  <span className="eng-muted">{card.category || ''}{count > 1 ? ` · ×${count}` : ''}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- share card
async function drawShareCard({ card, price, rank, badge, imageUrl }) {
  const W = 1080; const H = 1350
  const render = async (withImage) => {
    const canvas = document.createElement('canvas')
    canvas.width = W; canvas.height = H
    const ctx = canvas.getContext('2d')
    const grad = ctx.createLinearGradient(0, 0, W, H)
    grad.addColorStop(0, '#160b2e'); grad.addColorStop(0.35, '#4c1d95')
    grad.addColorStop(0.65, '#0e7490'); grad.addColorStop(1, '#831843')
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H)
    // Iridescent sheen bands
    ctx.globalAlpha = 0.16
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = ['#a78bfa', '#67e8f9', '#f9a8d4', '#fde68a', '#86efac'][i]
      ctx.beginPath()
      ctx.ellipse(W * (0.15 + i * 0.18), H * (0.1 + i * 0.05), 420, 90, -0.6, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'
    ctx.font = '700 54px system-ui, sans-serif'
    ctx.fillText('✨ Slabracadabra!', W / 2, 110)
    ctx.font = '400 34px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)'
    ctx.fillText('IridesMint', W / 2, 162)

    // Card image panel (or placeholder)
    const px = 240; const py = 210; const pw = 600; const ph = 700
    ctx.fillStyle = 'rgba(0,0,0,.45)'
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 28); ctx.fill()
    let drew = false
    if (withImage && imageUrl) {
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image(); i.crossOrigin = 'anonymous'
          i.onload = () => resolve(i); i.onerror = reject; i.src = imageUrl
        })
        const scale = Math.max(pw / img.width, ph / img.height)
        const dw = img.width * scale; const dh = img.height * scale
        ctx.save(); ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 28); ctx.clip()
        ctx.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh)
        ctx.restore(); drew = true
      } catch { /* fall through to placeholder */ }
    }
    if (!drew) {
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = '600 120px system-ui, sans-serif'
      ctx.fillText('🍃', W / 2, py + ph / 2 + 40)
    }
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 28); ctx.stroke()

    ctx.fillStyle = '#fff'; ctx.font = '800 58px system-ui, sans-serif'
    const name = cardDisplayName(card)
    ctx.fillText(name.length > 30 ? `${name.slice(0, 29)}…` : name, W / 2, 1010, W - 120)
    const sub = [card?.category, card?.variant || card?.parallel].filter(Boolean).join(' · ')
    if (sub) { ctx.font = '400 36px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillText(sub, W / 2, 1065, W - 120) }
    const value = priceNum(price)
    ctx.font = '800 72px system-ui, sans-serif'; ctx.fillStyle = '#fde68a'
    ctx.fillText(value ? fmtPrice(value) : 'Priceless (to me)', W / 2, 1160)
    ctx.font = '600 38px system-ui, sans-serif'; ctx.fillStyle = '#fff'
    ctx.fillText([rank, badge].filter(Boolean).join(' · ') || 'Collector on IridesMint', W / 2, 1230, W - 120)
    ctx.font = '400 28px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.6)'
    ctx.fillText('iridesmint — scan · identify · price', W / 2, 1300)
    return canvas
  }
  const toBlob = (canvas) => new Promise((resolve, reject) => {
    try { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/png') }
    catch (e) { reject(e) } // tainted canvas (CORS) lands here
  })
  try { return await toBlob(await render(true)) }
  catch { return toBlob(await render(false)) } // redraw without the photo rather than fail
}

/** Standalone: mount in card detail / profile. price: number or price row. */
export function ShareCardButton({ card, price, rank, badge, imageUrl }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  async function make() {
    if (busy) return
    setBusy(true); setMsg('')
    try {
      const blob = await drawShareCard({ card, price, rank, badge, imageUrl })
      const file = new File([blob], shareFileName(card), { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Slabracadabra!', text: `${cardDisplayName(card)} on IridesMint` })
        setMsg('Shared!')
      } else {
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url; a.download = file.name; a.click()
        setTimeout(() => URL.revokeObjectURL(url), 4000)
        setMsg('Share card downloaded.')
      }
    } catch (e) {
      if (e?.name !== 'AbortError') setMsg('Could not make the share card on this device.')
    } finally { setBusy(false) }
  }
  return (
    <span className="eng-share">
      <button className="eng-btn" onClick={make} disabled={busy}>
        {busy ? 'Making card…' : '✨ Slabracadabra share card'}
      </button>
      {msg && <span className="eng-muted"> {msg}</span>}
    </span>
  )
}

// ---------------------------------------------------------------- grading estimator
/** Standalone: mount in card detail. price: raw value (number or price row). */
export function GradingEstimator({ card, price }) {
  const [leftPct, setLeftPct] = useState(50)
  const [topPct, setTopPct] = useState(50)
  const [corners, setCorners] = useState('sharp')
  const [edges, setEdges] = useState('sharp')
  const [surface, setSurface] = useState('sharp')
  const [fee, setFee] = useState('25')
  const [gradedValue, setGradedValue] = useState('')

  const est = useMemo(
    () => estimateGrade({ leftPct, topPct, corners, edges, surface }),
    [leftPct, topPct, corners, edges, surface],
  )
  const raw = priceNum(price)
  const roi = gradingRoi({ rawPrice: raw, gradedValue, fee })

  const select = (label, value, set) => (
    <label className="eng-field">{label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {CONDITION_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
      </select>
    </label>
  )
  return (
    <section className="eng-card">
      <h3>Grading estimator</h3>
      <p className="eng-note">
        Judge your copy{card ? ` of ${cardDisplayName(card)}` : ''} honestly. This is an
        <b> estimate only — never a promised grade</b>. Graders see the card in hand; we don\u2019t.
      </p>
      <label className="eng-field">Centering left / right — left border is {leftPct}% ({leftPct}/{100 - leftPct})
        <input type="range" min="20" max="80" value={leftPct} onChange={(e) => setLeftPct(Number(e.target.value))} />
      </label>
      <label className="eng-field">Centering top / bottom — top border is {topPct}% ({topPct}/{100 - topPct})
        <input type="range" min="20" max="80" value={topPct} onChange={(e) => setTopPct(Number(e.target.value))} />
      </label>
      {select('Corners', corners, setCorners)}
      {select('Edges', edges, setEdges)}
      {select('Surface', surface, setSurface)}
      <div className="eng-result">
        <b>Estimated grade: {est.low} – {est.high}</b>
        <span className="eng-muted"> confidence {est.confidenceLabel} ({Math.round(est.confidence * 100)}%) · limited by {est.limitingFactor?.toLowerCase()}</span>
      </div>
      <label className="eng-field">Grading fee ($, incl. shipping both ways if you like)
        <input type="number" min="0" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
      </label>
      <label className="eng-field">What would it sell for at ~{est.mid}? ($, optional — check recent graded sales)
        <input type="number" min="0" inputMode="decimal" placeholder="e.g. 120" value={gradedValue} onChange={(e) => setGradedValue(e.target.value)} />
      </label>
      {raw != null && roi.breakEven != null && (
        <p className="eng-note">
          Raw value {fmtPrice(raw)} + fee {fmtPrice(Number(fee) || 0)} = break-even graded value <b>{fmtPrice(roi.breakEven)}</b>.
          {roi.net != null && (roi.worthIt
            ? ` At ${fmtPrice(Number(gradedValue))} graded you\u2019d be ~${fmtPrice(roi.net)} ahead — if it hits the estimate. If it grades low, that math flips fast.`
            : ` At ${fmtPrice(Number(gradedValue))} graded you\u2019d lose ~${fmtPrice(Math.abs(roi.net))} — grading this copy doesn\u2019t pay on these numbers.`)}
        </p>
      )}
      {raw == null && <p className="eng-note">No raw price on file for this card, so no ROI math — compare the fee against recent graded sales yourself.</p>}
    </section>
  )
}

// ---------------------------------------------------------------- trade matching
export function TradeMatching({ collection, wishlist, onDetail }) {
  const [priceMap, setPriceMap] = useState({})
  const [wishCards, setWishCards] = useState(null) // resolved card rows by id
  const [err, setErr] = useState('')

  const rawWishlist = wishlist ?? loadJSON(KEYS.wishlist, [])
  const duplicates = useMemo(() => duplicatesFromCollection(collection, priceMap), [collection, priceMap])
  const wants = useMemo(() => {
    const base = normalizeWishlist(rawWishlist, priceMap)
    return base.map((w) => ({ ...w, card: wishCards?.[w.card.id] || w.card }))
  }, [rawWishlist, priceMap, wishCards]) // eslint-disable-line react-hooks/exhaustive-deps
  const suggestions = useMemo(() => tradeSuggestions(duplicates, wants), [duplicates, wants])

  useEffect(() => {
    let live = true
    const dupIds = duplicatesFromCollection(collection).map((d) => d.card.id)
    const wantIds = normalizeWishlist(rawWishlist).map((w) => w.card.id)
    const ids = [...new Set([...dupIds, ...wantIds])]
    if (!ids.length) return undefined
    ;(async () => {
      try {
        const [prices, cards] = await Promise.all([
          getLatestPrices(ids).catch(() => ({})),
          getCardsByIds(wantIds).catch(() => []),
        ])
        if (!live) return
        setPriceMap(prices)
        setWishCards(Object.fromEntries(cards.map((c) => [c.id, c])))
      } catch (e) { if (live) setErr(e.message) }
    })()
    return () => { live = false }
  }, [collection]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="eng-card">
      <h3>Trade matching</h3>
      <p className="eng-note">
        Preview from your own data: spare duplicates (quantity over 1) balanced against your wishlist
        by recent sale price. <b>Live matching with other collectors arrives with the marketplace</b> —
        nothing here sends an offer to anyone yet.
      </p>
      {err && <p className="eng-err">{err}</p>}
      {duplicates.length === 0 && <p className="eng-muted">No duplicates yet — save a second copy of a card (quantity 2+) and it becomes trade bait here.</p>}
      {duplicates.length > 0 && wants.length === 0 && <p className="eng-muted">You have {duplicates.length} duplicate{duplicates.length === 1 ? '' : 's'} ready to trade. Add cards to your wishlist and balanced swaps will show up here.</p>}
      {suggestions.map((s, i) => (
        <div key={i} className="eng-trade">
          <button className="eng-trade-side" onClick={() => onDetail?.(s.give.card)}>
            <span className="eng-muted">You give (spare ×{s.give.spare})</span>
            <b>{cardDisplayName(s.give.card)}</b>
            <span>{s.giveValue ? fmtPrice(s.giveValue) : 'No recent sale'}</span>
          </button>
          <span className="eng-trade-mid">⇄<small>{s.fairness}{s.diff != null && s.diff !== 0 ? ` (${s.diff > 0 ? '+' : ''}${fmtPrice(s.diff)} to you)` : ''}</small></span>
          <button className="eng-trade-side" onClick={() => onDetail?.(s.get.card)}>
            <span className="eng-muted">You get (wishlist)</span>
            <b>{cardDisplayName(s.get.card)}</b>
            <span>{s.getValue ? fmtPrice(s.getValue) : 'No recent sale'}</span>
          </button>
          {s.giveValue != null && s.getValue != null && (
            <TradeFairnessMeter giveItems={[{ price: s.giveValue }]} getItems={[{ price: s.getValue }]} />
          )}
        </div>
      ))}
      <TradeFairnessBuilder duplicates={duplicates} wants={wants} nameOf={cardDisplayName} />
      {duplicates.length > 0 && wants.length > 0 && suggestions.length === 0 && (
        <p className="eng-muted">No value-balanced swaps right now — your duplicates and wishlist are too far apart in price. A multi-card bundle could bridge it once live trading opens.</p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- meetup safety
export function MeetupSafety() {
  const [state, setState] = useState(() => loadJSON(KEYS.meetup, { checked: {}, contactName: '', contactPhone: '', spot: '' }))
  const [minutes, setMinutes] = useState(30)
  const [secondsLeft, setSecondsLeft] = useState(null)
  const timer = useRef(null)
  const progress = checklistProgress(state.checked)

  useEffect(() => () => clearInterval(timer.current), [])
  function update(patch) {
    const next = { ...state, ...patch }
    setState(next); saveJSON(KEYS.meetup, next)
  }
  function startTimer() {
    clearInterval(timer.current)
    setSecondsLeft(minutes * 60)
    timer.current = setInterval(() => {
      setSecondsLeft((s) => {
        if (s == null || s <= 1) { clearInterval(timer.current); return 0 }
        return s - 1
      })
    }, 1000)
  }
  const mmss = secondsLeft == null ? null
    : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
  const smsBody = encodeURIComponent(
    `Hey ${state.contactName || 'there'} — I'm meeting someone for a card trade${state.spot ? ` at ${state.spot}` : ''}. ` +
    `Starting my check-in timer now (${minutes} min). If I don't message you after, please check on me.`,
  )

  return (
    <section className="eng-card">
      <h3>Local meetup safety</h3>
      <p className="eng-note">For in-person trades and sales. Two minutes of setup beats every horror story in the hobby.</p>
      <h4>Where to meet</h4>
      {MEETUP_SPOTS.map((s) => (
        <p key={s.type} className="eng-spot"><b>{s.type}.</b> <span className="eng-muted">{s.detail}</span></p>
      ))}
      <h4>Checklist ({progress.done}/{progress.total})</h4>
      {MEETUP_CHECKLIST.map((item) => (
        <label key={item.id} className="eng-check">
          <input
            type="checkbox"
            checked={Boolean(state.checked?.[item.id])}
            onChange={(e) => update({ checked: { ...state.checked, [item.id]: e.target.checked } })}
          />
          <span>{item.label}</span>
        </label>
      ))}
      {progress.complete && <p className="eng-note">All set. Trust your gut anyway — walking away is always free.</p>}
      <h4>Trusted contact &amp; check-in timer</h4>
      <label className="eng-field">Trusted contact name
        <input value={state.contactName} onChange={(e) => update({ contactName: e.target.value })} placeholder="e.g. Mom" />
      </label>
      <label className="eng-field">Their phone (stored only on this device)
        <input value={state.contactPhone} onChange={(e) => update({ contactPhone: e.target.value })} placeholder="555-0100" inputMode="tel" />
      </label>
      <label className="eng-field">Meeting spot (for the message)
        <input value={state.spot} onChange={(e) => update({ spot: e.target.value })} placeholder="e.g. police safe-exchange zone, 5th St" />
      </label>
      <label className="eng-field">Check in within
        <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          {[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}
        </select>
      </label>
      <div className="eng-row">
        <button className="eng-btn eng-btn-primary" onClick={startTimer}>
          {secondsLeft == null ? 'Start check-in timer' : 'Restart timer'}
        </button>
        {state.contactPhone && (
          <a className="eng-btn eng-btn-link" href={`sms:${state.contactPhone.replace(/[^\d+]/g, '')}?&body=${smsBody}`}>
            Text my contact
          </a>
        )}
      </div>
      {mmss && (
        <p className={secondsLeft === 0 ? 'eng-err' : 'eng-note'}>
          {secondsLeft === 0
            ? 'Timer done — message your trusted contact now so they know you\u2019re okay.'
            : `Check in within ${mmss}. This timer runs on this device only — it does not notify anyone by itself, so send that text.`}
        </p>
      )}
      <h4>Red flags — walk away if you see</h4>
      <ul className="eng-flags">
        {MEETUP_RED_FLAGS.map((f) => <li key={f}>{f}</li>)}
      </ul>
    </section>
  )
}

// ---------------------------------------------------------------- hub
export default function EngageHub({ collection, onDetail }) {
  const [tab, setTab] = useState('pack')
  const tabs = [
    ['pack', 'Season Zero packs'],
    ['trade', 'Trades'],
    ['meetup', 'Meetup safety'],
  ]
  return (
    <div className="eng-hub">
      <h2>Engage</h2>
      <div className="eng-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'pack' && <><SeasonZeroPacks /><DailyPack collection={collection} onDetail={onDetail} /></>}
      {tab === 'trade' && <TradeMatching collection={collection} onDetail={onDetail} />}
      {tab === 'meetup' && <MeetupSafety />}
    </div>
  )
}
export { EngageHub }
