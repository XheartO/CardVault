import { useEffect, useState } from 'react'
import {
  getCardImage, getCardBackImage, getLatestPrice, getSales, getSetById, getSignedImageUrl, displaySetName,
  saveToCollection, updateCollectionItem, deleteCollectionItems, splitLegacyHolder, signScanPhotoPaths,
  fmtPrice, fmtDate, displayCondition,
} from './supabase'
import Icon from './Icon'
import ItemForm, { EMPTY_ITEM } from './ItemForm'
import { ShareCardButton } from './features/engage/EngageHub.jsx'
import { recordScanFeedback } from './features/scanfeedback/feedback'
import PriceEstimate from './PriceEstimate.jsx'
import { unlockIdentifySound } from './identifySound.js'
import { canDisplayImage, rightsNotice, IMAGE_UNAVAILABLE_LABEL } from './rights.js'
import { collectionPhotoPaths, detailPhoto, COLLECTION_USER_PHOTO_MARKER } from './collectionPhotos.js'
import FounderCardPhotoSheet from './FounderCardPhotoSheet.jsx'
import { isFounderAdminProfile } from './founderAdmin.js'

// ---------------------------------------------------------------------------
// Card detail — mirrors the CollX listing layout from Travis's screenshots,
// adapted to IridesMint (near-black + iridescent, marketplace beta):
//   photo fills the top, back arrow top-left, heart/comment/share/more pill
//   top-right (display-only icons — no likes/comments backend, no counts),
//   orange Featured pill where applicable, set title, large card name,
//   large price, tag pills from the card's own real data only,
//   Details table (Database Match, View More Sales, label/value rows,
//   View All), sticky actions at the bottom. Anti-fraud: Save/Add only
//   appears with a scanSessionId (scanned card); catalog browsing shows
//   a scan-to-add note instead, so collections can't be inflated.
//   Marketplace beta: listings for this card + Sell yours entry points.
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

export default function CardDetail({ card, setRow, image, price, featured, match, collectionItem, onBack, onSaved, onScanSaved, onItemChanged, scanSessionId, scanPhotos, onSell, onListings, founderProfile }) {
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
  const [form, setForm] = useState(EMPTY_ITEM)
  const [editing, setEditing] = useState(false) // form is editing collectionItem
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [failed, setFailed] = useState(false)
  const [back, setBack] = useState(null) // url of the back, or null when none
  const [side, setSide] = useState('front')
  const [rights, setRights] = useState(null) // 0046 tier/scope for attribution + share gating
  const [detailPane, setDetailPane] = useState('overview') // overview | sales | details
  // Owner's own scan photos (0048): signed fresh from the item's stored
  // private paths; before saving, the just-scanned photo URLs passed in.
  const [userFront, setUserFront] = useState(scanPhotos?.front?.url || null)
  const [userBack, setUserBack] = useState(scanPhotos?.back?.url || null)
  // Founder-only (Travis's accounts): edit this card's catalog photos
  // in place, from any surface that opens CardDetail. Server RPCs
  // re-check founder identity; this only shows the entry points.
  const founderTools = isFounderAdminProfile(founderProfile)
  const [founderSheetOpen, setFounderSheetOpen] = useState(false)

  useEffect(() => {
    let live = true
    if (!set && card.set_id) getSetById(card.set_id).then((s) => live && setSet(s))
    getCardImage(card.id, 'beta', card.category).then((r) => {
      if (!live || !r) return
      setRights(r)
      // Gated art (T4/kill-switch) arrives with storage_path null:
      // placeholder tile, never a broken img. A list-passed image is
      // dropped too when the row says gated.
      if (r.rights_gated) setImg(null)
      else if (!img) getSignedImageUrl(r.storage_path).then((url) => live && setImg(url)).catch(() => live && setImg(null))
    }).catch(() => {})
    getCardBackImage(card.id, 'beta', card.category).then(async (r) => {
      const url = r ? await getSignedImageUrl(r.storage_path).catch(() => null) : null
      if (live) setBack(url)
    }).catch(() => {})
    if (!priceLoaded) getLatestPrice(card.id).then((p) => { if (live) { setLatest(p); setPriceLoaded(true) } })
    const paths = collectionPhotoPaths(collectionItem)
    if (paths.front || paths.back) {
      signScanPhotoPaths([paths.front, paths.back]).then((signed) => {
        if (!live) return
        if (paths.front && signed[paths.front]) setUserFront(signed[paths.front])
        if (paths.back && signed[paths.back]) setUserBack(signed[paths.back])
      }).catch(() => {})
    }
    return () => { live = false }
  }, [card.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // After a founder photo change, re-read front/back so the new photo
  // shows immediately without leaving the card.
  function refreshCatalogPhotos() {
    getCardImage(card.id, 'beta', card.category).then((r) => {
      if (!r) { setImg(null); return }
      setRights(r)
      if (r.rights_gated) setImg(null)
      else getSignedImageUrl(r.storage_path).then(setImg).catch(() => setImg(null))
    }).catch(() => {})
    getCardBackImage(card.id, 'beta', card.category)
      .then(async (r) => setBack(r ? await getSignedImageUrl(r.storage_path).catch(() => null) : null)).catch(() => {})
  }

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

  async function share() {
    // Catalog facts only: never the owner's price, notes or cert number.
    const text = [setName, card.card_number ? `#${card.card_number}` : '', card.subject_name || card.name].filter(Boolean).join(' ')
    try {
      if (navigator.share) await navigator.share({ title: 'CardVault', text })
      else { await navigator.clipboard.writeText(text); setFailed(false); setSavedMsg('Card name copied.') }
    } catch (e) {
      if (e.name !== 'AbortError') { setFailed(true); setSavedMsg('Sharing isn’t available in this browser.') }
    }
  }

  function openAdd() {
    if (!scanSessionId) return // scan-only adds; catalog view never adds
    setForm(EMPTY_ITEM); setEditing(false); setConfirmRemove(false); setSavedMsg(''); setSaveOpen(true); setDetailPane('details')
  }

  function openEdit() {
    const it = collectionItem
    const { holder, notes } = splitLegacyHolder(it)
    setForm({
      holder,
      notes,
      gradeCompany: it.grade_company || '',
      grade: it.grade || '',
      cert: it.certification_number || '',
      condition: it.condition || '',
      purchasePrice: it.purchase_price ?? '',
      quantity: it.quantity ?? 1,
    })
    setEditing(true); setConfirmRemove(false); setSavedMsg(''); setSaveOpen(true); setDetailPane('details')
  }

  async function doSave() {
    unlockIdentifySound() // inside the tap gesture, before any await
    setSaving(true); setSavedMsg(''); setFailed(false)
    try {
      if (editing) {
        const row = await updateCollectionItem(collectionItem.id, form)
        if (onItemChanged) onItemChanged({ ...collectionItem, ...row })
        setSavedMsg('Changes saved.')
      } else {
        await saveToCollection({
          cardId: card.id, scanSessionId,
          frontScanSessionId: scanPhotos?.front?.sessionId || null,
          backScanSessionId: scanPhotos?.back?.sessionId || null,
          ...form,
        })
        // Server already recorded feedback + exemplars in the save
        // transaction (0048); this awaited call is an idempotent belt.
        if (scanSessionId) await recordScanFeedback({ sessionId: scanSessionId, action: 'saved_to_collection', cardId: card.id, slabbed: form.gradeCompany ? true : undefined })
        setSavedMsg('Saved to your collection.')
      }
      setSaveOpen(false)
      if (onSaved) onSaved()
      // New scanned-card save only (not edits/removes): let the scanner
      // confirm and return to the camera. Errors stay here with the error.
      if (!editing && onScanSaved) onScanSaved(card, { gradeCompany: form.gradeCompany || null, grade: form.grade || null })
    } catch (e) {
      setFailed(true)
      setSavedMsg(`Could not save: ${e.message}`)
    } finally { setSaving(false) }
  }

  async function doRemove() {
    setSaving(true); setSavedMsg(''); setFailed(false)
    try {
      const r = await deleteCollectionItems([collectionItem.id])
      if (r.failed.length) throw new Error(r.failed[0].message)
      if (onSaved) onSaved()
      onBack()
    } catch (e) {
      setFailed(true)
      setConfirmRemove(false)
      setSavedMsg(`Could not remove: ${e.message}`)
    } finally { setSaving(false) }
  }

  const owned = collectionItem ? splitLegacyHolder(collectionItem) : null

  return (
    <div className="detail">
      {/* Photo fills the top */}
      <div className="detail-photo" data-collection-photo={COLLECTION_USER_PHOTO_MARKER}>
        {(() => {
          const shown = side === 'back'
            ? detailPhoto({ userUrl: userBack, catalogUrl: back })
            : detailPhoto({ userUrl: userFront, catalogUrl: img })
          if (!shown.url) {
            const label = rights?.rights_gated ? IMAGE_UNAVAILABLE_LABEL : 'No reference photo'
            // Founder: tap the missing tile to add the photo right here.
            if (founderTools) return (
              <button type="button" className="detail-photo-missing founder-photo-add-tile"
                onClick={() => setFounderSheetOpen(true)}
                aria-label={`Add ${side} photo as Founder`}>
                {label}<span>🍃 Tap to add the {side} photo</span>
              </button>
            )
            return <div className="detail-photo-missing">{label}</div>
          }
          return (<>
            <img src={shown.url} alt={`${side === 'back' ? 'Back of ' : ''}${card.subject_name || card.name || 'card'}`}
              onError={() => {
                if (shown.isUserPhoto) { if (side === 'back') setUserBack(null); else setUserFront(null) }
                else if (side === 'back') { setBack(null); setSide('front') }
              }} />
            {shown.isUserPhoto && <span className="your-photo-badge">Your photo</span>}
          </>)
        })()}
        {(back || userBack) && (
          <div className="flip-toggle" role="group" aria-label="Card side">
            <button className={side === 'front' ? 'on' : ''} aria-label="Show front of card" aria-pressed={side === 'front'} onClick={() => setSide('front')}>Front</button>
            <button className={side === 'back' ? 'on' : ''} aria-label="Show back of card" aria-pressed={side === 'back'} onClick={() => setSide('back')}>Back</button>
          </div>
        )}
        <button className="detail-back" onClick={onBack} aria-label="Back"><Icon name="back" /></button>
        <button className="detail-share" onClick={share} aria-label="Share"><Icon name="share" /></button>
        {founderTools && (
          <button type="button" className="founder-photos-btn"
            onClick={() => setFounderSheetOpen(true)}
            aria-label="Edit card photos as Founder">🍃 Founder photos</button>
        )}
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

        <PriceEstimate card={card} triggerLookup scanSessionId={scanSessionId} gradeCompany={collectionItem?.grade_company || null} grade={collectionItem?.grade || null} />

        {pills.length > 0 && (
          <div className="pills">
            {pills.map((p) => <span key={p} className="pill">{p}</span>)}
          </div>
        )}

        <p className="muted small">{rightsNotice(card.category, rights?.attribution_text)}</p>
        <div className="detail-share-row"><ShareCardButton card={card} price={latest} imageUrl={rights && canDisplayImage({ ...rights, category: card.category }, 'share') ? img : null} /></div>
        {(onSell || onListings) && (
          <div className="mkt-actions detail-marketplace-actions">
            {onListings && <button type="button" className="btn-ghost" onClick={onListings}>Marketplace listings for this card</button>}
            {onSell && <button type="button" className="btn-primary" onClick={onSell}>{collectionItem ? 'Sell yours' : 'Sell this card'}</button>}
          </div>
        )}
        <div className="segmented-tabs detail-tabs" role="tablist" aria-label="Card detail sections">
          {[['overview', 'Overview'], ['sales', 'Sales'], ['details', 'Details']].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={detailPane === id}
              className={detailPane === id ? 'segmented-tab on' : 'segmented-tab'}
              onClick={() => { setDetailPane(id); if (id === 'sales' && !salesOpen) openSales() }}>{label}</button>
          ))}
        </div>

        {detailPane === 'overview' && (<>
        <h2 className="details-h">Database match</h2>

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

        </>)}
        {detailPane === 'sales' && (<>
        <h2 className="details-h">Recorded sales</h2>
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
        </>)}
        {detailPane === 'details' && (<>
        <h2 className="details-h">Details</h2>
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
          {allOpen ? 'Show less' : 'View all details'}
        </button>

        {collectionItem && (
          <div className="owned-note">
            ✓ In your collection{collectionItem.quantity > 1 ? ` · Qty ${collectionItem.quantity}` : ''}
            {collectionItem.grade_company && collectionItem.grade ? ` · ${collectionItem.grade_company} ${collectionItem.grade}` : ''}
            {collectionItem.certification_number ? <div>Cert {collectionItem.certification_number}</div> : null}
            {owned.holder ? <div>Holder: {owned.holder}</div> : null}
            {collectionItem.purchase_price != null ? <div>Paid {fmtPrice(collectionItem.purchase_price)}</div> : null}
            {owned.notes ? <div>Notes: {owned.notes}</div> : null}
          </div>
        )}
        {savedMsg && <div className={failed ? 'saved-msg err' : 'saved-msg'} role="status">{savedMsg}</div>}

        </>)}
        {saveOpen && <div className="detail-save-sheet" ref={(el) => { if (el && !el.dataset.shown) { el.dataset.shown = '1'; el.scrollIntoView({ block: 'start' }) } }}><ItemForm form={form} setForm={setForm} hideQuantity={!editing} /></div>}
      </div>

      {founderTools && founderSheetOpen && (
        <FounderCardPhotoSheet cardId={card.id}
          onClose={() => setFounderSheetOpen(false)}
          onChanged={refreshCatalogPhotos} />
      )}

      {/* Sticky actions. Owned cards: edit / remove. Otherwise: save. */}
      <div className="detail-sticky">
        {saveOpen ? (
          <>
            <button className="btn-primary" disabled={saving} onClick={doSave}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Confirm Save'}</button>
            <button className="btn-ghost" disabled={saving} onClick={() => { setSaveOpen(false); setSavedMsg('') }}>Cancel</button>
          </>
        ) : confirmRemove ? (
          <>
            <button className="btn-primary btn-danger" disabled={saving} onClick={doRemove}>{saving ? 'Removing…' : 'Yes, remove it'}</button>
            <button className="btn-ghost" disabled={saving} onClick={() => setConfirmRemove(false)}>Keep</button>
          </>
        ) : collectionItem ? (
          <>
            <button className="btn-primary" onClick={openEdit}>Edit</button>
            {scanSessionId && <button className="btn-ghost" onClick={openAdd}>Add this scanned copy</button>}
            <button className="btn-ghost err" onClick={() => { setSavedMsg(''); setConfirmRemove(true) }}>Remove</button>
          </>
        ) : scanSessionId ? (
          <button className="btn-primary" onClick={openAdd}>Save scanned card to Collection</button>
        ) : (
          <p className="muted small scan-to-add-note">Scan this card to add it to your collection — catalog cards can&apos;t be added, so collection values stay honest.</p>
        )}
      </div>
    </div>
  )
}
