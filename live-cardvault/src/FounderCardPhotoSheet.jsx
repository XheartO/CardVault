import { useEffect, useState } from 'react'
import {
  founderAdminCardPhotos, founderAdminSetCardPhoto,
  founderAdminRemoveCardPhoto, uploadFounderCardPhoto,
  deleteFounderCardPhotoObject, imageUrl,
} from './supabase.js'
import {
  groupCardPhotos, cardPhotoLabel, isFounderUploadPath,
} from './founderAdmin.js'

// Founder card-photo editor usable anywhere a card is opened (Jan 1):
// Travis taps a card anywhere in the app, hits "Founder photos" (or
// taps the missing-photo tile), and adds/replaces/removes front/back
// photos in place. Rendered only for Travis's Founder accounts
// (isFounderAdminProfile) — convenience gating only; every RPC
// re-checks @starboytravi/@xhearto + is_founder + secured auth
// server-side (0055), and each change is audit-logged with the reason.
export default function FounderCardPhotoSheet({ cardId, onClose, onChanged }) {
  const [data, setData] = useState(null)
  const [variantId, setVariantId] = useState('')
  const [reason, setReason] = useState('Founder photo fix from card view')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let live = true
    founderAdminCardPhotos(cardId)
      .then((r) => { if (live) setData(r) })
      .catch((e) => { if (live) setErr(`Card photos unavailable: ${e.message}`) })
    return () => { live = false }
  }, [cardId])

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function refresh() {
    const fresh = await founderAdminCardPhotos(cardId)
    setData(fresh)
    if (onChanged) onChanged(fresh)
    return fresh
  }

  // Add (replaceImage null) or replace one front/back photo. Upload
  // first, then the audited RPC; a failed RPC cleans up the upload,
  // and a replaced founder-upload object is deleted best-effort.
  async function setPhoto(side, file, replaceImage = null) {
    if (!file || !data?.card?.id) return
    if (reason.trim().length < 3) {
      setErr('Enter an audit reason first — it goes in the audit log.')
      return
    }
    const label = `${replaceImage ? 'Replace' : 'Add'} ${side} photo`
    setBusy(label); setErr(''); setMsg('')
    let uploaded = null
    try {
      uploaded = await uploadFounderCardPhoto(file)
      await founderAdminSetCardPhoto(
        data.card.id,
        replaceImage ? replaceImage.variant_id : (variantId || null),
        side, uploaded, replaceImage?.id || null, reason)
      if (replaceImage && isFounderUploadPath(replaceImage.storage_path)) {
        deleteFounderCardPhotoObject(replaceImage.storage_path).catch(() => {})
      }
      await refresh()
      setMsg(`${label} saved and audit-logged. Shows in beta now; scanner embedding pending.`)
    } catch (e) {
      if (uploaded) deleteFounderCardPhotoObject(uploaded).catch(() => {})
      setErr(`${label} failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  async function removePhoto(image) {
    if (reason.trim().length < 3) {
      setErr('Enter an audit reason first — it goes in the audit log.')
      return
    }
    if (!window.confirm(`Remove this ${image.side} photo from the catalog?`)) return
    setBusy('Remove photo'); setErr(''); setMsg('')
    try {
      const result = await founderAdminRemoveCardPhoto(image.id, reason)
      if (result?.delete_storage_object) {
        deleteFounderCardPhotoObject(image.storage_path).catch(() => {})
      }
      await refresh()
      setMsg('Photo removed and audit-logged.')
    } catch (e) {
      setErr(`Remove photo failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  const card = data?.card
  return (
    <div className="founder-sheet-backdrop" role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="founder-sheet" role="dialog" aria-modal="true"
        aria-label="Founder card photos">
        <div className="founder-sheet-head">
          <h3>🍃 Founder photos</h3>
          <button type="button" className="btn-ghost" onClick={onClose}
            aria-label="Close founder photos">Done</button>
        </div>
        {card && (
          <p className="muted small">
            {card.subject_name || card.name} #{card.card_number}
            {' · '}{[card.year, card.manufacturer, card.set_name, card.category]
              .filter(Boolean).join(' · ')}
          </p>
        )}
        <p className="muted small">
          Add, replace, or remove this card&apos;s front/back catalog
          photos. Uploads enter as T3/beta, rights unverified — visible
          in the beta app, never public/share until rights review.
          Every change is audit-logged.
        </p>
        {err && <p className="err" role="alert">{err}</p>}
        {msg && <p className="ok" role="status">{msg}</p>}
        {!data && !err && <p className="muted">Loading card photos…</p>}
        {data && (<>
          <label className="founder-admin-field">
            Audit reason
            <input className="search-input" value={reason} maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why are you making this change?" />
          </label>
          <label className="founder-admin-field">
            New photos belong to
            <select className="search-input" value={variantId}
              onChange={(e) => setVariantId(e.target.value)}>
              <option value="">Base / no variant</option>
              {(data.variants || []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.variant_name || 'Variant'}{v.is_default ? ' (default)' : ''}
                </option>
              ))}
            </select>
          </label>
          {['front', 'back'].map((side) => (
            <div key={side}>
              <h4 className="founder-card-photo-side">
                {side === 'front' ? 'Front' : 'Back'}
              </h4>
              <div className="founder-card-photo-grid">
                {groupCardPhotos(data.images)[side].map((image) => (
                  <figure key={image.id} className="founder-card-photo">
                    <img src={imageUrl(image.storage_path)}
                      alt={`${side} of ${card?.name || 'card'}`} />
                    <figcaption>
                      {cardPhotoLabel(image, data.variants)}
                    </figcaption>
                    <div className="founder-admin-actions">
                      <label className="btn-ghost founder-photo-file">
                        Replace
                        <input type="file" accept="image/*" hidden
                          disabled={!!busy}
                          onChange={(e) => {
                            setPhoto(side, e.target.files?.[0], image)
                            e.target.value = ''
                          }} />
                      </label>
                      <button type="button" className="btn-ghost"
                        disabled={!!busy}
                        onClick={() => removePhoto(image)}>
                        Remove
                      </button>
                    </div>
                  </figure>
                ))}
                {groupCardPhotos(data.images)[side].length === 0
                  && <p className="muted">No {side} photo yet — add one below.</p>}
              </div>
              <label className="btn-primary founder-photo-file">
                {busy === `Add ${side} photo` ? 'Uploading…' : `Add ${side} photo`}
                <input type="file" accept="image/*" hidden
                  disabled={!!busy}
                  onChange={(e) => {
                    setPhoto(side, e.target.files?.[0])
                    e.target.value = ''
                  }} />
              </label>
            </div>
          ))}
        </>)}
      </section>
    </div>
  )
}
