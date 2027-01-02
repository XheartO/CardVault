import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getMarketplaceListings, getMyMarketplace, createMarketplaceListing,
  updateMarketplaceListing, endMarketplaceListing, buyMarketplaceListing,
  makeMarketplaceOffer, respondMarketplaceOffer, advanceMarketplaceTransaction,
  reportMarketplaceListing, markMarketplaceNotificationsRead, uploadListingPhotos,
  listingPhotoUrl, getSignedImageUrl, searchCards, getCardVariants, getCategories,
  submitUserReview, setBlocked, fmtPrice, fmtDate, CONDITION_OPTIONS, displayCondition,
} from './supabase'
import {
  MARKETPLACE_BETA_NOTE, LISTING_STATUSES, OFFER_STATUSES, DEAL_STATUSES,
  parseMoney, listingTotal, gradeLabel, variantLabel, validateListingForm,
  dealActions, offerActions, friendlyMarketplaceError, isOfferExpired,
  catalogPhotoAllowed, REPORT_REASONS,
} from './marketplace.js'
import FollowSocial from './FollowSocial.jsx'
import UserRatings from './UserRatings.jsx'
import { HandleText, PersonName, IridescentMentions } from './HandleText.jsx'

const nameOf = (p) => p?.display_name || (p?.username ? `@${p.username}` : 'Collector')
const COMPANIES = ['PSA', 'BGS', 'CGC', 'SGC']

function ListingPhoto({ listing, className }) {
  const own = listing?.photos?.[0]
  const [catalogSrc, setCatalogSrc] = useState(null)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    let live = true
    setBroken(false)
    setCatalogSrc(null)
    if (!own && catalogPhotoAllowed(listing) && listing?.catalog_photo) {
      getSignedImageUrl(listing.catalog_photo)
        .then((url) => { if (live) setCatalogSrc(url) })
        .catch(() => { if (live) setCatalogSrc(null) })
    } else setCatalogSrc(null)
    return () => { live = false }
  }, [own, listing?.id, listing?.catalog_photo])
  const src = own ? listingPhotoUrl(own) : catalogSrc
  if (!src || broken) return <span className={`thumb-missing ${className || ''}`}>No photo</span>
  return <img className={className} src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
}

function SellerLine({ listing }) {
  const seller = listing.seller || {}
  const r = listing.seller_ratings?.seller
  return (
    <span className="mkt-seller-line">
      <HandleText username={seller.username || 'collector'} />
      {seller.is_founder ? ' · Founder' : ''}
      {r?.count ? ` · ★ ${Number(r.average).toFixed(1)} (${r.count})` : ' · No seller ratings yet'}
    </span>
  )
}

function ListingCard({ listing, onOpen }) {
  return (
    <button type="button" className="mkt-card" onClick={() => onOpen(listing)}>
      <span className="mkt-card-img-wrap"><ListingPhoto listing={listing} className="mkt-card-img" /></span>
      <span className="mkt-card-title">{listing.title}</span>
      <span className="mkt-card-meta">{variantLabel(listing.variant)} · {gradeLabel(listing)}
        {listing.condition ? ` · ${displayCondition(listing.condition)}` : ''}</span>
      <span className="mkt-card-price">{fmtPrice(listing.price)}
        <span className="muted small"> + {Number(listing.shipping_price) ? fmtPrice(listing.shipping_price) : 'free'} shipping</span>
      </span>
      <SellerLine listing={listing} />
      {listing.featured && <span className="mkt-status mkt-featured">Featured</span>}
      {listing.status !== 'active' && <span className="mkt-status">{LISTING_STATUSES[listing.status] || listing.status}</span>}
    </button>
  )
}

function ListingDetail({ listing, uid, onBack, onChanged, onMessage, onOpenProfile, onOpenCard }) {
  const [offer, setOffer] = useState('')
  const [offerMsg, setOfferMsg] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [photoIdx, setPhotoIdx] = useState(0)
  const [catalogSrc, setCatalogSrc] = useState(null)
  const own = listing.seller_id === uid
  const photos = listing.photos?.length ? listing.photos : []
  useEffect(() => {
    let live = true
    setCatalogSrc(null)
    if (!photos.length && catalogPhotoAllowed(listing) && listing.catalog_photo) {
      getSignedImageUrl(listing.catalog_photo)
        .then((url) => { if (live) setCatalogSrc(url) })
        .catch(() => { if (live) setCatalogSrc(null) })
    } else setCatalogSrc(null)
    return () => { live = false }
  }, [listing.id, listing.catalog_photo, photos.length])
  const photoSrc = photos[photoIdx] ? listingPhotoUrl(photos[photoIdx]) : catalogSrc

  async function run(key, fn, done) {
    setBusy(key); setErr(''); setMsg('')
    try { await fn(); setMsg(done); onChanged?.() }
    catch (e) { setErr(friendlyMarketplaceError(e)) }
    setBusy('')
  }

  return (
    <div className="mkt-detail">
      <button type="button" className="btn-ghost" onClick={onBack}>‹ Marketplace</button>
      <div className="mkt-detail-photo">
        {photoSrc ? <img src={photoSrc} alt={listing.title} /> : <div className="detail-photo-missing">No photo</div>}
        {photos.length > 1 && (
          <div className="mkt-photo-dots">
            {photos.map((p, i) => (
              <button key={p} type="button" aria-label={`Photo ${i + 1}`}
                className={i === photoIdx ? 'dot on' : 'dot'} onClick={() => setPhotoIdx(i)} />
            ))}
          </div>
        )}
      </div>
      <p className="muted small">{photos.length ? 'Seller photos of the exact card' : 'Catalog reference photo'}</p>
      <p className="muted small">{listing.source === 'manual'
        ? 'Manual-lookup listing — not scan-verified. Check seller photos, variant, condition and cert before buying.'
        : 'Scan-verified listing — from the seller\'s scanned collection/scan.'}</p>
      <h1>{listing.title}</h1>
      <p className="mkt-detail-price">{fmtPrice(listing.price)}
        <span className="muted"> + {Number(listing.shipping_price) ? fmtPrice(listing.shipping_price) : 'free'} shipping
          {' · '}{fmtPrice(listingTotal(listing))} total</span></p>
      <dl className="detail-table">
        <div><dt>Variant</dt><dd>{variantLabel(listing.variant)}</dd></div>
        <div><dt>Grade</dt><dd>{gradeLabel(listing)}{listing.certification_number ? ` · Cert ${listing.certification_number}` : ''}</dd></div>
        <div><dt>Condition</dt><dd>{listing.condition ? displayCondition(listing.condition) : '—'}</dd></div>
        <div><dt>Shipping</dt><dd>{listing.shipping_method || 'Tracked shipping'}</dd></div>
        <div><dt>Status</dt><dd>{LISTING_STATUSES[listing.status] || listing.status}</dd></div>
        <div><dt>Listed</dt><dd>{fmtDate(listing.created_at)}</dd></div>
      </dl>
      {listing.description && <p className="mkt-desc">{listing.description}</p>}
      <button type="button" className="btn-ghost" onClick={() => onOpenCard?.(listing.card_id)}>
        View catalog card + price estimate
      </button>

      <section className="panel mkt-seller-panel" aria-label="Seller">
        <h2><PersonName profile={listing.seller} showHandle={false} /></h2>
        <SellerLine listing={listing} />
        <UserRatings userId={listing.seller_id} ratings={listing.seller_ratings} />
        {!own && <FollowSocial userId={listing.seller_id} onOpenProfile={onOpenProfile} onMessage={onMessage} />}
        <div className="mkt-actions">
          {listing.seller?.username && (
            <button type="button" className="btn-ghost" onClick={() => onOpenProfile?.(listing.seller.username)}>
              View profile
            </button>
          )}
          {!own && <button type="button" className="btn-ghost" onClick={() => onMessage?.(listing.seller)}>Message seller</button>}
        </div>
      </section>

      {msg && <p className="ok" role="status">{msg}</p>}
      {err && <p className="err" role="alert">{err}</p>}

      {!own && listing.status === 'active' && (
        <section className="panel" aria-label="Buy or offer">
          <p className="muted small">{MARKETPLACE_BETA_NOTE}</p>
          <button type="button" className="btn-primary" disabled={!!busy}
            onClick={() => run('buy', () => buyMarketplaceListing(listing.id),
              'Reserved for you. Open Deals to arrange payment with the seller.')}>
            {busy === 'buy' ? 'Reserving…' : `Buy / reserve — ${fmtPrice(listingTotal(listing))} total`}
          </button>
          {listing.accepts_offers ? (
            <div className="mkt-offer-form">
              <label>Your offer ($)
                <input inputMode="decimal" value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="e.g. 40" />
              </label>
              <label>Message (optional)
                <input value={offerMsg} maxLength={500} onChange={(e) => setOfferMsg(e.target.value)} />
              </label>
              <button type="button" className="btn-ghost" disabled={!!busy || !offer}
                onClick={() => run('offer', async () => {
                  await makeMarketplaceOffer(listing.id, parseMoney(offer, { label: 'Offer' }), offerMsg)
                  setOffer(''); setOfferMsg('')
                }, 'Offer sent. It expires in 72 hours if unanswered.')}>
                {busy === 'offer' ? 'Sending…' : 'Make offer'}
              </button>
            </div>
          ) : <p className="muted small">Seller is not accepting offers on this listing.</p>}
          <div className="mkt-actions">
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => {
                const pick = window.prompt(`Why are you reporting this listing?\n${REPORT_REASONS.map((r, i) => `${i + 1}. ${r.replaceAll('_', ' ')}`).join('\n')}\nEnter a number, optionally followed by details.`)
                if (pick) {
                  const idx = Number.parseInt(pick, 10) - 1
                  const category = REPORT_REASONS[idx] || 'other'
                  const detail = pick.replace(/^\s*\d+[.)]?\s*/, '').trim()
                  run('report', () => reportMarketplaceListing(listing.id, detail ? `${category}: ${detail}` : category), 'Reported. Thank you.')
                }
              }}>Report listing</button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => {
                if (!window.confirm('Block this seller? Their listings and messages will be hidden, and open offers between you cannot be accepted.')) return
                run('block', async () => { await setBlocked(listing.seller_id, true); onBack?.() },
                  'Blocked. Their listings and messages are hidden from you.')
              }}>Block seller</button>
          </div>
        </section>
      )}
      {own && <p className="muted">This is your listing. Edit or end it from Sell → My listings.</p>}
    </div>
  )
}

function SellForm({ collection, history, preset, onDone }) {
  const [source, setSource] = useState(preset?.collectionItem ? 'collection' : 'manual')
  const [itemId, setItemId] = useState(preset?.collectionItem?.id || '')
  const [scanId, setScanId] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [card, setCard] = useState(preset?.card || preset?.collectionItem?.cards || null)
  const [variants, setVariants] = useState([])
  const [variantId, setVariantId] = useState(preset?.collectionItem?.variant_id || '')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [form, setForm] = useState({
    price: '', shippingPrice: '5', shippingMethod: 'Tracked shipping',
    acceptsOffers: true, description: '',
    gradeCompany: preset?.collectionItem?.grade_company || '',
    grade: preset?.collectionItem?.grade || '',
    cert: preset?.collectionItem?.certification_number || '',
    condition: preset?.collectionItem?.condition || '',
  })
  const set = (k) => (e) => setForm((f) => ({
    ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
  }))

  const identifiedScans = useMemo(
    () => (history || []).filter((h) => h.status === 'done' && h.identified_card_id && h.card),
    [history])

  useEffect(() => {
    if (!card?.id) { setVariants([]); return }
    getCardVariants(card.id).then((rows) => {
      setVariants(rows)
      setVariantId((cur) => cur || rows.find((v) => v.is_default)?.id || rows[0]?.id || '')
    }).catch(() => setVariants([]))
  }, [card?.id])

  function pickItem(id) {
    setItemId(id)
    const item = (collection || []).find((i) => i.id === id)
    if (!item) return
    setCard(item.cards || null)
    setVariantId(item.variant_id || '')
    setForm((f) => ({
      ...f, gradeCompany: item.grade_company || '', grade: item.grade || '',
      cert: item.certification_number || '', condition: item.condition || '',
    }))
  }

  function pickScan(id) {
    setScanId(id)
    const scan = identifiedScans.find((h) => h.id === id)
    if (scan?.card) { setCard(scan.card); setVariantId('') }
  }

  async function search(e) {
    e.preventDefault()
    setErr('')
    try { setResults(await searchCards(query, 12)) }
    catch (error) { setErr(friendlyMarketplaceError(error)) }
  }

  async function publish(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    try {
      const clean = validateListingForm({ ...form, cardId: card?.id, photoCount: files.length, source })
      const photoPaths = await uploadListingPhotos(files)
      const listing = await createMarketplaceListing({
        p_card_id: card.id,
        p_variant_id: variantId || null,
        p_collection_item_id: source === 'collection' ? itemId || null : null,
        p_scan_session_id: source === 'scan' ? scanId || null : null,
        p_price: clean.price,
        p_shipping_price: clean.shippingPrice,
        p_shipping_method: clean.shippingMethod,
        p_accepts_offers: clean.acceptsOffers,
        p_description: clean.description,
        p_grade_company: clean.gradeCompany,
        p_grade: clean.grade,
        p_certification_number: clean.certificationNumber,
        p_condition: clean.condition,
        p_photo_paths: photoPaths,
      })
      onDone(listing)
    } catch (error) { setErr(friendlyMarketplaceError(error)) }
    setBusy(false)
  }

  return (
    <form className="mkt-sell-form" onSubmit={publish}>
      <h2>Sell a card</h2>
      <p className="muted small">{MARKETPLACE_BETA_NOTE}</p>
      <div className="chip-row" role="tablist" aria-label="Listing source">
        {[['collection', 'From collection'], ['scan', 'From a scan'], ['manual', 'Manual lookup']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={source === id}
            className={'chip' + (source === id ? ' on' : '')} onClick={() => setSource(id)}>{label}</button>
        ))}
      </div>

      {source === 'collection' && (
        <label>Collection item
          <select value={itemId} onChange={(e) => pickItem(e.target.value)} required>
            <option value="">Pick from your collection…</option>
            {(collection || []).map((i) => (
              <option key={i.id} value={i.id}>
                #{i.cards?.card_number} {i.cards?.subject_name || i.cards?.name}
                {i.grade_company && i.grade ? ` · ${i.grade_company} ${i.grade}` : ' · Raw'}
              </option>
            ))}
          </select>
          {collection?.length === 0 && <span className="muted small">Your collection is empty — scan a card first.</span>}
        </label>
      )}
      {source === 'scan' && (
        <label>Identified scan
          <select value={scanId} onChange={(e) => pickScan(e.target.value)} required>
            <option value="">Pick a scan…</option>
            {identifiedScans.map((h) => (
              <option key={h.id} value={h.id}>
                #{h.card.card_number} {h.card.subject_name || h.card.name} · {fmtDate(h.created_at)}
              </option>
            ))}
          </select>
          {identifiedScans.length === 0 && <span className="muted small">No identified scans yet.</span>}
        </label>
      )}
      {source === 'manual' && (
        <div className="mkt-manual-search">
          <label>Find the exact card
            <input value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Player, set, or card number" />
          </label>
          <button type="button" className="btn-ghost" onClick={search} disabled={query.trim().length < 2}>
            Search catalog
          </button>
          <div className="results">
            {results.map((c) => (
              <button key={c.id} type="button" className="result-row"
                onClick={() => { setCard(c); setVariantId(''); setResults([]) }}>
                <span><b>#{c.card_number} {c.subject_name || c.name}</b><br />
                  <span className="muted">{c.set_name || ''}</span></span><span>›</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {card && (
        <p className="ok">Listing: <b>#{card.card_number} {card.subject_name || card.name}</b>
          <span className="muted"> · {card.set_name || ''}</span></p>
      )}
      <label>Exact variant / finish
        <select value={variantId} onChange={(e) => setVariantId(e.target.value)}>
          <option value="">Base / default variant</option>
          {variants.map((v) => <option key={v.id} value={v.id}>{variantLabel(v)}{v.is_default ? ' (default)' : ''}</option>)}
        </select>
      </label>
      <div className="form-row">
        <label>Price ($) <input inputMode="decimal" value={form.price} onChange={set('price')} required /></label>
        <label>Shipping ($) <input inputMode="decimal" value={form.shippingPrice} onChange={set('shippingPrice')} /></label>
      </div>
      <label>Shipping method <input value={form.shippingMethod} onChange={set('shippingMethod')} /></label>
      <div className="form-row">
        <label>Grade company
          <select value={form.gradeCompany} onChange={set('gradeCompany')}>
            <option value="">Raw / ungraded</option>
            {COMPANIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Grade <input value={form.grade} onChange={set('grade')} placeholder="10" /></label>
      </div>
      <label>Certification # <input value={form.cert} onChange={set('cert')} /></label>
      <label>Condition
        <select value={form.condition} onChange={set('condition')}>
          <option value="">—</option>
          {CONDITION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Description
        <textarea value={form.description} maxLength={2000} rows={3} onChange={set('description')}
          placeholder="Flaws, centering, what's included…" />
      </label>
      <label className="mkt-check">
        <input type="checkbox" checked={form.acceptsOffers} onChange={set('acceptsOffers')} />
        Accept offers
      </label>
      <label>{source === 'manual' ? 'Your photos of the exact card (2–8, front + back required for manual listings)' : 'Your photos of the exact card (1–8, front + back recommended)'}
        <input type="file" accept="image/*" multiple
          onChange={(e) => setFiles([...e.target.files].slice(0, 8))} />
      </label>
      {files.length > 0 && <p className="muted small">{files.length} photo{files.length === 1 ? '' : 's'} selected</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <button type="submit" className="btn-primary" disabled={busy || !card}>
        {busy ? 'Publishing…' : 'Publish listing'}
      </button>
    </form>
  )
}

function MyListings({ listings, onChanged, onOpen }) {
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [prices, setPrices] = useState({})
  if (!listings?.length) return <p className="muted">No listings yet. Publish your first card above.</p>
  async function run(key, fn) {
    setBusy(key); setErr('')
    try { await fn(); onChanged() } catch (e) { setErr(friendlyMarketplaceError(e)) }
    setBusy('')
  }
  return (
    <div className="mkt-my-listings">
      <h2>My listings</h2>
      {err && <p className="err" role="alert">{err}</p>}
      {listings.map((l) => (
        <div key={l.id} className="panel mkt-row-panel">
          <button type="button" className="mkt-row-main" onClick={() => onOpen(l)}>
            <ListingPhoto listing={l} className="result-thumb" />
            <span><b>{l.title}</b><br />
              <span className="muted">{fmtPrice(l.price)} + {fmtPrice(l.shipping_price)} shipping ·
                {' '}{LISTING_STATUSES[l.status] || l.status}</span></span>
          </button>
          {l.status === 'active' && (
            <div className="mkt-actions">
              <input inputMode="decimal" aria-label={`New price for ${l.title}`}
                placeholder="New price" value={prices[l.id] || ''}
                onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))} />
              <button type="button" className="btn-ghost" disabled={busy === l.id || !prices[l.id]}
                onClick={() => run(l.id, () => updateMarketplaceListing(l.id, {
                  price: parseMoney(prices[l.id]),
                }))}>Update price</button>
              <button type="button" className="btn-ghost err" disabled={busy === l.id}
                onClick={() => run(l.id, () => endMarketplaceListing(l.id))}>End listing</button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function Offers({ offers, uid, onChanged, onMessage }) {
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [counters, setCounters] = useState({})
  if (!offers?.length) return <p className="muted">No offers yet. Offers you make and receive show up here.</p>
  async function run(id, action, amount) {
    setBusy(id); setErr('')
    try { await respondMarketplaceOffer(id, action, amount); onChanged() }
    catch (e) { setErr(friendlyMarketplaceError(e)) }
    setBusy('')
  }
  return (
    <div>
      {err && <p className="err" role="alert">{err}</p>}
      {offers.map((o) => {
        const incoming = o.seller_id === uid
        const other = incoming ? o.buyer : o.seller
        const actions = offerActions(o, uid)
        return (
          <div key={o.id} className="panel mkt-row-panel">
            <p><b>{o.listing?.title}</b></p>
            <p className="muted small">
              {incoming ? 'Offer from' : 'Your offer to'} <PersonName profile={other} /> ·
              {' '}{fmtPrice(o.amount)}
              {o.counter_amount ? ` · counter ${fmtPrice(o.counter_amount)}` : ''} ·
              {' '}{isOfferExpired(o) ? 'Expired' : (OFFER_STATUSES[o.status] || o.status)} · expires {fmtDate(o.expires_at)}
            </p>
            {o.message && <p>“{o.message}”</p>}
            <div className="mkt-actions">
              {actions.includes('accept') && (
                <button type="button" className="btn-primary" disabled={busy === o.id}
                  onClick={() => run(o.id, 'accept')}>Accept {fmtPrice(o.amount)}</button>
              )}
              {actions.includes('counter') && (<>
                <input inputMode="decimal" aria-label="Counter amount" placeholder="Counter $"
                  value={counters[o.id] || ''}
                  onChange={(e) => setCounters((c) => ({ ...c, [o.id]: e.target.value }))} />
                <button type="button" className="btn-ghost" disabled={busy === o.id || !counters[o.id]}
                  onClick={() => {
                    try { run(o.id, 'counter', parseMoney(counters[o.id], { label: 'Counter' })) }
                    catch (e) { setErr(e.message) }
                  }}>Counter</button>
              </>)}
              {actions.includes('decline') && (
                <button type="button" className="btn-ghost" disabled={busy === o.id}
                  onClick={() => run(o.id, 'decline')}>Decline</button>
              )}
              {actions.includes('accept_counter') && (
                <button type="button" className="btn-primary" disabled={busy === o.id}
                  onClick={() => run(o.id, 'accept_counter')}>Accept counter {fmtPrice(o.counter_amount)}</button>
              )}
              {actions.includes('decline_counter') && (
                <button type="button" className="btn-ghost" disabled={busy === o.id}
                  onClick={() => run(o.id, 'decline_counter')}>Decline counter</button>
              )}
              {actions.includes('withdraw') && (
                <button type="button" className="btn-ghost" disabled={busy === o.id}
                  onClick={() => run(o.id, 'withdraw')}>Withdraw</button>
              )}
              <button type="button" className="btn-ghost" onClick={() => onMessage?.(other)}>Message</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Deals({ transactions, uid, onChanged, onMessage }) {
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [tracking, setTracking] = useState({})
  const [reviews, setReviews] = useState({})
  if (!transactions?.length) {
    return <p className="muted">No deals yet. Buy/reserve a listing or accept an offer and the deal lifecycle shows up here.</p>
  }
  async function run(id, fn) {
    setBusy(id); setErr('')
    try { await fn(); onChanged() } catch (e) { setErr(friendlyMarketplaceError(e)) }
    setBusy('')
  }
  return (
    <div>
      <p className="muted small">{MARKETPLACE_BETA_NOTE}</p>
      {err && <p className="err" role="alert">{err}</p>}
      {transactions.map((t) => {
        const seller = t.seller_id === uid
        const other = seller ? t.buyer : t.seller
        const actions = dealActions(t, uid)
        const review = reviews[t.id] || { rating: 5, comment: '' }
        return (
          <div key={t.id} className="panel mkt-row-panel">
            <p><b>{t.listing?.title || 'Marketplace deal'}</b></p>
            <p className="muted small">
              {seller ? 'You sold to' : 'You bought from'} <PersonName profile={other} /> ·
              {' '}{fmtPrice(t.amount)} + {fmtPrice(t.shipping_amount)} shipping =
              {' '}{fmtPrice(t.total_amount)} · {DEAL_STATUSES[t.status] || t.status}
            </p>
            {t.tracking_number && (
              <p className="muted small">Tracking: {t.carrier ? `${t.carrier} ` : ''}{t.tracking_number}</p>
            )}
            {t.dispute_reason && <p className="err small">Dispute: {t.dispute_reason}</p>}
            {t.status === 'pending' && (
              <p className="muted small">Arrange payment with <PersonName profile={other} /> in Messages.
                The seller confirms receipt here — IridesMint never holds the money.</p>
            )}
            <div className="mkt-actions">
              {actions.includes('confirm_payment_received') && (
                <button type="button" className="btn-primary" disabled={busy === t.id}
                  onClick={() => run(t.id, () => advanceMarketplaceTransaction(t.id, 'confirm_payment_received'))}>
                  Confirm payment received
                </button>
              )}
              {actions.includes('mark_shipped') && (<>
                <input aria-label="Carrier" placeholder="Carrier (USPS…)"
                  value={tracking[t.id]?.carrier || ''}
                  onChange={(e) => setTracking((s) => ({ ...s, [t.id]: { ...s[t.id], carrier: e.target.value } }))} />
                <input aria-label="Tracking number" placeholder="Tracking #"
                  value={tracking[t.id]?.number || ''}
                  onChange={(e) => setTracking((s) => ({ ...s, [t.id]: { ...s[t.id], number: e.target.value } }))} />
                <button type="button" className="btn-primary" disabled={busy === t.id || !tracking[t.id]?.number}
                  onClick={() => run(t.id, () => advanceMarketplaceTransaction(t.id, 'mark_shipped', {
                    carrier: tracking[t.id]?.carrier, trackingNumber: tracking[t.id]?.number,
                  }))}>Mark shipped</button>
              </>)}
              {actions.includes('confirm_received') && (
                <button type="button" className="btn-primary" disabled={busy === t.id}
                  onClick={() => run(t.id, () => advanceMarketplaceTransaction(t.id, 'confirm_received'))}>
                  Confirm delivery
                </button>
              )}
              {actions.includes('cancel') && (
                <button type="button" className="btn-ghost err" disabled={busy === t.id}
                  onClick={() => run(t.id, () => advanceMarketplaceTransaction(t.id, 'cancel'))}>
                  Cancel unpaid deal
                </button>
              )}
              {actions.includes('open_dispute') && (
                <button type="button" className="btn-ghost err" disabled={busy === t.id}
                  onClick={() => {
                    const reason = window.prompt('What went wrong with this deal?')
                    if (reason) run(t.id, () => advanceMarketplaceTransaction(t.id, 'open_dispute', { reason }))
                  }}>Open dispute</button>
              )}
              <button type="button" className="btn-ghost" onClick={() => onMessage?.(other)}>Message</button>
            </div>
            {actions.includes('review') && (
              <div className="mkt-review">
                <p><b>Rate <PersonName profile={other} /> as {seller ? 'buyer' : 'seller'}</b></p>
                <div className="mkt-stars" role="radiogroup" aria-label="Star rating">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={review.rating === n}
                      aria-label={`${n} star${n === 1 ? '' : 's'}`}
                      className={n <= review.rating ? 'star full mkt-star-btn' : 'star mkt-star-btn'}
                      onClick={() => setReviews((r) => ({ ...r, [t.id]: { ...review, rating: n } }))}>★</button>
                  ))}
                </div>
                <input value={review.comment} maxLength={1000} placeholder="Optional comment"
                  aria-label="Review comment"
                  onChange={(e) => setReviews((r) => ({ ...r, [t.id]: { ...review, comment: e.target.value } }))} />
                <button type="button" className="btn-primary" disabled={busy === t.id}
                  onClick={() => run(t.id, () => submitUserReview(t.id, review.rating, review.comment || null))}>
                  Submit rating
                </button>
              </div>
            )}
            {t.my_review && <p className="ok small">You rated this deal ★ {t.my_review.rating}</p>}
          </div>
        )
      })}
    </div>
  )
}

export default function MarketplaceView({
  uid, collection, history, initialPane = 'browse', sellerFilter = null,
  cardFilter = null, sellPreset = null, onMessage, onOpenProfile, onOpenCard,
}) {
  const [pane, setPane] = useState(initialPane)
  const [listings, setListings] = useState(null)
  const [mine, setMine] = useState(null)
  const [detail, setDetail] = useState(null)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [categories, setCategories] = useState([])
  const [sort, setSort] = useState('newest')
  const [err, setErr] = useState('')
  const searchTimer = useRef(null)

  const loadBrowse = useCallback(async () => {
    try {
      setListings(await getMarketplaceListings({
        search, category: category || null, sort,
        sellerId: sellerFilter?.id || null, cardId: cardFilter || null,
      }))
      setErr('')
    } catch (e) { setErr(friendlyMarketplaceError(e)); setListings([]) }
  }, [search, category, sort, sellerFilter?.id, cardFilter])

  const loadMine = useCallback(async () => {
    try { setMine(await getMyMarketplace()) }
    catch (e) { setErr(friendlyMarketplaceError(e)) }
  }, [])

  const refresh = useCallback(() => { loadBrowse(); loadMine() }, [loadBrowse, loadMine])

  useEffect(() => { loadMine() }, [loadMine])
  useEffect(() => {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(loadBrowse, 250)
    return () => clearTimeout(searchTimer.current)
  }, [loadBrowse])
  useEffect(() => { getCategories().then(setCategories).catch(() => {}) }, [])
  useEffect(() => { setPane(initialPane) }, [initialPane])

  const unread = mine?.unread_notifications || 0
  const openOffers = (mine?.offers || []).filter((o) => ['pending', 'countered'].includes(o.status)).length

  if (detail) {
    return (
      <ListingDetail listing={detail} uid={uid} onBack={() => setDetail(null)}
        onChanged={refresh} onMessage={onMessage} onOpenProfile={onOpenProfile}
        onOpenCard={onOpenCard} />
    )
  }

  return (
    <div className="marketplace">
      <div className="mkt-head">
        <div>
          <h1>Marketplace</h1>
          <p className="muted small">Invite beta · no IridesMint payment or fees yet</p>
        </div>
        <span className="marketplace-soon-badge">Beta</span>
      </div>
      <div className="segmented-tabs mkt-tabs" role="tablist" aria-label="Marketplace sections">
        {[['browse', 'Browse'], ['sell', 'Sell'],
          ['offers', `Offers${openOffers ? ` (${openOffers})` : ''}`],
          ['deals', 'Deals'],
          ['alerts', `Alerts${unread ? ` (${unread})` : ''}`]].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pane === id}
            className={pane === id ? 'segmented-tab on' : 'segmented-tab'}
            onClick={() => { setPane(id); refresh() }}>{label}</button>
        ))}
      </div>
      {err && <p className="err" role="alert">{err} <button type="button" className="view-all" onClick={refresh}>Retry</button></p>}

      {pane === 'browse' && (<>
        {sellerFilter && <p className="muted">Listings by <b><PersonName profile={sellerFilter} /></b></p>}
        {cardFilter && <p className="muted">Listings for this exact card</p>}
        <div className="mkt-browse-tools">
          <input className="search-input round" type="search" value={search}
            placeholder="Search listings…" aria-label="Search listings"
            onChange={(e) => setSearch(e.target.value)} />
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.slug || c.id} value={c.slug}>{c.name}</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort listings">
            <option value="newest">Newest</option>
            <option value="featured">Featured first</option>
            <option value="price_low">Price: low to high</option>
            <option value="price_high">Price: high to low</option>
          </select>
        </div>
        {!listings && <p className="muted">Loading listings…</p>}
        {listings?.length === 0 && (
          <div className="panel">
            <p><b>No live listings{search || category ? ' match that search' : ' yet'}.</b></p>
            <p className="muted">No fake listings here — be the first beta seller.</p>
            <button type="button" className="btn-primary" onClick={() => setPane('sell')}>Sell a card</button>
          </div>
        )}
        <div className="mkt-grid">
          {listings?.map((l) => <ListingCard key={l.id} listing={l} onOpen={setDetail} />)}
        </div>
      </>)}

      {pane === 'sell' && (<>
        <SellForm collection={collection} history={history} preset={sellPreset}
          onDone={(listing) => { refresh(); setDetail(listing) }} />
        <MyListings listings={mine?.my_listings} onChanged={refresh} onOpen={setDetail} />
      </>)}

      {pane === 'offers' && (
        <Offers offers={mine?.offers} uid={uid} onChanged={refresh} onMessage={onMessage} />
      )}
      {pane === 'deals' && (
        <Deals transactions={mine?.transactions} uid={uid} onChanged={refresh} onMessage={onMessage} />
      )}
      {pane === 'alerts' && (<>
        <div className="mkt-actions">
          <button type="button" className="btn-ghost" disabled={!unread}
            onClick={async () => { await markMarketplaceNotificationsRead().catch(() => {}); loadMine() }}>
            Mark all read
          </button>
        </div>
        {!mine?.notifications?.length && <p className="muted">No marketplace alerts yet.</p>}
        {mine?.notifications?.map((n) => (
          <div key={n.id} className={`panel mkt-row-panel${n.read_at ? '' : ' mkt-unread'}`}>
            <p><b><IridescentMentions text={n.title} /></b> <span className="muted small">{fmtDate(n.created_at)}</span></p>
            {n.body && <p className="muted"><IridescentMentions text={n.body} /></p>}
          </div>
        ))}
      </>)}
    </div>
  )
}
