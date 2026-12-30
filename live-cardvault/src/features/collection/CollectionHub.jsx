// CollectionHub — set completion, collection value graph, price alerts.
// Lane B of the "add everything" build; coordinator mounts this and wires
// onDetail. Real data: collection + latest prices come in as props, set
// totals / set cards / sales / front images are fetched live via supabase.js.
// Local-only (this browser): wishlist, price alerts, daily value snapshots.
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getSets, countCardsInSet, getCardsForSet, getFrontImages, getLatestPrices, signScanPhotoPaths,
  getSales, displaySetName, cardNumberSort, fmtPrice, fmtDate,
} from '../../supabase.js'
import {
  WISHLIST_EVENT, cardOf, cardIdOf, priceOf,
  getWishlist, addToWishlist, removeFromWishlist,
  groupCollectionBySet, missingCards,
  collectionValue, categorySplit, moversFromSales,
  getValueSnapshots, recordValueSnapshot, chartPoints, todayKey,
  getPriceAlerts, addPriceAlert, removePriceAlert, evaluatePriceAlerts,
} from './intelligence.js'
import './collection.css'
import { collectionPhotoPaths } from '../../collectionPhotos.js'
import { SetHeatMap } from '../dec18/Dec18.jsx'
import { wishlistDropAlertInputs, snapshotDelta } from '../dec18/dec18.js'
import { EMPTY_STATES } from '../../emptyStates.js'

const GRID_CAP = 300 // render cap for huge sets; counts stay exact
const MOVERS_CARDS = 12 // sales lookups are one request per card — keep it bounded

const cardLabel = (card, fallbackId) =>
  `#${card?.card_number ?? '—'} ${card?.subject_name || card?.name || (fallbackId != null ? `Card ${fallbackId}` : 'Card')}`

export default function CollectionHub({ collection = null, prices = {}, onDetail } = {}) {
  const [sets, setSets] = useState([])
  const [totals, setTotals] = useState({})
  const [setsErr, setSetsErr] = useState('')
  const [openSetId, setOpenSetId] = useState(null)
  const [setCards, setSetCards] = useState({}) // setId -> catalog rows
  const [fronts, setFronts] = useState({}) // cardId -> image url
  const [userFronts, setUserFronts] = useState({}) // cardId -> owner's scan photo url (0048)
  const [wishlist, setWishlist] = useState(() => getWishlist())
  const [snapshots, setSnapshots] = useState(() => getValueSnapshots())
  const [salesByCard, setSalesByCard] = useState(null)
  const [alerts, setAlerts] = useState(() => getPriceAlerts())
  const [alertPrices, setAlertPrices] = useState({})
  const [alertErr, setAlertErr] = useState('')
  const [form, setForm] = useState({ cardKey: '', manualId: '', manualName: '', thresholdPct: '', targetPrice: '', direction: 'either' })
  const snapshotDone = useRef(false)

  const items = collection || []
  const value = useMemo(() => collectionValue(items, prices), [items, prices])
  const groups = useMemo(
    () => groupCollectionBySet(items, { sets, totals }),
    [items, sets, totals],
  )
  const split = useMemo(() => categorySplit(items, prices), [items, prices])
  const movers = useMemo(
    () => (salesByCard ? moversFromSales(items, salesByCard) : { gainers: [], losers: [] }),
    [items, salesByCard],
  )
  const mergedPrices = useMemo(() => ({ ...alertPrices, ...prices }), [alertPrices, prices])
  const evaluated = useMemo(() => evaluatePriceAlerts(alerts, mergedPrices), [alerts, mergedPrices])
  const triggered = evaluated.filter((a) => a.status === 'triggered')
  const wishlistedIds = useMemo(() => new Set(wishlist.map((w) => String(w.cardId))), [wishlist])

  // Distinct owned cards for the alert picker, most valuable first.
  const ownedCards = useMemo(() => {
    const byId = new Map()
    for (const item of items) {
      const cid = cardIdOf(item)
      if (cid != null && !byId.has(String(cid))) byId.set(String(cid), cardOf(item))
    }
    return [...byId.values()].sort((a, b) => (priceOf(prices, b.id) || 0) - (priceOf(prices, a.id) || 0))
  }, [items, prices])

  // Set names + live totals for the sets actually owned.
  const ownedSetIds = useMemo(
    () => [...new Set(items.map((i) => cardOf(i).set_id).filter((id) => id != null))],
    [items],
  )
  const ownedSetKey = ownedSetIds.join(',')
  useEffect(() => {
    if (!ownedSetIds.length) return
    let live = true
    ;(async () => {
      try {
        const [allSets, counts] = await Promise.all([
          getSets().catch(() => []),
          Promise.all(ownedSetIds.map(async (id) => [id, await countCardsInSet(id).catch(() => null)])),
        ])
        if (!live) return
        setSets(allSets)
        setTotals(Object.fromEntries(counts.filter(([, n]) => n != null)))
      } catch (e) {
        if (live) setSetsErr(`Could not load set totals: ${e.message}`)
      }
    })()
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownedSetKey])

  // Owner's own scan photos for owned tiles (0048), catalog as fallback.
  const userPhotoKey = items.map((i) => collectionPhotoPaths(i).front || '').join(',')
  useEffect(() => {
    const paths = items.map((i) => collectionPhotoPaths(i).front).filter(Boolean)
    if (!paths.length) return
    let live = true
    signScanPhotoPaths(paths).then((signed) => {
      if (!live) return
      const byCard = {}
      for (const it of items) {
        const path = collectionPhotoPaths(it).front
        const cid = cardIdOf(it)
        if (path && signed[path] && cid != null && !byCard[cid]) byCard[cid] = signed[path]
      }
      setUserFronts(byCard)
    }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userPhotoKey])

  // Keep the wishlist in sync if another lane/component changes it.
  useEffect(() => {
    const sync = () => setWishlist(getWishlist())
    window.addEventListener(WISHLIST_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(WISHLIST_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  // Snapshot today's real value once collection + prices are in. Only when
  // at least one card is priced — a $0 point would fake a crash later.
  useEffect(() => {
    if (snapshotDone.current || !collection || value.pricedCount === 0) return
    snapshotDone.current = true
    setSnapshots(recordValueSnapshot({
      date: todayKey(),
      value: value.total,
      pricedCount: value.pricedCount,
      unpricedCount: value.unpricedCount,
    }))
  }, [collection, value])

  // Gainers/losers: recorded sales for the most valuable owned cards.
  useEffect(() => {
    if (!ownedCards.length) return
    let live = true
    const ids = ownedCards.slice(0, MOVERS_CARDS).map((c) => c.id)
    Promise.all(ids.map(async (id) => [id, await getSales(id, 5).catch(() => [])]))
      .then((rows) => { if (live) setSalesByCard(Object.fromEntries(rows)) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownedCards.map((c) => c.id).join(',')])

  // Alerts can watch cards outside the collection — fetch their latest prices.
  useEffect(() => {
    const missing = alerts.map((a) => a.cardId).filter((id) => !(id in prices) && !(id in alertPrices))
    if (!missing.length) return
    let live = true
    getLatestPrices(missing)
      .then((rows) => { if (live) setAlertPrices((prev) => ({ ...prev, ...rows })) })
      .catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts, prices])

  async function toggleSet(group) {
    if (openSetId === group.setId) { setOpenSetId(null); return }
    setOpenSetId(group.setId)
    if (group.setId == null || setCards[group.setId]) return
    try {
      const rows = (await getCardsForSet(group.setId))
        .sort((a, b) => cardNumberSort(a.card_number, b.card_number))
      setSetCards((prev) => ({ ...prev, [group.setId]: rows }))
      const imgs = await getFrontImages(rows.slice(0, GRID_CAP).map((c) => c.id)).catch(() => ({}))
      setFronts((prev) => ({ ...prev, ...imgs }))
    } catch (e) {
      setSetsErr(`Could not load that set: ${e.message}`)
    }
  }

  function toggleWishlist(card, group) {
    if (wishlistedIds.has(String(card.id))) {
      setWishlist(removeFromWishlist(card.id))
    } else {
      setWishlist(addToWishlist({
        cardId: card.id,
        name: card.subject_name || card.name || '',
        setId: card.set_id ?? group?.setId ?? null,
        setName: card.set_name || group?.setName || '',
        cardNumber: card.card_number ?? null,
        source: 'set-completion',
      }))
    }
  }

  function wishlistAllMissing(group) {
    const missing = missingCards(setCards[group.setId] || [], group.ownedIds)
    let list = wishlist
    for (const card of missing) {
      list = addToWishlist({
        cardId: card.id,
        name: card.subject_name || card.name || '',
        setId: card.set_id ?? group.setId,
        setName: card.set_name || group.setName,
        cardNumber: card.card_number ?? null,
        source: 'set-completion',
      })
    }
    setWishlist(list)
  }

  function submitAlert(e) {
    e.preventDefault()
    setAlertErr('')
    const picked = ownedCards.find((c) => String(c.id) === form.cardKey)
    const cardId = picked ? picked.id : form.manualId.trim()
    const name = picked
      ? cardLabel(picked, picked.id)
      : (form.manualName.trim() || (cardId ? `Card ${cardId}` : ''))
    try {
      const alert = addPriceAlert({
        cardId,
        name,
        thresholdPct: form.thresholdPct,
        targetPrice: form.targetPrice,
        direction: form.direction,
        baselinePrice: priceOf(mergedPrices, cardId),
      })
      setAlerts(getPriceAlerts())
      setForm({ cardKey: '', manualId: '', manualName: '', thresholdPct: '', targetPrice: '', direction: 'either' })
      if (!(alert.cardId in mergedPrices)) {
        getLatestPrices([alert.cardId])
          .then((rows) => setAlertPrices((prev) => ({ ...prev, ...rows })))
          .catch(() => {})
      }
    } catch (err) {
      setAlertErr(err.message)
    }
  }

  const [watchMsg, setWatchMsg] = useState('')
  async function watchWishlistDrops() {
    setWatchMsg('')
    try {
      const ids = wishlist.map((w) => w.cardId)
      const fetched = ids.length ? await getLatestPrices(ids).catch(() => ({})) : {}
      const allPrices = { ...fetched, ...mergedPrices }
      setAlertPrices((prev) => ({ ...prev, ...fetched }))
      const { inputs, skippedNoPrice } = wishlistDropAlertInputs(wishlist, alerts, allPrices, 10)
      for (const input of inputs) addPriceAlert(input)
      setAlerts(getPriceAlerts())
      setWatchMsg(inputs.length
        ? `Watching ${inputs.length} wishlist card${inputs.length === 1 ? '' : 's'} for a 10% drop (in-app only, checked when you open IridesMint).${skippedNoPrice.length ? ` ${skippedNoPrice.length} skipped — no sale price yet.` : ''}`
        : skippedNoPrice.length
          ? 'No wishlist card has a recorded sale price yet, so there is no honest baseline to watch from.'
          : 'Every wishlist card is already being watched.')
    } catch (e) { setWatchMsg(`Could not set up wishlist alerts: ${e.message}`) }
  }

  const chart = chartPoints(snapshots, { width: 320, height: 120, padding: 10 })
  const firstSnap = snapshots[0]
  const lastSnap = snapshots.at(-1)
  const like = snapshotDelta(snapshots) // like-for-like only: adding a card is not a gain
  const snapDelta = like ? like.delta : null

  if (!collection) return <div className="ch"><p className="muted">Loading your collection…</p></div>

  return (
    <div className="ch">
      {/* ---- Collection value graph ---- */}
      <section className="ch-panel" aria-label="Collection value">
        <div className="ch-head">
          <h2>Collection value</h2>
          <b className="ch-value">{value.pricedCount ? fmtPrice(value.total) : '—'}</b>
        </div>
        {value.pricedCount === 0 ? (
          <p className="muted small">
            {items.length
              ? 'None of your cards have a recorded sale price yet, so there is no honest value to graph.'
              : 'Save a card and its recorded sale prices will start your value graph.'}
          </p>
        ) : (
          <>
            {value.unpricedCount > 0 && (
              <p className="muted small">
                {value.unpricedCount} item{value.unpricedCount === 1 ? '' : 's'} without recorded
                sale data {value.unpricedCount === 1 ? 'is' : 'are'} excluded from this value.
              </p>
            )}
            {snapshots.length >= 2 ? (
              <>
                <svg className="ch-chart" viewBox="0 0 320 120" role="img"
                  aria-label={`Value from ${fmtPrice(firstSnap.value)} on ${firstSnap.date} to ${fmtPrice(lastSnap.value)} on ${lastSnap.date}`}>
                  <path d={chart.area} className="ch-chart-area" />
                  <polyline points={chart.line} className="ch-chart-line" />
                  {chart.points.map((p) => (
                    <circle key={p.date} cx={p.x} cy={p.y} r="2.5" className="ch-chart-dot">
                      <title>{`${p.date}: ${fmtPrice(p.value)}`}</title>
                    </circle>
                  ))}
                </svg>
                <p className="muted small">
                  {fmtDate(firstSnap.date)} → {fmtDate(lastSnap.date)}
                  {snapDelta != null ? (
                    <>
                      {' '}· <span className={snapDelta >= 0 ? 'ch-up' : 'ch-down'}>
                        {snapDelta >= 0 ? '+' : '−'}{fmtPrice(Math.abs(snapDelta))}
                      </span>{' '}
                      since {fmtDate(like.from.date)} (same cards, {like.days} recorded days on this device).
                    </>
                  ) : ' · change hidden: your cards changed since the first point, so it would not be a market move.'}
                </p>
              </>
            ) : (
              <p className="muted small">
                Tracking started{lastSnap ? ` ${fmtDate(lastSnap.date)}` : ' today'} — the graph
                appears once there are at least two recorded days. One point is saved per day you
                open your collection, on this device only.
              </p>
            )}
          </>
        )}

        {split.length > 1 && (
          <div className="ch-split" aria-label="Value by category">
            {split.map((row) => (
              <div key={row.category} className="ch-split-row">
                <span className="ch-split-name">{row.category}</span>
                <span className="ch-bar"><span style={{ width: `${Math.max(0, Math.min(100, row.pct))}%` }} /></span>
                <span className="ch-split-val">{row.value ? fmtPrice(row.value) : '—'} · {row.count}</span>
              </div>
            ))}
          </div>
        )}

        {(movers.gainers.length > 0 || movers.losers.length > 0) && (
          <div className="ch-movers">
            {movers.gainers.length > 0 && (
              <div>
                <h3>Gainers</h3>
                {movers.gainers.map((m) => (
                  <p key={m.cardId} className="ch-mover">
                    <span>#{m.cardNumber ?? '—'} {m.name}</span>
                    <span className="ch-up">+{m.changePct.toFixed(1)}% · {fmtPrice(m.latest)}</span>
                  </p>
                ))}
              </div>
            )}
            {movers.losers.length > 0 && (
              <div>
                <h3>Losers</h3>
                {movers.losers.map((m) => (
                  <p key={m.cardId} className="ch-mover">
                    <span>#{m.cardNumber ?? '—'} {m.name}</span>
                    <span className="ch-down">{m.changePct.toFixed(1)}% · {fmtPrice(m.latest)}</span>
                  </p>
                ))}
              </div>
            )}
            <p className="muted small">Latest recorded sale vs the one before it, for your most valuable cards.</p>
          </div>
        )}
      </section>

      {/* ---- Set completion ---- */}
      <section className="ch-panel" aria-label="Set completion">
        <div className="ch-head"><h2>Set completion</h2></div>
        {setsErr && <p className="err small">{setsErr}</p>}
        {groups.length === 0 && <p className="muted small"><b>{EMPTY_STATES.noCompletedSets}</b> No saved cards yet — sets you collect will show their completion here.</p>}
        {groups.length > 0 && groups.some((g) => g.total != null) && !groups.some((g) => g.complete) && <p className="muted small"><b>{EMPTY_STATES.noCompletedSets}</b> No completed sets yet — keep going.</p>}
        <SetHeatMap groups={groups} onPick={(g) => toggleSet(g)} />
        {groups.map((group) => {
          const open = openSetId === group.setId
          const rows = group.setId != null ? setCards[group.setId] : null
          const owned = new Set(group.ownedIds)
          const missing = rows ? missingCards(rows, group.ownedIds) : []
          const title = group.set ? displaySetName(group.set) : group.setName
          return (
            <div key={group.setId ?? 'unknown'} className="ch-set">
              <button type="button" className="ch-set-row" onClick={() => toggleSet(group)} aria-expanded={open}>
                <span className="ch-set-main">
                  <b>{title}</b>
                  <span className="muted small">
                    {group.ownedCount} unique owned
                    {group.total ? ` of ${group.total} · ${group.missingCount} to go` : ' · set total unavailable'}
                    {group.complete ? ' · complete!' : ''}
                  </span>
                  <span className="ch-bar ch-bar-lg" role="progressbar"
                    aria-valuenow={group.pct == null ? undefined : Math.round(group.pct)}
                    aria-valuemin="0" aria-valuemax="100" aria-label={`${title} completion`}>
                    <span style={{ width: `${group.pct == null ? 0 : group.pct}%` }} />
                  </span>
                </span>
                <span className="ch-set-pct">{group.pct == null ? '—' : `${Math.floor(group.pct)}%`}</span>
                <span aria-hidden="true">{open ? '▾' : '›'}</span>
              </button>

              {open && group.setId == null && (
                <p className="muted small">These cards are not linked to a catalog set, so completion can’t be tracked for them.</p>
              )}
              {open && group.setId != null && !rows && <p className="muted small">Loading set…</p>}
              {open && rows && (
                <>
                  <div className="ch-set-actions">
                    <span className="muted small">
                      {missing.length} missing · tap a missing card to wishlist it
                      {rows.length > GRID_CAP ? ` · showing first ${GRID_CAP} of ${rows.length}` : ''}
                    </span>
                    {missing.length > 0 && (
                      <button type="button" className="ch-btn" onClick={() => wishlistAllMissing(group)}>
                        Wishlist all missing
                      </button>
                    )}
                  </div>
                  <div className="ch-grid">
                    {rows.slice(0, GRID_CAP).map((card) => {
                      const isOwned = owned.has(String(card.id))
                      const wished = wishlistedIds.has(String(card.id))
                      return (
                        <button
                          key={card.id}
                          type="button"
                          className={`ch-tile${isOwned ? ' owned' : ' missing'}${wished ? ' wished' : ''}`}
                          aria-pressed={isOwned ? undefined : wished}
                          aria-label={`${cardLabel(card, card.id)} — ${isOwned ? 'owned, view card' : wished ? 'wishlisted, tap to remove' : 'missing, tap to wishlist'}`}
                          onClick={() => (isOwned ? onDetail?.(card) : toggleWishlist(card, group))}
                        >
                          {(isOwned && userFronts[card.id]) || fronts[card.id]
                            ? <img src={(isOwned && userFronts[card.id]) || fronts[card.id]} alt="" loading="lazy" />
                            : <span className="ch-tile-ph">#{card.card_number ?? '—'}</span>}
                          <span className="ch-tile-name">{cardLabel(card, card.id)}</span>
                          <span className="ch-tile-state">{isOwned ? '✓ Owned' : wished ? '♥ Wishlisted' : 'Missing'}</span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )
        })}

        {wishlist.length === 0 && (
          <div className="ch-wishlist">
            <h3>Wishlist</h3>
            <p className="muted small"><b>{EMPTY_STATES.noWatchlist}</b> Open a set above and tap a missing card to wishlist it. Saved on this device only.</p>
          </div>
        )}
        {wishlist.length > 0 && (
          <div className="ch-wishlist">
            <h3>Wishlist ({wishlist.length})</h3>
            {wishlist.map((w) => (
              <p key={w.cardId} className="ch-row">
                <button type="button" className="ch-row-main" onClick={() => onDetail?.({ id: w.cardId, subject_name: w.name, card_number: w.cardNumber, set_id: w.setId, set_name: w.setName })}>
                  #{w.cardNumber ?? '—'} {w.name || `Card ${w.cardId}`}
                  {w.setName ? <span className="muted"> · {w.setName}</span> : null}
                </button>
                <button type="button" className="ch-btn" onClick={() => setWishlist(removeFromWishlist(w.cardId))}>Remove</button>
              </p>
            ))}
            <button type="button" className="ch-btn ch-btn-primary" onClick={watchWishlistDrops}>
              Watch wishlist for 10% price drops
            </button>
            {watchMsg && <p className="muted small" role="status">{watchMsg}</p>}
            <p className="muted small">Saved on this device only. Drop alerts are in-app only — no push notifications yet; they are checked when you open IridesMint.</p>
          </div>
        )}
      </section>

      {/* ---- Price alerts ---- */}
      <section className="ch-panel" aria-label="Price alerts">
        <div className="ch-head"><h2>Price alerts</h2></div>
        <p className="muted small">
          In-app only for now — alerts are checked when you open IridesMint and shown here.
          No push notifications yet. Saved on this device only.
        </p>

        {triggered.length > 0 && (
          <div className="ch-alert-hit" role="status">
            <b>{triggered.length} alert{triggered.length === 1 ? '' : 's'} triggered</b>
            {triggered.map((a) => (
              <p key={a.id}>{a.name || `Card ${a.cardId}`} — now {fmtPrice(a.currentPrice)}. {a.reason}</p>
            ))}
          </div>
        )}

        <form className="ch-form" onSubmit={submitAlert}>
          <label>
            Card from your collection
            <select value={form.cardKey} onChange={(e) => setForm({ ...form, cardKey: e.target.value })}>
              <option value="">— or enter a card ID below —</option>
              {ownedCards.map((card) => (
                <option key={card.id} value={card.id}>
                  {cardLabel(card, card.id)}{priceOf(prices, card.id) ? ` · ${fmtPrice(priceOf(prices, card.id))}` : ''}
                </option>
              ))}
            </select>
          </label>
          {!form.cardKey && (
            <div className="ch-form-2">
              <label>Card ID
                <input inputMode="numeric" value={form.manualId} placeholder="e.g. 12345"
                  onChange={(e) => setForm({ ...form, manualId: e.target.value })} />
              </label>
              <label>Name (optional)
                <input value={form.manualName} placeholder="Card name"
                  onChange={(e) => setForm({ ...form, manualName: e.target.value })} />
              </label>
            </div>
          )}
          <div className="ch-form-2">
            <label>Move of at least (%)
              <input inputMode="decimal" value={form.thresholdPct} placeholder="e.g. 10"
                onChange={(e) => setForm({ ...form, thresholdPct: e.target.value })} />
            </label>
            <label>…or target price ($)
              <input inputMode="decimal" value={form.targetPrice} placeholder="e.g. 250"
                onChange={(e) => setForm({ ...form, targetPrice: e.target.value })} />
            </label>
          </div>
          <label>Direction
            <select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}>
              <option value="either">Either way (move %) / at or below (target)</option>
              <option value="above">Rises to / above</option>
              <option value="below">Falls to / below</option>
            </select>
          </label>
          {alertErr && <p className="err small" role="alert">{alertErr}</p>}
          <button type="submit" className="ch-btn ch-btn-primary">Add alert</button>
        </form>

        {evaluated.length === 0
          ? <p className="muted small">No alerts yet. Add one above and it will be checked against the latest recorded sale price each time you open the app.</p>
          : evaluated.map((a) => (
            <p key={a.id} className={`ch-row${a.status === 'triggered' ? ' ch-row-hit' : ''}`}>
              <span className="ch-row-main">
                <b>{a.name || `Card ${a.cardId}`}</b>
                <span className="muted small">
                  {a.kind === 'pct'
                    ? ` · alert on ${a.direction === 'either' ? '±' : a.direction === 'above' ? '+' : '−'}${a.thresholdPct}%${a.baselinePrice ? ` from ${fmtPrice(a.baselinePrice)}` : ''}`
                    : ` · alert at ${a.direction === 'above' ? '≥' : '≤'} ${fmtPrice(a.targetPrice)}`}
                  {a.currentPrice != null
                    ? ` · latest ${fmtPrice(a.currentPrice)}${a.changePct != null ? ` (${a.changePct >= 0 ? '+' : ''}${a.changePct.toFixed(1)}%)` : ''}`
                    : ` · ${a.reason}`}
                  {a.status === 'triggered' ? ' · triggered' : a.status === 'watching' ? ' · watching' : ''}
                </span>
              </span>
              <button type="button" className="ch-btn" onClick={() => { removePriceAlert(a.id); setAlerts(getPriceAlerts()) }}>
                Remove
              </button>
            </p>
          ))}
      </section>
    </div>
  )
}
