import { useEffect, useRef, useState } from 'react'
import { latestPriceLabel } from './priceBadge.js'
import {
  getCategories, countCardsInCategory, countAllCards, getCardsByCategory, getFrontImages,
  getLatestPrices, fmtPrice,
} from './supabase'
import { LIVE_POLL_MS, LIVE_CONCURRENCY, mergeCategoryCounts, visibleCategories } from './liveCounts'
import { LiveCount } from './LiveCount.jsx'

// Shared browsing pieces for Home and Explore. Everything shown is a live row:
// category names and counts, cards and photos, recorded sales. Nothing is invented.

// ---- Shared live catalog counter store ----
// One poller for the whole app (Home chips, Explore chips/tiles, category
// browser, Home total) so surfaces never disagree and never double-query.
// Every LIVE_POLL_MS it re-reads exact counts: total + one per category,
// staggered LIVE_CONCURRENCY at a time (no query flood under ingest load).
// Pauses while the tab is hidden, refreshes immediately on return, and a
// failed count keeps its last known value instead of blanking.
let liveState = { cats: null, total: null, live: false, updatedAt: null }
const liveSubs = new Set()
let pollTimer = null
let polling = false
let started = false
let liveEnabled = false

function emitLive() { liveSubs.forEach((fn) => fn(liveState)) }

async function staggeredCounts(slugs) {
  const out = {}
  let i = 0
  async function worker() {
    while (i < slugs.length) {
      const slug = slugs[i++]
      out[slug] = await countCardsInCategory(slug).catch(() => null)
    }
  }
  await Promise.all(Array.from({ length: Math.min(LIVE_CONCURRENCY, slugs.length) }, worker))
  return out
}

async function refreshLiveCounts() {
  if (!liveEnabled || polling || (typeof document !== 'undefined' && document.hidden)) return
  polling = true
  try {
    if (!liveState.cats) {
      const rows = await getCategories()
      liveState = { ...liveState, cats: rows.map((c) => ({ ...c, count: null })) }
      emitLive()
    }
    const slugs = liveState.cats.map((c) => c.slug)
    const [fresh, total] = await Promise.all([
      staggeredCounts(slugs),
      countAllCards().catch(() => null),
    ])
    const anyOk = total != null || Object.values(fresh).some((n) => n != null)
    liveState = {
      // Keep zero-count categories in state (hidden at display time via
      // visibleCategories) so they keep being polled and reappear on their
      // own once cards land — filtering here would drop them until reload.
      cats: mergeCategoryCounts(liveState.cats, fresh),
      total: total ?? liveState.total,
      live: anyOk,
      updatedAt: anyOk ? Date.now() : liveState.updatedAt,
    }
    emitLive()
  } catch {
    liveState = { ...liveState, live: false }
    emitLive()
  } finally { polling = false }
}

function onLiveVisibility() {
  if (!liveEnabled) return
  if (!document.hidden) refreshLiveCounts()
  else if (liveState.live) { liveState = { ...liveState, live: false }; emitLive() }
}

function ensureLivePoller() {
  if (started || !liveEnabled) return
  started = true
  refreshLiveCounts()
  pollTimer = setInterval(refreshLiveCounts, LIVE_POLL_MS)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onLiveVisibility)
}

function stopLivePoller() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
  started = false
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onLiveVisibility)
  if (liveState.live) { liveState = { ...liveState, live: false }; emitLive() }
}

/** Whole live catalog state: { cats, total, live, updatedAt }.
 * Member-only: polling does not start until enabled=true (a secured,
 * username-claimed member is inside the app), and stops on sign-out. */
export function useLiveCatalog(enabled = false) {
  const [state, setState] = useState(liveState)
  useEffect(() => {
    liveEnabled = !!enabled
    liveSubs.add(setState)
    setState(liveState)
    if (enabled) ensureLivePoller()
    else stopLivePoller()
    return () => { liveSubs.delete(setState) }
  }, [enabled])
  return state
}

/** Categories with live card counts, biggest first (null while loading).
 * Zero-count categories are hidden (visibleCategories) and reappear
 * automatically once cards land. Until the first poll completes this stays
 * null so an empty category never flashes on screen. */
export function useCategories(enabled = false) {
  const { cats, updatedAt } = useLiveCatalog(enabled)
  if (!cats || updatedAt == null) return null
  return visibleCategories(cats)
}

/** Load a list of cards plus their photos and latest sales. Cards that have a
 * photo come first so a shelf never opens on a row of "No photo". */
export function useShelf(slug, opts) {
  const [state, setState] = useState({ cards: null, images: {}, prices: {}, more: true })
  const offset = useRef(0)
  const key = JSON.stringify([slug, opts])
  const page = opts?.limit || 24

  async function load(reset) {
    if (reset) { offset.current = 0; setState({ cards: null, images: {}, prices: {}, more: true }) }
    try {
      const rows = await getCardsByCategory(slug, { ...opts, limit: page, offset: offset.current })
      offset.current += page
      const [images, prices] = await Promise.all([getFrontImages(rows.map((c) => c.id)), getLatestPrices(rows.map((c) => c.id)).catch(() => ({}))])
      rows.sort((a, b) => (images[b.id] ? 1 : 0) - (images[a.id] ? 1 : 0))
      setState((s) => ({
        cards: [...(reset ? [] : s.cards || []), ...rows],
        images: { ...(reset ? {} : s.images), ...images },
        prices: { ...(reset ? {} : s.prices), ...prices },
        more: rows.length === page,
      }))
    } catch { setState((s) => ({ ...s, cards: s.cards || [], more: false })) }
  }
  useEffect(() => { load(true) /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [key])
  return { ...state, loadMore: () => load(false) }
}

export function CardTile({ card, image, price, onOpen, row }) {
  return (
    <button className={`spot-tile${row ? ' row-tile' : ''}`} onClick={() => onOpen(card)}>
      <span className="spot-img-wrap">
        {image ? <img className="spot-img" src={image} alt={`Front of ${card.subject_name || card.name || 'card'}`}  loading="lazy" /> : <span className="thumb-missing spot-img">No photo</span>}
        {card.is_rookie && <span className="spot-pills"><span className="spot-pill">RC</span></span>}
      </span>
      <span className="spot-set">{card.set_name || ''}</span>
      <span className="spot-name">#{card.card_number} {card.subject_name || card.name}</span>
      {price?.sale_price && <span className="spot-price">{latestPriceLabel(price.sale_type)} {fmtPrice(price.sale_price)}</span>}
    </button>
  )
}

/** Horizontal shelf with a title and an optional "View all". */
export function Shelf({ title, slug, opts, onOpen, onViewAll }) {
  const { cards, images, prices } = useShelf(slug, { limit: 16, ...opts })
  if (cards && cards.length === 0) return null
  return (
    <section className="shelf">
      <div className="spot-head">
        <h2>{title}</h2>
        {onViewAll && <button className="view-all" onClick={onViewAll}>View all</button>}
      </div>
      {!cards
        ? <p className="muted">Loading…</p>
        : <div className="browse-row">{cards.map((c) => <CardTile key={c.id} row card={c} image={images[c.id]} price={prices[c.id]} onOpen={onOpen} />)}</div>}
    </section>
  )
}

/** Paged grid for one category (or everything). */
export function CardGridPaged({ slug, opts, onOpen }) {
  const { cards, images, prices, more, loadMore } = useShelf(slug, { limit: 24, ...opts })
  const [busy, setBusy] = useState(false)
  if (!cards) return <p className="muted">Loading cards…</p>
  if (!cards.length) return <p className="muted">No cards here yet.</p>
  return (
    <div>
      <div className="spot-grid">
        {cards.map((c) => <CardTile key={c.id} card={c} image={images[c.id]} price={prices[c.id]} onOpen={onOpen} />)}
      </div>
      {more && <button className="btn-ghost" disabled={busy} onClick={async () => { setBusy(true); await loadMore(); setBusy(false) }}>{busy ? 'Loading…' : 'Load more'}</button>}
    </div>
  )
}

/** Category tiles: name and live card count. Taps call onPick(category). */
export function CategoryTiles({ onPick, active }) {
  const cats = useCategories(true)
  if (!cats) return <p className="muted">Loading categories…</p>
  return (
    <div className="cat-grid">
      {cats.map((c) => (
        <button key={c.slug} className={`cat-tile${active === c.slug ? ' on' : ''}`} onClick={() => onPick(c)}>
          <b>{c.name}</b>
          <span className="muted"><LiveCount value={c.count} /> cards</span>
        </button>
      ))}
    </div>
  )
}
