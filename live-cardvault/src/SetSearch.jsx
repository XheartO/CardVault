import { useEffect, useState } from 'react'
import { getSets, identifyCard, getCardById, getPriceEstimateDataForCards } from './supabase'
import PriceEstimate from './PriceEstimate.jsx'
import { namesToTry } from './scanRules'

export const setLabel = (s) => [s.season, s.manufacturer, s.name].filter(Boolean).join(' ')

export function SetPicker({ sets, value, onChange }) {
  return (
    <label className="set-picker">
      <span>Set</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any set</option>
        {sets.map((s) => <option key={s.id} value={s.id}>{setLabel(s)}</option>)}
      </select>
    </label>
  )
}

export function useSets() {
  const [sets, setSets] = useState([])
  useEffect(() => {
    getSets().then((rows) => setSets([...rows].sort((a, b) => setLabel(a).localeCompare(setLabel(b))))).catch(() => {})
  }, [])
  return sets
}

/** Cards inside the chosen set that fit what the scan saw, or what the user
 * types. This is a lookup, not a second photo match. */
export default function SetMatches({ setId, candidates, ocr, onPick, renderThumb }) {
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(false)
  const [priceDataByCard, setPriceDataByCard] = useState({})
  const names = namesToTry(candidates, ocr?.raw_text).join('|')

  useEffect(() => {
    let live = true
    setRows(null); setFailed(false); setPriceDataByCard({})
    const q = query.trim()
    const isNumber = /^#?\d+[a-z]?$/i.test(q)
    const lookups = q
      ? [isNumber ? { setId, cardNumber: q.replace('#', '') } : { setId, player: q }]
      : [
          ...(ocr?.number ? [{ setId, cardNumber: ocr.number }] : []),
          ...names.split('|').filter(Boolean).map((player) => ({ setId, player })),
        ]
    const timer = setTimeout(async () => {
      try {
        const found = (await Promise.all(lookups.map(identifyCard))).flat()
        const ids = [...new Set(found.map((r) => r.card_id))].slice(0, 20)
        const cards = (await Promise.all(ids.map(getCardById))).filter((c) => c && c.set_id === setId)
        if (live) {
          setRows(cards)
          getPriceEstimateDataForCards(cards.map((c) => c.id))
            .then((byCard) => { if (live) setPriceDataByCard(byCard) })
            .catch(() => {})
        }
      } catch { if (live) { setRows([]); setFailed(true) } }
    }, q ? 350 : 0)
    return () => { live = false; clearTimeout(timer) }
  }, [setId, query, names, ocr?.number])

  return (
    <div className="set-matches">
      <input className="search-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Card number or player in this set" aria-label="Card number or player in this set" />
      {!rows && <p className="muted">Looking in this set…</p>}
      {rows?.length === 0 && <p className="muted">{failed ? 'Could not search this set. Check your connection.' : 'Nothing in this set matches yet. Type the card number or player.'}</p>}
      {rows?.map((c) => (
        <button key={c.id} className="pick-card" onClick={() => onPick(c)}>
          {renderThumb(c.id)}
          <span className="candidate-main">
            <span>#{c.card_number} {c.subject_name || c.name}</span>
            <PriceEstimate card={c} data={priceDataByCard[c.id] || null} compact fetchIfMissing={false} />
          </span>
        </button>
      ))}
    </div>
  )
}
