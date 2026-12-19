import { useEffect, useMemo, useState } from 'react'
import { getCategories, getSets, countCardsInSet } from './supabase'
import { useLiveCatalog } from './Browse'
import { LiveCount, LiveDot } from './LiveCount.jsx'
import { groupCategories, manufacturersOf, seasonsOf, filterSets, categoriesForFilter } from './categories'

// Explore › Browse by category. Every set sits under its own category
// (Basketball, Hockey, Pokémon, Magic…), grouped Sports / Trading card games,
// each category a dropdown with brand and season selects. All rows are live.

const COUNT_LIMIT = 30 // only count cards per set when the list is short enough to stay cheap

function setLabel(s) {
  return [s.season, s.manufacturer, s.name].filter(Boolean).join(' ')
}

function CategorySection({ cat, open, onToggle, onOpenSet, cardCount }) {
  const [manufacturer, setManufacturer] = useState('')
  const [season, setSeason] = useState('')
  const [counts, setCounts] = useState({})
  const brands = useMemo(() => manufacturersOf(cat.sets), [cat.sets])
  const seasons = useMemo(() => seasonsOf(cat.sets), [cat.sets])
  const shown = useMemo(() => filterSets(cat.sets, { manufacturer, season }), [cat.sets, manufacturer, season])
  const bodyId = `cat-body-${cat.slug}`

  useEffect(() => {
    if (!open || shown.length > COUNT_LIMIT) return
    let live = true
    shown.filter((s) => counts[s.id] == null).forEach((s) => {
      countCardsInSet(s.id).then((n) => { if (live) setCounts((m) => ({ ...m, [s.id]: n })) }).catch(() => {})
    })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, shown])

  return (
    <div className={`cat-acc${open ? ' open' : ''}`}>
      <button className="cat-acc-head" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span><b>{cat.name}</b><br />
          <span className="muted">{cat.sets.length} set{cat.sets.length === 1 ? '' : 's'}{cardCount != null ? <> · <LiveCount value={cardCount} /> cards</> : ''}</span></span>
        <span className="cat-caret" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div id={bodyId} className="cat-acc-body">
          {cat.sets.length === 0 && <p className="muted">No sets in this category yet.</p>}
          {cat.sets.length > 0 && (
            <div className="cat-selects">
              {brands.length > 1 && (
                <select value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} aria-label={`${cat.name} brand`}>
                  <option value="">All brands</option>
                  {brands.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              )}
              {seasons.length > 1 && (
                <select value={season} onChange={(e) => setSeason(e.target.value)} aria-label={`${cat.name} season`}>
                  <option value="">All seasons</option>
                  {seasons.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              )}
            </div>
          )}
          {cat.sets.length > 0 && shown.length === 0 && <p className="muted">No sets match those filters.</p>}
          {shown.map((s) => (
            <button key={s.id} className="set-row" onClick={() => onOpenSet(s)}>
              <span><b>{setLabel(s)}</b>{counts[s.id] != null && <><br /><span className="muted">{counts[s.id]} cards</span></>}</span>
              <span>›</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function CategoryBrowser({ focus, onOpenSet }) {
  const [categories, setCategories] = useState(null)
  const [sets, setSets] = useState(null)
  const liveCatalog = useLiveCatalog()
  const counts = Object.fromEntries((liveCatalog.cats || []).map((c) => [c.slug, c.count]))
  const [filter, setFilter] = useState('all')
  const [openSlugs, setOpenSlugs] = useState({})

  useEffect(() => {
    let live = true
    Promise.all([getCategories(), getSets()]).then(([c, s]) => {
      if (!live) return
      setCategories(c); setSets(s)
    }).catch(() => { if (live) { setCategories([]); setSets([]) } })
    return () => { live = false }
  }, [])

  // Arriving from Home: a category slug opens that category; group:x narrows to a group.
  useEffect(() => {
    if (!focus || !categories) return
    if (focus.startsWith('group:')) { setFilter(focus.slice(6)); return }
    setFilter(focus)
    setOpenSlugs((o) => ({ ...o, [focus]: true }))
  }, [focus, categories])

  const groups = useMemo(() => {
    if (!categories || !sets) return null
    const visible = categoriesForFilter(categories, filter)
    return groupCategories(visible, sets)
  }, [categories, sets, filter])

  if (!groups) return <p className="muted">Loading categories…</p>
  if (categories.length === 0) return <p className="muted">No categories in the catalog yet.</p>

  return (
    <div className="cat-browser">
      <select className="cat-filter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Show category">
        <option value="all">All categories</option>
        <option value="sports">Sports cards</option>
        <option value="tcg">Trading card games</option>
        <optgroup label="Categories">
          {categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
        </optgroup>
      </select>
      {groups.map((g) => (
        <div key={g.key} className="cat-group">
          <h3>{g.label}</h3>
          {g.categories.map((c) => (
            <CategorySection
              key={c.slug} cat={c} cardCount={counts[c.slug]}
              open={!!openSlugs[c.slug]}
              onToggle={() => setOpenSlugs((o) => ({ ...o, [c.slug]: !o[c.slug] }))}
              onOpenSet={onOpenSet}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
