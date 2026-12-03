import { useEffect, useState } from 'react'
import {
  getCardImage, getLatestPrice, getSales, getSetById, imageUrl, displaySetName,
  saveToCollection, fmtPrice, fmtDate, displayCondition,
} from './supabase'

// ---------------------------------------------------------------------------
// Card detail — mirrors the CollX listing layout from Travis's screenshots,
// adapted to CardVault (near-black + purple, no seller, no marketplace):
//   photo fills the top, back arrow top-left, heart/comment/share/more pill
//   top-right (display-only icons — no likes/comments backend, no counts),
//   orange Featured pill where applicable, set title, large card name,
//   large price, tag pills from the card's own real data only,
//   Details table (Database Match, View More Sales, label/value rows,
//   View All), sticky Save to Collection button at the bottom.
//   No "Ask CollX AI" section. No seller row. No Buy Now.
// ---------------------------------------------------------------------------

// Join values, dropping case-insensitive duplicates
// ("basketball, basketball, NBA" -> "basketball, NBA").
function dedupeList(values) {
  const seen = new Set()
  return values.filter(Boolean).filter((v) => {
    const k = String(v).toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

function serialPill(metadata) {
  if (!metadata || typeof metadata !== 'object') return null
  const hay = [metadata.serial, metadata.numbering, metadata.serial_number, metadata.print_run]
    .filter(Boolean).map(String).join(' ')
  const m = hay.match(/(\d+)\s*\/\s*(\d+)/)
  return m ? `#/${m[2]}` : null
}

function tagPills(card, item) {
  const pills = []
  if (card.is_rookie) pills.push('RC')
  if (card.is_auto) pills.push('AU')
  if (card.is_relic) pills.push('Relic')
  if (card.insert_name) pills.push(card.insert_name)
  const serial = serialPill(card.metadata)
  if (serial) pills.push(serial)
  if (card.metadata?.parallel) pills.push(card.metadata.parallel)
  if (item) {
    if (item.grade_company && item.grade) pills.push(`${item.grade_company} ${item.grade}`)
    else pills.push('RAW')
    if (item.condition) pills.push(displayCondition(item.condition))
  }
  return [...new Set(pills)]
}

export default function CardDetail({ card, setRow, image, price, featured, match, collectionItem, onBack, onSaved }) {
  const [set, setSet] = useState(setRow || null)
  const [img, setImg] = useState(image || null)
  const [latest, setLatest] = useState(price !== undefined ? price : null)
  const [priceLoaded, setPriceLoaded] = useState(price !== undefined)
  const [sales, setSales] = useState(null)
  const [salesOpen, setSalesOpen] = useState(false)
  const [allOpen, setAllOpen] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')
  const [form, setForm] = useState({ holder: '', gradeCompany: '', grade: '', cert: '', condition: '', purchasePrice: '', notes: '' })

  useEffect(() => {
    let live = true
    if (!set && card.set_id) getSetById(card.set_id).then((s) => live && setSet(s))
    if (!img) getCardImage(card.id).then((r) => live && r && setImg(imageUrl(r.storage_path)))
    if (!priceLoaded) getLatestPrice(card.id).then((p) => { if (live) { setLatest(p); setPriceLoaded(true) } })
    return () => { live = false }
  }, [card.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const setName = set ? displaySetName(set) : (card.set_name || '')
  const pills = tagPills(card, collectionItem)
  const condition = collectionItem
    ? [collectionItem.grade_company && collectionItem.grade ? `${collectionItem.grade_company} ${collectionItem.grade}` : null, displayCondition(collectionItem.condition)].filter(Boolean).join(' · ') || '—'
    : '—'
  const meta = card.metadata && typeof card.metadata === 'object' ? card.metadata : {}

  async function openSales() {
    if (salesOpen) { setSalesOpen(false); return }
    setSalesOpen(true)
    if (!sales) setSales(await getSales(card.id))
  }

  async function doSave() {
    setSaving(true)
    try {
      await saveToCollection({
        cardId: card.id,
        holder: form.holder,
        gradeCompany: form.gradeCompany,
        grade: form.grade,
        cert: form.cert,
        condition: form.condition,
        purchasePrice: form.purchasePrice,
        notes: form.notes,
      })
      setSavedMsg('Saved to your collection.')
      setSaveOpen(false)
      if (onSaved) onSaved()
    } catch (e) {
      setSavedMsg(`Could not save: ${e.message}`)
    } finally { setSaving(false) }
  }

  return (
    <div className="detail">
      {/* Photo fills the top */}
      <div className="detail-photo">
        {img
          ? <img src={img} alt={card.subject_name || card.name || 'Card'} />
          : <div className="detail-photo-missing">No reference photo</div>}
        <button className="detail-back" onClick={onBack} aria-label="Back">‹</button>
        {/* Display-only icons: no likes/comments backend exists, so no counts. */}
        <div className="detail-actions" aria-label="Actions (not available)">
          <span title="Like (not available)">♡</span>
          <span title="Comments (not available)">💬</span>
          <span title="Share">↗</span>
          <span title="More">•••</span>
        </div>
      </div>

      <div className="detail-body">
        {match && (
          <div className="match-banner">
            <div>Match confidence <b>{Math.round((match.confidence ?? 0) * 100)}%</b></div>
            {match.ocr?.verdict === 'agree' && <div className="ocr ok">✓ OCR verified — name &amp; number match</div>}
            {match.ocr?.verdict === 'disagree' && <div className="ocr warn">⚠ OCR disagrees with the top match — pick the right card below</div>}
            {match.ocr?.verdict === 'unknown' && <div className="ocr muted">OCR could not read the card name/number</div>}
          </div>
        )}

        {featured && <span className="featured-pill">🔥 Featured</span>}

        <div className="detail-set">{setName}</div>
        <h1 className="detail-name">
          {card.card_number ? `#${card.card_number} ` : ''}{card.subject_name || card.name || 'Unknown card'}
        </h1>

        <div className="detail-price">
          {priceLoaded
            ? latest
              ? <><span className="tag-ic">🏷</span> {fmtPrice(latest.sale_price)} <span className="price-sub">latest recorded sale{latest.grade_company && latest.grade ? ` · ${latest.grade_company} ${latest.grade}` : ''}{latest.observed_at ? ` · ${fmtDate(latest.observed_at)}` : ''}</span></>
              : 'No recent sale data'
            : 'Checking prices…'}
        </div>

        {pills.length > 0 && (
          <div className="pills">
            {pills.map((p) => <span key={p} className="pill">{p}</span>)}
          </div>
        )}

        {/* Details */}
        <h2 className="details-h">Details</h2>

        <div className="db-match">
          <span className="db-match-label">Database<br />Match</span>
          <span className="db-match-card">
            {img ? <img src={img} alt="" /> : <span className="db-thumb-missing">—</span>}
            <span className="db-match-text">
              <span className="db-match-set">{setName}</span>
              <span className="db-match-name">#{card.card_number} {card.subject_name || card.name}</span>
            </span>
            <span className="chev">›</span>
          </span>
        </div>

        <button className="sales-link" onClick={openSales}>
          {salesOpen ? 'Hide recorded sales' : 'View More Sales, Listings'} →
        </button>
        {salesOpen && (
          <div className="sales-list">
            {sales === null ? <div className="muted">Loading sales…</div>
              : sales.length === 0 ? <div className="muted">No recorded sales for this card.</div>
              : sales.map((s, i) => (
                <div key={i} className="sale-row">
                  <span>{fmtPrice(s.sale_price)}{s.grade_company && s.grade ? ` · ${s.grade_company} ${s.grade}` : ''}</span>
                  <span className="muted">{s.source || ''}{s.observed_at ? ` · ${fmtDate(s.observed_at)}` : ''}</span>
                </div>
              ))}
          </div>
        )}

        <dl className="detail-table">
          <div><dt>Condition</dt><dd>{condition}</dd></div>
          <div><dt>Type</dt><dd>Single Card</dd></div>
          <div><dt>Category</dt><dd>{dedupeList([card.category, card.sport, card.league]).join(', ') || '—'}</dd></div>
          <div><dt>Name</dt><dd>{card.subject_name || card.name || '—'}</dd></div>
          <div><dt>Year</dt><dd>{card.year || set?.season_start_year || '—'}</dd></div>
          <div><dt>Set</dt><dd>{setName || '—'}</dd></div>
          <div><dt>Number</dt><dd>{card.card_number || '—'}</dd></div>
          {allOpen && Object.entries(meta).map(([k, v]) => (
            <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>
          ))}
        </dl>
        <button className="sales-link" onClick={() => setAllOpen(!allOpen)}>
          {allOpen ? 'Show Less' : 'View All'} ›
        </button>

        {collectionItem && (
          <div className="owned-note">✓ In your collection{collectionItem.grade_company && collectionItem.grade ? ` · ${collectionItem.grade_company} ${collectionItem.grade}` : ''}{collectionItem.notes ? ` — ${collectionItem.notes}` : ''}</div>
        )}
        {savedMsg && <div className="saved-msg">{savedMsg}</div>}

        {saveOpen && (
          <div className="save-form">
            <label>Holder <input value={form.holder} placeholder="e.g. Top loader, Slab, Binder" onChange={(e) => setForm({ ...form, holder: e.target.value })} /></label>
            <div className="form-row">
              <label>Grade company
                <select value={form.gradeCompany} onChange={(e) => setForm({ ...form, gradeCompany: e.target.value })}>
                  <option value="">Ungraded</option><option>PSA</option><option>BGS</option><option>CGC</option><option>SGC</option>
                </select>
              </label>
              <label>Grade <input value={form.grade} placeholder="10" onChange={(e) => setForm({ ...form, grade: e.target.value })} /></label>
            </div>
            <label>Certification # <input value={form.cert} onChange={(e) => setForm({ ...form, cert: e.target.value })} /></label>
            <label>Condition
              <select value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}>
                <option value="">—</option><option value="mint">Mint</option><option value="near_mint">Near Mint</option><option value="excellent">Excellent</option><option value="good">Good</option><option value="poor">Poor</option>
              </select>
            </label>
            <label>Purchase price ($) <input inputMode="decimal" value={form.purchasePrice} onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })} /></label>
            <label>Notes <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          </div>
        )}
      </div>

      {/* Sticky action — Save to Collection is the only action. No seller, no Buy Now. */}
      <div className="detail-sticky">
        {saveOpen
          ? <><button className="btn-primary" disabled={saving} onClick={doSave}>{saving ? 'Saving…' : 'Confirm Save'}</button>
             <button className="btn-ghost" onClick={() => setSaveOpen(false)}>Cancel</button></>
          : <button className="btn-primary" onClick={() => setSaveOpen(true)}>Save to Collection</button>}
      </div>
    </div>
  )
}
