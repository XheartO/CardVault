import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getCategories, countCardsInCategory, getCategoryCards, getCardImage, imageUrl,
  getLatestPrices, fmtPrice,
} from './supabase'
import { GROUPS, groupKeyOf, categoriesForFilter, roundRobin } from './categories'

// Home content below the top bar. Sports and Pokémon get shelves of the same
// size and the same heading level; every card, count and price is a live row —
// nothing is invented, and nothing is for sale (CardVault has no marketplace).

const SHELF_SIZE = 6

function Thumb({ cardId }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    getCardImage(cardId).then((r) => { if (live && r) setSrc(imageUrl(r.storage_path)) }).catch(() => {})
    return () => { live = false }
  }, [cardId])
  return src ? <img className="spot-img" src={src} alt="" loading="lazy" /> : <span className="thumb-missing spot-img">No photo</span>
}

function pills(card) {
  const out = []
  if (card.is_rookie) out.push('RC')
  if (card.is_auto) out.push('AU')
  if (card.is_relic) out.push('Relic')
  return out
}

/** Which shelves to show for a Home filter value. */
export function shelvesFor(categories, filter) {
  const picked = categoriesForFilter(categories, filter)
  if (!filter || filter === 'all') {
    const sports = picked.filter((c) => groupKeyOf(c) === 'sports')
    const pokemon = picked.filter((c) => c.slug === 'pokemon')
    const otherTcg = picked.filter((c) => groupKeyOf(c) === 'tcg' && c.slug !== 'pokemon')
    return [
      { key: 'sports', title: 'Sports cards', cats: sports },
      { key: 'pokemon', title: 'Pokémon', cats: pokemon },
      { key: 'tcg', title: 'More trading card games', cats: otherTcg },
    ].filter((s) => s.cats.length)
  }
  if (filter === 'sports' || filter === 'tcg') {
    return picked.map((c) => ({ key: c.slug, title: c.name, cats: [c], slug: c.slug }))
  }
  return picked.map((c) => ({ key: c.slug, title: c.name, cats: [c], slug: c.slug, size: SHELF_SIZE * 2 }))
}

export default function HomeFeed({ filter, onDetail, onOpenCategory, collectionCount, onScan, onOpenCollection }) {
  const [categories, setCategories] = useState(null)
  const [counts, setCounts] = useState({})
  const [cardsBySlug, setCardsBySlug] = useState({})
  const [prices, setPrices] = useState({})
  const asked = useRef(new Set())

  useEffect(() => {
    let live = true
    getCategories().then((c) => { if (live) setCategories(c) }).catch(() => { if (live) setCategories([]) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!categories) return
    let live = true
    categories.forEach((c) => {
      countCardsInCategory(c.slug).then((n) => { if (live) setCounts((m) => ({ ...m, [c.slug]: n })) }).catch(() => {})
    })
    return () => { live = false }
  }, [categories])

  const shelves = useMemo(() => (categories ? shelvesFor(categories, filter) : []), [categories, filter])

  // Load cards for every category a visible shelf needs, once each.
  useEffect(() => {
    let live = true
    for (const sh of shelves) {
      for (const c of sh.cats) {
        if (asked.current.has(c.slug)) continue
        asked.current.add(c.slug)
        getCategoryCards(c.slug, SHELF_SIZE * 2).then(async (rows) => {
          if (!live) return
          setCardsBySlug((m) => ({ ...m, [c.slug]: rows }))
          const p = await getLatestPrices(rows.map((r) => r.id)).catch(() => ({}))
          if (live) setPrices((m) => ({ ...m, ...p }))
        }).catch(() => { if (live) setCardsBySlug((m) => ({ ...m, [c.slug]: [] })) })
      }
    }
    return () => { live = false }
  }, [shelves])

  if (!categories) return <p className="muted">Loading the catalog…</p>
  if (categories.length === 0) return <p className="muted">The catalog is unavailable right now.</p>

  const groups = GROUPS.map((g) => ({ ...g, cats: categories.filter((c) => groupKeyOf(c) === g.key) })).filter((g) => g.cats.length)
  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  return (
    <div className="home-feed">
      {/* Category quick-jump: every category, grouped, with live counts */}
      {groups.map((g) => (
        <div key={g.key} className="cat-group">
          <h2>{g.label}</h2>
          <div className="cat-chips">
            {g.cats.map((c) => (
              <button key={c.slug} className="cat-chip" onClick={() => onOpenCategory(c.slug)}>
                <b>{c.name}</b>
                <span className="muted">{counts[c.slug] != null ? `${counts[c.slug].toLocaleString()} cards` : '…'}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      {/* Spotlight shelves — same size, same heading level, sports and Pokémon side by side in the order */}
      <div className="spot-head"><h2>Spotlight</h2><span className="muted small">{total ? `${total.toLocaleString()} cards in the catalog` : ''}</span></div>
      {shelves.map((sh) => {
        const lists = sh.cats.map((c) => cardsBySlug[c.slug])
        const loaded = lists.every((l) => Array.isArray(l))
        const cards = loaded ? roundRobin(lists, sh.size || SHELF_SIZE) : []
        return (
          <section key={sh.key} className="shelf" aria-label={sh.title}>
            <div className="spot-head">
              <h3>{sh.title}</h3>
              <button className="view-all" onClick={() => onOpenCategory(sh.slug || (sh.key === 'sports' ? 'group:sports' : sh.key === 'tcg' ? 'group:tcg' : sh.key))}>Browse</button>
            </div>
            {!loaded && <p className="muted">Loading…</p>}
            {loaded && cards.length === 0 && <p className="muted">No cards to show yet.</p>}
            {cards.length > 0 && (
              <div className="browse-row">
                {cards.map((c) => (
                  <button key={c.id} className="spot-tile row-tile" onClick={() => onDetail(c)}>
                    <span className="spot-img-wrap">
                      <Thumb cardId={c.id} />
                      {pills(c).length > 0 && <span className="spot-pills">{pills(c).map((p) => <span key={p} className="spot-pill">{p}</span>)}</span>}
                    </span>
                    <span className="spot-set">{c.set_name || ''}</span>
                    <span className="spot-name">#{c.card_number} {c.subject_name || c.name}</span>
                    {prices[c.id]?.sale_price && <span className="spot-price">Latest sale {fmtPrice(prices[c.id].sale_price)}</span>}
                  </button>
                ))}
              </div>
            )}
          </section>
        )
      })}

      <button className="coll-snap" onClick={collectionCount > 0 ? onOpenCollection : onScan}>
        <span><b>{collectionCount > 0 ? `${collectionCount} card${collectionCount === 1 ? '' : 's'} in your collection` : 'Start your collection'}</b><br />
          <span className="muted">{collectionCount > 0 ? 'Open your collection' : 'Scan a card to add it — sports or trading card games'}</span></span>
        <span>›</span>
      </button>
    </div>
  )
}
