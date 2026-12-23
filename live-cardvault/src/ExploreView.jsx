import { useEffect, useRef, useState } from 'react'
import { latestPriceLabel } from './priceBadge.js'
import { Shelf, CardGridPaged, useCategories, useLiveCatalog } from './Browse'
import CategoryBrowser from './CategoryBrowser'
import { categoryPanes, defaultCategoryPane, isSportsCategory } from './categories.js'
import { registerBackHandler } from './navigation.js'
import { CategoryChips } from './features/dec18/Dec18.jsx'
import {
  getSets, countCardsInSet,
  getCardImage, imageUrl, getLatestPrices, getCardById, identifyCard,
  getCardsByIds, getRookieCards, getCardIdsByGrade, fmtPrice, fmtDate, cardNumberSort,
  searchProfiles, listPublicCollectors,
} from './supabase'

// Explore — browse the catalog, CollX Explore layout, CardVault theme.
// Catalog rows are not listings; live listings live in Marketplace beta.
// way to browse real catalog data. No grades, brands, cards or prices are
// ever invented — every tile and count comes from live Supabase rows.

// Plain-text grade tiles — the PSA logo is never reproduced.
const GRADES = ['10', '9', '8', '7']
const GRADE_COMPANY = 'PSA'

function CardThumb({ cardId, className, alt = '' }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    getCardImage(cardId).then((r) => { if (live && r) setSrc(imageUrl(r.storage_path)) })
    return () => { live = false }
  }, [cardId])
  return src ? <img className={className} src={src} alt={alt} loading="lazy" /> : <span className={`thumb-missing ${className || ''}`}>No photo</span>
}

/** Grid of cards with live latest prices; tapping a tile opens its detail. */
function CardGrid({ cards, prices, onDetail }) {
  if (!cards.length) return <p className="muted">No cards loaded yet.</p>
  return (
    <div className="spot-grid">
      {cards.map((c) => (
        <button key={c.id} className="spot-tile" onClick={() => onDetail(c)}>
          <span className="spot-img-wrap">
            <CardThumb cardId={c.id} className="spot-img" alt={`Front of ${c.subject_name || c.name || 'card'}`} />
          </span>
          <span className="spot-set">{c.set_name || ''}</span>
          <span className="spot-name">#{c.card_number} {c.subject_name || c.name}</span>
          {prices[c.id]?.sale_price && (
            <span className="spot-price">{latestPriceLabel(prices[c.id].sale_type)} {fmtPrice(prices[c.id].sale_price)}</span>
          )}
        </button>
      ))}
    </div>
  )
}

/** Cards with a recorded sale at one PSA grade. Observations are paged and
 * deduped to distinct cards; "Load more" fetches the next chunk. The count
 * shown is the number of distinct cards actually loaded so far. */
function GradeResults({ grade, onDetail }) {
  const [cards, setCards] = useState([])
  const [prices, setPrices] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [exhausted, setExhausted] = useState(false)
  const [err, setErr] = useState('')
  const seenRef = useRef(new Set())
  const offsetRef = useRef(0)
  const startedRef = useRef(false)

  async function loadMore() {
    if (exhausted) return
    setLoadingMore(true)
    try {
      const ids = await getCardIdsByGrade(GRADE_COMPANY, grade, 1000, offsetRef.current)
      offsetRef.current += 1000
      if (ids.length < 1000) setExhausted(true)
      const fresh = [...new Set(ids)].filter((id) => !seenRef.current.has(id))
      if (!fresh.length) return
      fresh.forEach((id) => seenRef.current.add(id))
      const rows = []
      for (let i = 0; i < fresh.length; i += 200) rows.push(...await getCardsByIds(fresh.slice(i, i + 200)))
      rows.sort((a, b) => cardNumberSort(a.card_number, b.card_number))
      setCards((prev) => [...prev, ...rows])
      const newPrices = await getLatestPrices(rows.map((c) => c.id))
      setPrices((prev) => ({ ...prev, ...newPrices }))
    } catch (e) { setErr(e.message) }
    setLoadingMore(false)
  }

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    loadMore().finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (loading) return <p className="muted">Loading cards with a recorded {GRADE_COMPANY} {grade} sale…</p>
  return (
    <div>
      {err && <p className="err">{err}</p>}
      <p className="muted">{cards.length} card{cards.length === 1 ? '' : 's'} with a recorded {GRADE_COMPANY} {grade} sale{exhausted ? '.' : ' so far.'}</p>
      <CardGrid cards={cards} prices={prices} onDetail={onDetail} />
      {!exhausted && (
        <button className="btn-ghost" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  )
}

/** All rookie cards, paginated newest-first by load order. */
function RookieResults({ onDetail }) {
  const [cards, setCards] = useState([])
  const [prices, setPrices] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const offsetRef = useRef(0)
  const startedRef = useRef(false)

  async function loadMore() {
    if (!hasMore) return
    setLoadingMore(true)
    try {
      const rows = await getRookieCards(60, offsetRef.current)
      offsetRef.current += 60
      if (rows.length < 60) setHasMore(false)
      rows.sort((a, b) => cardNumberSort(a.card_number, b.card_number))
      setCards((prev) => [...prev, ...rows])
      const newPrices = await getLatestPrices(rows.map((c) => c.id))
      setPrices((prev) => ({ ...prev, ...newPrices }))
    } catch { setHasMore(false) }
    setLoadingMore(false)
  }

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    loadMore().finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (loading) return <p className="muted">Loading rookie cards…</p>
  return (
    <div>
      <p className="muted">{cards.length} rookie card{cards.length === 1 ? '' : 's'} loaded{hasMore ? ' so far.' : '.'}</p>
      <CardGrid cards={cards} prices={prices} onDetail={onDetail} />
      {hasMore && (
        <button className="btn-ghost" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  )
}

/** A category's sets, with live card counts; tapping a set opens it. */
function setTitle(set) {
  return [set.season, set.manufacturer, set.name].filter(Boolean).join(' ')
}

function BrandResults({ brand, onOpenSet }) {
  const [counts, setCounts] = useState({})
  useEffect(() => {
    let live = true
    Promise.all(brand.sets.map(async (s) => [s.id, await countCardsInSet(s.id).catch(() => 0)])).then((pairs) => {
      if (live) setCounts(Object.fromEntries(pairs))
    }).catch(() => {})
    return () => { live = false }
  }, [brand])
  return (
    <div>
      <p className="muted">{brand.sets.length} set{brand.sets.length === 1 ? '' : 's'} in the catalog.</p>
      {brand.sets.map((s) => (
        <button key={s.id} className="set-row" onClick={() => onOpenSet(s)}>
          <span><b>{setTitle(s)}</b><br /><span className="muted">{counts[s.id] ?? '…'} cards</span></span>
          <span>›</span>
        </button>
      ))}
    </div>
  )
}

/** Collectors: username search + a browsable directory of public
 * collectors. Tapping one opens their public profile. */
function CollectorsResults({ onOpenProfile }) {
  const [dir, setDir] = useState(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)

  useEffect(() => {
    listPublicCollectors(50).then(setDir).catch(() => setDir([]))
  }, [])

  async function doSearch(v) {
    setQ(v)
    if (v.trim().length < 2) { setResults(null); return }
    setSearching(true)
    try { setResults(await searchProfiles(v.trim())) } catch { setResults([]) }
    setSearching(false)
  }

  const list = results ?? dir
  return (
    <div>
      <input
        className="search-input round" placeholder="🔍 Search collectors by username or name"
        value={q} onChange={(e) => doSearch(e.target.value)}
      />
      {searching && <p className="muted">Searching…</p>}
      {list === null && <p className="muted">Loading collectors…</p>}
      {list && list.length === 0 && (
        <p className="muted">
          {results ? `No collectors match “${q}”.` : 'No public collectors yet — claim a username on your Profile tab to be the first.'}
        </p>
      )}
      {list && list.length > 0 && (
        <div className="results">
          {list.map((p) => (
            <button key={p.id} className="result-row" onClick={() => onOpenProfile(p.username)}>
              {p.avatar_url
                ? <img className="avatar avatar-sm" src={p.avatar_url} alt="" />
                : <span className="avatar avatar-sm avatar-ph">{(p.display_name || p.username || '?').slice(0, 1).toUpperCase()}</span>}
              <span><b>{p.display_name || `@${p.username}`}</b><br /><span className="muted">@{p.username} · since {fmtDate(p.created_at)}</span></span>
              <span>›</span>
            </button>
          ))}
        </div>
      )}
      <p className="muted small">Only collectors with a username and a public collection are listed. Purchase prices and private notes are never shown.</p>
    </div>
  )
}

export default function ExploreView({ onDetail, onOpenSet, onOpenProfile, initialCategory }) {
  const [rookies, setRookies] = useState(null)
  const [sets, setSets] = useState([])
  const [search, setSearch] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState(null)
  const cats = useCategories(true)
  const liveCatalog = useLiveCatalog(true)
  const [view, setView] = useState(null) // null | {kind:'grade',grade} | {kind:'rookies'} | {kind:'collectors'} | {kind:'category',cat} | {kind:'latest'}
  const [pane, setPane] = useState('discover') // discover | categories | grades | rookies | collectors
  const [catPane, setCatPane] = useState('new') // new (default) | sets | rookies (sports only)
  const startedRef = useRef(false)

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    let live = true
    getSets().then((rows) => { if (live) setSets(rows) }).catch(() => {})
    getRookieCards(12, 0).then((r) => { if (live) setRookies(r) }).catch(() => {})
    return () => { live = false }
  }, [])

  function openCategory(cat) {
    // Clicking a category lands on its newest cards, not straight on Sets.
    // Sets (and Rookies, sports only) are subcategory tabs at the top.
    setCatPane(defaultCategoryPane(cat))
    setView({ kind: 'category', cat })
  }

  // Arriving from Home with a category selected lands on that category's
  // Newest pane too, once the live category list is in.
  const initialOpenedRef = useRef(null)
  useEffect(() => {
    if (!initialCategory || initialCategory.startsWith('group:')) { initialOpenedRef.current = null; return }
    if (initialOpenedRef.current === initialCategory || !cats?.length) return
    const cat = cats.find((c) => c.slug === initialCategory)
    if (!cat) return
    initialOpenedRef.current = initialCategory
    openCategory(cat)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCategory, cats])

  // Nested Explore screens register with the shared back stack so the
  // in-app Back button, browser Back, and native Back all step back one
  // level instead of leaving Explore entirely.
  useEffect(() => {
    if (view) return registerBackHandler('explore-view', () => setView(null), { priority: 40, label: 'Back to Explore' })
    if (searchResults) return registerBackHandler('explore-search', () => { setSearch(''); setSearchResults(null) }, { priority: 35, label: 'Back' })
    if (pane !== 'discover') return registerBackHandler('explore-pane', () => setPane('discover'), { priority: 20, label: 'Back to Discover' })
    return undefined
  }, [view, searchResults, pane])

  async function doSearch(q) {
    setSearch(q)
    if (q.trim().length < 2) { setSearchResults(null); return }
    setSearching(true)
    try {
      const rows = await identifyCard({ player: q.trim() })
      rows.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
      setSearchResults(rows.slice(0, 12))
    } catch { setSearchResults([]) }
    setSearching(false)
  }

  return (
    <div className="explore explore-scrolley">
      <div className="explore-head"><h1>Explore</h1><span className="muted small">Catalog, sets &amp; collectors</span></div>
      <div className="search-row home-search explore-search">
        <input
          className="search-input round" placeholder="Search players and cards" aria-label="Search"
          value={search} onChange={(e) => doSearch(e.target.value)}
        />
      </div>
      {!view && !searchResults && (
        <div className="segmented-tabs explore-tabs" role="tablist" aria-label="Explore sections">
          {[['discover', 'Discover'], ['categories', 'Categories'], ['grades', 'Grades'], ['rookies', 'Rookies'], ['collectors', 'Collectors']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={pane === id}
              className={pane === id ? 'segmented-tab on' : 'segmented-tab'} onClick={() => setPane(id)}>{label}</button>
          ))}
        </div>
      )}
      {!view && !searchResults && (pane === 'discover' || pane === 'categories') && (
        <CategoryChips live={liveCatalog.live} cats={cats} active={null} onPick={openCategory} />
      )}
      {searching && <p className="muted">Searching…</p>}
      {searchResults && (
        <div className="results">
          {searchResults.length === 0 && <p className="muted">No matches for “{search}”.</p>}
          {searchResults.map((r) => (
            <button key={r.card_id} className="result-row" onClick={async () => { const c = await getCardById(r.card_id); if (c) onDetail(c) }}>
              <CardThumb cardId={r.card_id} className="result-thumb" />
              <span>#{r.card_number} {r.subject_name}</span>
              <span className="muted">{Math.round((r.confidence ?? 0) * 100)}%</span>
            </button>
          ))}
        </div>
      )}

      {view && (
        <div>
          <h2>
            {view.kind === 'grade' && `PSA ${view.grade} cards`}
            {view.kind === 'rookies' && 'Rookie Cards'}
            {view.kind === 'collectors' && 'Collectors'}
            {view.kind === 'category' && view.cat.name}
            {view.kind === 'latest' && 'Newly added'}
          </h2>
          {view.kind === 'grade' && <GradeResults key={view.grade} grade={view.grade} onDetail={onDetail} />}
          {view.kind === 'rookies' && <RookieResults onDetail={onDetail} />}
          {view.kind === 'collectors' && <CollectorsResults onOpenProfile={onOpenProfile} />}
          {view.kind === 'latest' && <CardGridPaged slug={null} opts={{ order: 'new' }} onOpen={onDetail} />}
          {view.kind === 'category' && (
            <div>
              <p className="muted explore-count">{view.cat.count.toLocaleString()} cards in {view.cat.name}.</p>
              <div className="segmented-tabs" role="tablist" aria-label={`${view.cat.name} sections`}>
                {categoryPanes(view.cat).map(([id, label]) => {
                  const activePane = categoryPanes(view.cat).some(([paneId]) => paneId === catPane) ? catPane : defaultCategoryPane(view.cat)
                  return (
                    <button key={id} type="button" role="tab" aria-selected={activePane === id}
                      className={activePane === id ? 'segmented-tab on' : 'segmented-tab'} onClick={() => setCatPane(id)}>{label}</button>
                  )
                })}
              </div>
              {catPane === 'new' && (<>
                <h3>Newest {view.cat.name} cards</h3>
                <p className="muted small">Most recently added to the catalog. Browse by set under the Sets tab above.</p>
                <CardGridPaged key={view.cat.slug} slug={view.cat.slug} opts={{ order: 'new' }} onOpen={onDetail} />
              </>)}
              {catPane === 'sets' && <BrandResults brand={{ name: view.cat.name, sets: sets.filter((s) => s.category_id === view.cat.id) }} onOpenSet={onOpenSet} />}
              {isSportsCategory(view.cat) && catPane === 'rookies' && <Shelf title="Rookie cards" slug={view.cat.slug} opts={{ rookie: true, order: 'new' }} onOpen={onDetail} />}
            </div>
          )}
        </div>
      )}

      {!view && !searchResults && (
        <div>
          {pane === 'discover' && (<>
          {/* Categories live only in the top carousel chips (with live card
              counts) — no duplicate category tile section below. */}
          {cats && cats.length > 0 && <Shelf title="Newly added" slug={null} opts={{ order: 'new' }} onOpen={onDetail} onViewAll={() => setView({ kind: 'latest' })} />}
          </>)}
          {pane === 'grades' && (<>
          <h2>Browse by grade</h2>
          <div className="browse-row">
            {GRADES.map((g) => (
              <button key={g} className="grade-tile" onClick={() => setView({ kind: 'grade', grade: g })}>
                <span className="grade-brand">{GRADE_COMPANY}</span>
                <span className="grade-num">{g}</span>
                <span className="grade-label">{GRADE_COMPANY} {g}</span>
              </button>
            ))}
          </div>
          </>)}
          {pane === 'categories' && (<>
          <h2>Browse by category</h2>
          <CategoryBrowser focus={initialCategory} onOpenSet={onOpenSet} onOpenCategory={openCategory} />
          </>)}
          {(pane === 'discover' || pane === 'rookies') && (<>
          <div className="spot-head">
            <h2>Rookie cards</h2>
            <button className="view-all" onClick={() => setView({ kind: 'rookies' })}>View all</button>
          </div>
          {!rookies && <p className="muted">Loading rookies…</p>}
          {rookies?.length === 0 && <p className="muted">No rookie cards in the catalog yet.</p>}
          {rookies && rookies.length > 0 && (
            <div className="browse-row">
              {rookies.map((c) => (
                <button key={c.id} className="spot-tile row-tile" onClick={() => onDetail(c)}>
                  <span className="spot-img-wrap">
                    <CardThumb cardId={c.id} className="spot-img" alt={`Front of ${c.subject_name || c.name || 'card'}`} />
                  </span>
                  <span className="spot-set">{c.set_name || ''}</span>
                  <span className="spot-name">#{c.card_number} {c.subject_name || c.name}</span>
                </button>
              ))}
            </div>
          )}
          </>)}
          {pane === 'collectors' && (<>
          <div className="spot-head">
            <h2>Collectors</h2>
            <button className="view-all" onClick={() => setView({ kind: 'collectors' })}>View all</button>
          </div>
          <p className="muted small">Browse public collectors — tap one to view their collection.</p>
          <button type="button" className="btn-primary" onClick={() => setView({ kind: 'collectors' })}>Browse collectors</button>
          </>)}
          {pane === 'discover' && (<>
          {/* A little more scroll (Dec 22): bounded browse sections below
              the fold — grades, two category shelves, collectors. Real
              catalog rows only; nothing endless or invented. */}
          <section className="scroll-section" aria-label="Browse by grade">
            <div className="spot-head"><h2>Browse by grade</h2><button className="view-all" onClick={() => setPane('grades')}>View all ›</button></div>
            <div className="browse-row">
              {GRADES.map((g) => (
                <button key={g} className="grade-tile" onClick={() => setView({ kind: 'grade', grade: g })}>
                  <span className="grade-brand">{GRADE_COMPANY}</span>
                  <span className="grade-num">{g}</span>
                  <span className="grade-label">{GRADE_COMPANY} {g}</span>
                </button>
              ))}
            </div>
          </section>
          {['pokemon', 'basketball'].map((slug) => (cats || []).find((c) => c.slug === slug)).filter(Boolean).map((c) => (
            <Shelf key={c.slug} title={`${c.name} shelf`} slug={c.slug} opts={{ order: 'number', limit: 12 }} onOpen={onDetail} onViewAll={() => openCategory(c)} />
          ))}
          <section className="scroll-section explore-collectors-cta" aria-label="Collectors">
            <div className="spot-head"><h2>Collectors</h2><button className="view-all" onClick={() => setView({ kind: 'collectors' })}>View all ›</button></div>
            <p className="muted small">Browse public collectors and peek at what they are collecting.</p>
            <button type="button" className="btn-primary" onClick={() => setView({ kind: 'collectors' })}>Browse collectors</button>
          </section>
          <p className="muted small">Browse the catalog — live beta listings are in Marketplace (Home → Marketplace). Prices shown are real recorded sales; cards with no sales show no price.</p>
          </>)}
        </div>
      )}
    </div>
  )
}
