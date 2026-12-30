// Bulk scan: one binder-page photo is cropped into a grid (with overlap)
// and every cell runs through the existing scan pipeline sequentially;
// or pick several single-card photos and queue those. Results dedupe by
// card, show honest price estimates (or Price pending), and save-all
// writes to the collection.
// Honest limits, stated in the UI: grid crops assume cards roughly fill
// their cells; uncertain matches are flagged, never auto-saved silently.
import { useRef, useState } from 'react'
import {
  downscaleImage, uploadScanPhoto, createScanSession, pollScanSession,
  getCardById, getCardImage, imageUrl, getPriceEstimateDataForCards, saveToCollection, fmtPrice,
} from '../../supabase.js'
import { isIdentified } from '../../scanRules.js'
import { gridCells, dedupeBulkResults, bulkSummary, BULK_MAX_CELLS } from './dec18.js'
import './dec18.css'
import PriceEstimate from '../../PriceEstimate.jsx'
import { summarizePriceEstimate } from '../../priceEstimate.js'
import { recordScanFeedback } from '../scanfeedback/feedback.js'
import { playIdentifySound, unlockIdentifySound } from '../../identifySound.js'

const GRIDS = [
  { id: '2x2', label: '2 × 2 page (4 cards)', cols: 2, rows: 2 },
  { id: '3x3', label: '3 × 3 binder page (9 cards)', cols: 3, rows: 3 },
  { id: '3x4', label: '3 × 4 page (12 cards)', cols: 3, rows: 4 },
]

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => resolve({ img, url })
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that photo')) }
    img.src = url
  })
}

async function cropCell(img, cell) {
  const max = 1200
  const scale = Math.min(1, max / Math.max(cell.width, cell.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(cell.width * scale)
  canvas.height = Math.round(cell.height * scale)
  canvas.getContext('2d').drawImage(
    img, cell.x, cell.y, cell.width, cell.height, 0, 0, canvas.width, canvas.height,
  )
  return new Promise((res, rej) => canvas.toBlob(
    (b) => (b ? res(b) : rej(new Error('Could not crop that cell'))), 'image/jpeg', 0.9,
  ))
}

async function scanOne(blob, setId) {
  const photoUrl = await uploadScanPhoto(blob)
  const sid = await createScanSession(photoUrl, setId)
  const row = await pollScanSession(sid)
  if (row.status === 'failed') return { card: null, confidence: null, sessionId: sid, error: 'Scan failed' }
  const cands = row.candidates || {}
  const top = (cands.top3 || [])[0]
  if (!top) return { card: null, confidence: row.confidence ?? null, sessionId: sid }
  const card = await getCardById(top.card_id)
  return {
    card,
    confidence: top.similarity ?? row.confidence ?? null,
    identified: isIdentified(cands),
    sessionId: sid,
  }
}

export default function BulkScan({ setId, onSaved }) {
  const [gridId, setGridId] = useState('3x3')
  const [phase, setPhase] = useState('idle') // idle | running | done
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '' })
  const [results, setResults] = useState([])
  const [selected, setSelected] = useState(new Set())
  const [thumbs, setThumbs] = useState({})
  const [priceDataByCard, setPriceDataByCard] = useState({})
  const [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const cancelRef = useRef(false)
  const jobsRef = useRef([])
  const binderRef = useRef(null)
  const multiRef = useRef(null)

  async function runQueue(jobs) {
    // jobs: [{ label, makeBlob }]
    cancelRef.current = false
    jobsRef.current = jobs
    setPhase('running'); setResults([]); setSelected(new Set()); setMsg('')
    const out = []
    for (let i = 0; i < jobs.length; i += 1) {
      if (cancelRef.current) { setMsg('Stopped — results so far are below.'); break }
      setProgress({ done: i, total: jobs.length, label: jobs[i].label })
      try {
        const r = await scanOne(await jobs[i].makeBlob(), setId)
        out.push({ ...r, label: jobs[i].label })
      } catch (e) {
        out.push({ card: null, confidence: null, label: jobs[i].label, error: e.message })
      }
      setResults([...out])
      setProgress({ done: i + 1, total: jobs.length, label: jobs[i].label })
    }
    const { identified } = dedupeBulkResults(out)
    // Pre-select only confident identifications; uncertain ones need a tap.
    setSelected(new Set(identified.filter((r) => r.identified).map((r) => r.card.id)))
    const ids = identified.map((r) => r.card.id)
    if (ids.length) {
      const [priceRows, imgRows] = await Promise.all([
        getPriceEstimateDataForCards(ids).catch(() => ({})),
        Promise.all(ids.map(async (id) => [id, await getCardImage(id).catch(() => null)])),
      ])
      setPriceDataByCard(priceRows)
      setThumbs(Object.fromEntries(imgRows.filter(([, r]) => r).map(([id, r]) => [id, imageUrl(r.storage_path)])))
    }
    setPhase('done')
  }

  async function onBinderPhoto(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    try {
      const { img, url } = await loadImage(f)
      const grid = GRIDS.find((g) => g.id === gridId) || GRIDS[1]
      const cells = gridCells(img.width, img.height, grid.cols, grid.rows)
      await runQueue(cells.map((cell) => ({
        label: `Row ${cell.row + 1}, card ${cell.col + 1}`,
        makeBlob: () => cropCell(img, cell),
      })))
      URL.revokeObjectURL(url)
    } catch (err) { setMsg(err.message); setPhase('idle') }
  }

  async function onMultiPhotos(e) {
    const files = [...(e.target.files || [])].slice(0, BULK_MAX_CELLS)
    e.target.value = ''
    if (!files.length) return
    await runQueue(files.map((f, i) => ({
      label: `Photo ${i + 1} of ${files.length}`,
      makeBlob: () => downscaleImage(f),
    })))
  }

  async function retryFailed() {
    const failedIdx = results.map((r, i) => (r.error || !r.card ? i : -1)).filter((i) => i >= 0)
    if (!failedIdx.length || phase === 'running') return
    setPhase('running'); setMsg('')
    const out = [...results]
    for (const i of failedIdx) {
      setProgress({ done: i, total: out.length, label: out[i].label })
      try { out[i] = { ...await scanOne(await jobsRef.current[i].makeBlob(), setId), label: out[i].label } }
      catch (e) { out[i] = { card: null, confidence: null, label: out[i].label, error: e.message } }
      setResults([...out])
    }
    const ids = [...new Set(out.filter((r) => r.card).map((r) => r.card.id))]
    if (ids.length) {
      const [priceRows, imgRows] = await Promise.all([
        getPriceEstimateDataForCards(ids).catch(() => ({})),
        Promise.all(ids.map(async (id) => [id, await getCardImage(id).catch(() => null)])),
      ])
      setPriceDataByCard(priceRows)
      setThumbs(Object.fromEntries(imgRows.filter(([, r]) => r).map(([id, r]) => [id, imageUrl(r.storage_path)])))
    }
    setPhase('done')
  }

  const { identified, unidentified } = dedupeBulkResults(results)
  const withPrices = identified.map((r) => {
    const data = priceDataByCard[r.card.id]
    const estimate = data ? summarizePriceEstimate(data).headline : null
    // Totals only sum USD estimates; other currencies still show on the row.
    return { ...r, price: estimate && estimate.currency === 'USD' ? { sale_price: estimate.estimate } : null }
  })
  const summary = bulkSummary(withPrices.filter((r) => selected.has(r.card.id)).concat(unidentified))

  async function saveAll() {
    unlockIdentifySound() // tap gesture, before awaits
    const chosen = withPrices.filter((r) => selected.has(r.card.id))
    if (!chosen.length) return
    setSaving(true); setMsg('')
    let saved = 0
    const failed = []
    for (const r of chosen) {
      try { await saveToCollection({ cardId: r.card.id, scanSessionId: r.sessionId }); saved += 1; await recordScanFeedback({ sessionId: r.sessionId, action: 'saved_to_collection', cardId: r.card.id }) }
      catch (err) { failed.push(err.message) }
    }
    setSaving(false)
    setMsg(failed.length
      ? `Saved ${saved}. ${failed.length} could not be saved: ${failed[0]}`
      : `Saved ${saved} card${saved === 1 ? '' : 's'} to your collection.`)
    if (saved) {
      // Save chime once per batch, tiered by the best card saved.
      playIdentifySound(Math.max(...chosen.map((r) => r.price?.sale_price ?? 0), 0) || null)
      onSaved?.()
    }
  }

  const toggle = (id) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id); else next.add(id)
    setSelected(next)
  }

  return (
    <section className="d18-bulk" aria-label="Bulk scan">
      <div className="bulk-head"><h2>Bulk scan</h2><span className="muted small">Up to {BULK_MAX_CELLS} cards</span></div>
      <details className="bulk-help">
        <summary>How bulk scan works</summary>
        <p className="muted small">
          Photograph a binder page and every card in the frame is identified one by one
          through the same scanner. Cards should roughly fill their grid cells, straight-on
          with no glare. Uncertain matches are flagged and never saved unless you tick them.
        </p>
      </details>
      <div className="d18-bulk-controls">
        <label>Page layout
          <select value={gridId} onChange={(e) => setGridId(e.target.value)} disabled={phase === 'running'}>
            {GRIDS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
        </label>
        <label>Or single cards
          <button type="button" className="btn-ghost" disabled={phase === 'running'} onClick={() => multiRef.current?.click()}>
            Pick up to {BULK_MAX_CELLS} photos
          </button>
        </label>
      </div>
      <button type="button" className="btn-primary" disabled={phase === 'running'} onClick={() => binderRef.current?.click()}>
        {phase === 'running' ? 'Scanning…' : 'Scan a binder page'}
      </button>
      <input ref={binderRef} type="file" accept="image/*" hidden onChange={onBinderPhoto} />
      <input ref={multiRef} type="file" accept="image/*" multiple hidden onChange={onMultiPhotos} />

      {phase === 'running' && (
        <>
          <div className="d18-bulk-progress" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}>
            <span style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
          <p className="muted small">Identifying {progress.label} — {progress.done}/{progress.total} done. Each card takes a few seconds.</p>
          <button type="button" className="btn-ghost" onClick={() => { cancelRef.current = true }}>Stop after this card</button>
        </>
      )}

      {results.length > 0 && (
        <div>
          <p className="muted small">
            {identified.length} identified
            {summary.unidentifiedCount ? ` · ${summary.unidentifiedCount} not identified` : ''}
            {selected.size ? ` · ${selected.size} selected` : ''}
            {summary.pricedCount ? ` · ${fmtPrice(summary.totalValue)} estimated value of selected` : ''}
            {summary.unpricedCount ? ` · ${summary.unpricedCount} selected, price pending` : ''}
          </p>
          {unidentified.length > 0 && phase !== 'running' && <button type="button" className="btn-ghost" onClick={retryFailed}>Retry {unidentified.length} failed / unidentified — successes are kept</button>}
          {withPrices.map((r) => (
            <label key={r.card.id} className="d18-bulk-row">
              <input
                type="checkbox" checked={selected.has(r.card.id)}
                onChange={() => toggle(r.card.id)}
                aria-label={`Save #${r.card.card_number} ${r.card.subject_name || r.card.name}`}
              />
              {thumbs[r.card.id] ? <img src={thumbs[r.card.id]} alt="" /> : <span className="thumb-missing" style={{ width: 38, height: 53 }}>—</span>}
              <span className="d18-bulk-main">
                #{r.card.card_number} {r.card.subject_name || r.card.name}
                <br />
                <span className="muted small">
                  {r.label}{r.confidence != null ? ` · ${Math.round(r.confidence * 100)}%` : ''}
                </span>
                <br />
                <PriceEstimate card={r.card} data={priceDataByCard[r.card.id] || null} compact fetchIfMissing={false} />
                {!r.identified && <><br /><span className="d18-uncertain">Uncertain match — check before saving</span></>}
                {r.seen > 1 && <><br /><span className="muted small">Seen in {r.seen} photos/cells — saved once; change the quantity in your collection if you own {r.seen}.</span></>}
              </span>
            </label>
          ))}
          {unidentified.map((r, i) => (
            <p key={i} className="muted small">{r.label}: not identified{r.error ? ` (${r.error})` : ''} — retake that card on its own.</p>
          ))}
          {phase === 'done' && identified.length > 0 && (
            <button type="button" className="btn-primary" disabled={saving || selected.size === 0} onClick={saveAll}>
              {saving ? 'Saving…' : `Save ${selected.size} selected to collection`}
            </button>
          )}
        </div>
      )}
      {msg && <p className="muted" role="status">{msg}</p>}
    </section>
  )
}
