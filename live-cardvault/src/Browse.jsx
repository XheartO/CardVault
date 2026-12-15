import { useEffect, useRef, useState } from 'react'
import {
  getCategories, countCardsInCategory, getCardsByCategory, getFrontImages,
  getLatestPrices, fmtPrice,
} from './supabase'

// Shared browsing pieces for Home and Explore. Everything shown is a live row:
// category names and counts, cards and photos, recorded sales. Nothing is invented.

let categoriesCache = null

/** Categories with live card counts, biggest first. */
export function useCategories() {
  const [cats, setCats] = useState(categoriesCache)
  useEffect(() => {
    if (categoriesCache) return
    let live = true
    getCategories().then(async (rows) => {
      const withCounts = await Promise.all(rows.map(async (c) => ({ ...c, count: await countCardsInCategory(c.slug).catch(() => 0) })))
      withCounts.sort((a, b) => b.count - a.count)
      categoriesCache = withCounts.filter((c) => c.count > 0)
      if (live) setCats(categoriesCache)
    }).catch(() => { if (live) setCats([]) })
    return () => { live = false }
  }, [])
  return cats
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
        {image ? <img className="spot-img" src={image} alt="" loading="lazy" /> : <span className="thumb-missing spot-img">No photo</span>}
        {card.is_rookie && <span className="spot-pills"><span className="spot-pill">RC</span></span>}
      </span>
      <span className="spot-set">{card.set_name || ''}</span>
      <span className="spot-name">#{card.card_number} {card.subject_name || card.name}</span>
      {price?.sale_price && <span className="spot-price">Latest sale {fmtPrice(price.sale_price)}</span>}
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
  const cats = useCategories()
  if (!cats) return <p className="muted">Loading categories…</p>
  return (
    <div className="cat-grid">
      {cats.map((c) => (
        <button key={c.slug} className={`cat-tile${active === c.slug ? ' on' : ''}`} onClick={() => onPick(c)}>
          <b>{c.name}</b>
          <span className="muted">{c.count.toLocaleString()} cards</span>
        </button>
      ))}
    </div>
  )
}
