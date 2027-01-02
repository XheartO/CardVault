import { useCallback, useEffect, useState } from 'react'
import {
  founderAdminOverview, founderAdminSearchUsers, founderAdminRecentSignups,
  founderAdminSetSignupAdmission, founderAdminSetBadge,
  founderAdminSetBetaAdmission, founderAdminSetPremium,
  founderAdminSetModeration, founderAdminSetLimits,
  founderAdminModerateListing, founderAdminResolveReport,
  founderScannerLearningStats, founderExemplarList, founderExemplarSetStatus,
  founderScanCalibrationRefresh, founderRiskShadowOverview,
  founderRightsOverview, founderRightsSetKillSwitch,
  searchCards, getSignedImageUrl, founderAdminCardPhotos, founderAdminSetCardPhoto,
  founderAdminRemoveCardPhoto, uploadFounderCardPhoto,
  deleteFounderCardPhotoObject,
} from './supabase.js'
import {
  entitlementLabel, visibleSignups, signupStatusLabel, signupTitle,
  groupCardPhotos, cardPhotoLabel, isFounderUploadPath,
} from './founderAdmin.js'
import { calibrationLabel, bucketLabel } from './scanCalibration.js'
import { HandleText } from './HandleText.jsx'

function FounderCardPhoto({ image, side, cardName }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    getSignedImageUrl(image.storage_path)
      .then((url) => { if (live) setSrc(url) })
      .catch(() => { if (live) setSrc(null) })
    return () => { live = false }
  }, [image.storage_path])
  return src
    ? <img src={src} alt={`${side} of ${cardName}`} />
    : <span className="thumb-missing">Loading photo…</span>
}

// Founder-only admin (0038). This panel is only rendered for Travis's
// Founder accounts, but that is convenience, not security: every RPC
// re-checks @starboytravi/@xhearto + is_founder + secured auth server-side.
export default function FounderAdmin() {
  const [overview, setOverview] = useState(null)
  const [users, setUsers] = useState([])
  const [query, setQuery] = useState('')
  const [selectedName, setSelectedName] = useState('')
  const [reason, setReason] = useState('Founder admin')
  const [limit, setLimit] = useState('')
  const [inviteOnly, setInviteOnly] = useState(true)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [learning, setLearning] = useState(null)
  const [pendingExemplars, setPendingExemplars] = useState([])
  const [riskShadow, setRiskShadow] = useState(null)
  const [rights, setRights] = useState(null)
  const [signups, setSignups] = useState(null)
  const [hideAnonymous, setHideAnonymous] = useState(true)
  const [cardQuery, setCardQuery] = useState('')
  const [cardResults, setCardResults] = useState([])
  const [cardPhotos, setCardPhotos] = useState(null)
  const [photoVariantId, setPhotoVariantId] = useState('')

  const load = useCallback(async (q = query) => {
    const [ov, found] = await Promise.all([
      founderAdminOverview(),
      founderAdminSearchUsers(q),
    ])
    setOverview(ov)
    founderScannerLearningStats().then(setLearning).catch(() => {})
    founderExemplarList('pending_review', 20).then((r) => setPendingExemplars(Array.isArray(r) ? r : [])).catch(() => {})
    founderRiskShadowOverview(20).then(setRiskShadow).catch(() => {})
    founderRightsOverview().then(setRights).catch(() => {})
    founderAdminRecentSignups(50).then(setSignups).catch(() => setSignups(null))
    setUsers(found?.users || [])
    setLimit(String(ov?.config?.beta_member_limit ?? ''))
    setInviteOnly(Boolean(ov?.config?.invite_only))
    return ov
  }, [query])

  useEffect(() => {
    load('').catch((e) => setErr(`Founder admin unavailable: ${e.message}`))
    // Initial load only; search is explicit below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selected = users.find((u) => u.username === selectedName)
    || overview?.comped?.find((u) => u.username === selectedName)
    || null

  async function run(label, fn, confirmText) {
    if (reason.trim().length < 3) {
      setErr('Enter an admin reason first — it goes in the audit log.')
      return
    }
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(label); setErr(''); setMsg('')
    try {
      await fn()
      await load()
      setMsg(`${label} saved and audit-logged.`)
    } catch (e) {
      setErr(`${label} failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  const search = async () => {
    setBusy('Search'); setErr('')
    try {
      const found = await founderAdminSearchUsers(query)
      setUsers(found?.users || [])
    } catch (e) {
      setErr(`Search failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  const searchCardPhotos = async () => {
    setBusy('Card search'); setErr('')
    try {
      setCardResults(await searchCards(cardQuery, 12))
    } catch (e) {
      setErr(`Card search failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  const openCardPhotos = async (cardId) => {
    setBusy('Card photos'); setErr('')
    try {
      setCardPhotos(await founderAdminCardPhotos(cardId))
      setPhotoVariantId('')
    } catch (e) {
      setErr(`Card photos unavailable: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  // Add (replaceImage null) or replace one front/back photo. Upload
  // first, then the audited RPC; a failed RPC cleans up the upload,
  // and a replaced founder-upload object is deleted best-effort.
  const setCardPhoto = async (side, file, replaceImage = null) => {
    if (!file || !cardPhotos?.card?.id) return
    if (reason.trim().length < 3) {
      setErr('Enter an admin reason first — it goes in the audit log.')
      return
    }
    const label = `${replaceImage ? 'Replace' : 'Add'} ${side} photo`
    setBusy(label); setErr(''); setMsg('')
    let uploaded = null
    try {
      uploaded = await uploadFounderCardPhoto(file)
      await founderAdminSetCardPhoto(
        cardPhotos.card.id,
        replaceImage ? replaceImage.variant_id : (photoVariantId || null),
        side, uploaded, replaceImage?.id || null, reason)
      if (replaceImage && isFounderUploadPath(replaceImage.storage_path)) {
        deleteFounderCardPhotoObject(replaceImage.storage_path).catch(() => {})
      }
      setCardPhotos(await founderAdminCardPhotos(cardPhotos.card.id))
      await load()
      setMsg(`${label} saved and audit-logged. Shows in beta now; scanner embedding pending.`)
    } catch (e) {
      if (uploaded) deleteFounderCardPhotoObject(uploaded).catch(() => {})
      setErr(`${label} failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  const removeCardPhoto = async (image) => {
    if (reason.trim().length < 3) {
      setErr('Enter an admin reason first — it goes in the audit log.')
      return
    }
    if (!window.confirm(
      `Remove this ${image.side} photo from the catalog?`)) return
    setBusy('Remove photo'); setErr(''); setMsg('')
    try {
      const result = await founderAdminRemoveCardPhoto(image.id, reason)
      if (result?.delete_storage_object) {
        deleteFounderCardPhotoObject(image.storage_path).catch(() => {})
      }
      setCardPhotos(await founderAdminCardPhotos(cardPhotos.card.id))
      await load()
      setMsg('Photo removed and audit-logged.')
    } catch (e) {
      setErr(`Remove photo failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  if (!overview && !err) return <p className="muted">Loading Founder admin…</p>

  const counts = overview?.counts || {}
  return (
    <div className="founder-admin">
      <p className="sub-beta-note">
        <b>Founder Admin.</b> Locked server-side to @starboytravi and
        @xhearto. Every change needs a reason and is audit-logged.
        Founder itself cannot be granted or revoked here.
      </p>
      {err && <p className="err" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}

      <div className="founder-admin-counts" aria-label="Admin counts">
        {[
          ['Claimed', counts.claimed_profiles],
          ['Beta admitted', counts.beta_admitted],
          ['Comped premium', counts.comped_premium],
          ['Open reports', counts.open_reports],
          ['Active listings', counts.active_listings],
          ['Featured', counts.featured_listings],
          ['Restricted', counts.restricted_accounts],
        ].map(([label, value]) => (
          <span key={label}><b>{value ?? '—'}</b>{label}</span>
        ))}
      </div>

      <label className="founder-admin-field">
        Audit reason
        <input className="search-input" value={reason} maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why are you making this change?" />
      </label>

      <h3>Recent sign-ups</h3>
      {signups ? (
        <>
          <div className="founder-admin-counts" aria-label="Sign-up counts">
            {[
              ['Sign-ups 24h', signups.counts?.signups_24h],
              ['Sign-ups 7d', signups.counts?.signups_7d],
              ['Secured accounts', signups.counts?.secured],
              ['Claimed usernames', signups.counts?.claimed],
              ['Secured, no username', signups.counts?.unclaimed_secured],
              ['Anonymous guests', signups.counts?.anonymous],
            ].map(([label, value]) => (
              <span key={label}><b>{value ?? '—'}</b>{label}</span>
            ))}
          </div>
          <div className="founder-admin-row">
            <label className="founder-admin-check">
              <input type="checkbox" checked={hideAnonymous}
                onChange={(e) => setHideAnonymous(e.target.checked)} />
              Hide anonymous guest sessions
            </label>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => {
                setBusy('Refresh sign-ups'); setErr('')
                founderAdminRecentSignups(50)
                  .then(setSignups)
                  .catch((e) => setErr(`Sign-ups refresh failed: ${e.message}`))
                  .finally(() => setBusy(''))
              }}>
              Refresh sign-ups
            </button>
          </div>
          <div className="founder-admin-users">
            {visibleSignups(signups.signups, { hideAnonymous }).map((s) => (
              <div key={s.id} className="founder-admin-item">
                <b>{s.username
                  ? <HandleText username={s.username} />
                  : signupTitle(s)}</b>
                <span>
                  {s.display_name ? `${s.display_name} · ` : ''}
                  {s.username && s.email ? `${s.email} · ` : ''}
                  {s.is_founder ? 'Founder · ' : ''}{s.is_og ? 'OG · ' : ''}
                  {s.is_beta_tester ? 'Beta · ' : ''}
                  {signupStatusLabel(s)}
                  {s.moderation_status !== 'active' ? ` · ${s.moderation_status}` : ''}
                </span>
                <span>
                  Signed up {new Date(s.signed_up_at).toLocaleString()}
                  {s.provider ? ` · ${s.provider}` : ''}
                  {s.last_sign_in_at
                    ? ` · Last sign-in ${new Date(s.last_sign_in_at).toLocaleString()}`
                    : ' · Never signed in'}
                  {s.beta_admitted_at
                    ? ` · Admitted ${new Date(s.beta_admitted_at).toLocaleString()}`
                    : ''}
                </span>
                {!s.is_anonymous && (
                  <div className="founder-admin-actions">
                    {s.username && (
                      <button type="button" className="btn-ghost" disabled={!!busy}
                        onClick={() => setSelectedName(s.username)}>
                        Manage in Accounts
                      </button>
                    )}
                    <button type="button" className="btn-ghost" disabled={!!busy}
                      onClick={() => run(
                        s.beta_admitted ? 'Revoke beta admission' : 'Grant beta admission',
                        () => founderAdminSetSignupAdmission(s.id, !s.beta_admitted, reason),
                        s.beta_admitted
                          ? `Revoke beta admission for ${signupTitle(s)}?` : null)}>
                      {s.beta_admitted ? 'Revoke admission' : 'Grant admission'}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {visibleSignups(signups.signups, { hideAnonymous }).length === 0
              && <p className="muted">No sign-ups to show.</p>}
          </div>
          <p className="muted small">
            Newest first. Grant admission works before a username is claimed.
            Secured accounts with no username yet show by email so you
            can spot and admit them.
          </p>
        </>
      ) : <p className="muted">Recent sign-ups unavailable (migration 0053).</p>}

      <h3>Scanner learning</h3>
      {learning ? (
        <div className="founder-admin-counts" aria-label="Scanner learning stats">
          {[
            ['Scans done', learning.scans_done],
            ['Confirmed top-1', learning.auto_accept_confirmed],
            ['Corrections', learning.corrections],
            ['Manual after fail', learning.manual_after_fail],
            ['Rejected none', learning.rejected_none],
            ['Exemplars active', learning.exemplars?.active ?? 0],
            ['Exemplars pending', (learning.exemplars?.pending_review ?? 0) + (learning.exemplars?.pending_embedding ?? 0)],
            ['Cards learned', learning.exemplars_active_cards],
            ['Negatives active', learning.negative_exemplars?.active ?? 0],
            ['Negatives pending', (learning.negative_exemplars?.pending_review ?? 0) + (learning.negative_exemplars?.pending_embedding ?? 0)],
          ].map(([label, value]) => (
            <span key={label}><b>{value ?? '—'}</b>{label}</span>
          ))}
        </div>
      ) : <p className="muted">Scanner learning stats unavailable.</p>}
      {(learning?.calibration || []).map((row) => (
        <div key={row.category} className="founder-admin-row">
          <span>{calibrationLabel(row)}
            {(row.buckets || []).map(bucketLabel).filter(Boolean).length > 0
              ? ` · ${(row.buckets || []).map(bucketLabel).filter(Boolean).join(' · ')}`
              : ''}
          </span>
        </div>
      ))}
      <div className="founder-admin-row">
        <span>Confidence calibration (target ≥98% precision, min 30 labels, floor 0.82)</span>
        <button type="button" className="btn-ghost" disabled={!!busy}
          onClick={() => run('Calibration refresh', () => founderScanCalibrationRefresh())}>Refresh calibration</button>
      </div>
      {pendingExemplars.map((e) => (
        <div key={e.id} className="founder-admin-row">
          <span>{e.polarity === 'negative'
            ? `Pending negative: NOT #${e.card_number} ${e.subject_name}${e.chosen_subject_name ? ` (actually #${e.chosen_card_number} ${e.chosen_subject_name})` : ''} by @${e.username || 'unknown'}`
            : `Pending exemplar: #${e.card_number} ${e.subject_name} by @${e.username || 'unknown'}`}</span>
          <button type="button" className="btn-ghost" disabled={!!busy}
            onClick={() => run('Exemplar approve', () => founderExemplarSetStatus(e.id, true))}>Approve</button>
          <button type="button" className="btn-ghost" disabled={!!busy}
            onClick={() => run('Exemplar deactivate', () => founderExemplarSetStatus(e.id, false))}>Deactivate</button>
        </div>
      ))}

      <h3>Risk (shadow)</h3>
      <p className="muted small">
        Phase 0 shadow mode: signals are hashed and would-be actions
        logged only. Nothing is enforced — no blocks, restrictions, or
        warnings.
      </p>
      {riskShadow ? (
        <>
          <div className="founder-admin-counts" aria-label="Risk shadow stats">
            {[
              ['Observations', riskShadow.total_observations],
              ['Last 7 days', riskShadow.observations_7d],
              ['Accounts seen', riskShadow.distinct_profiles],
              ['Installs seen', riskShadow.distinct_installs],
              ['Would watch', riskShadow.by_action_7d?.watch ?? 0],
              ['Would verify+', (riskShadow.by_action_7d?.verify ?? 0)
                + (riskShadow.by_action_7d?.restrict ?? 0)
                + (riskShadow.by_action_7d?.block ?? 0)],
            ].map(([label, value]) => (
              <span key={label}><b>{value ?? '—'}</b>{label}</span>
            ))}
          </div>
          {(riskShadow.recent || []).slice(0, 10).map((o, i) => (
            <div key={`${o.created_at}-${i}`} className="founder-admin-row">
              <span>
                @{o.username || 'unknown'} · {o.would_be_action} · score {o.score}
                {o.exempt ? ' · exempt' : ''}
                {o.matched_signal_types?.length
                  ? ` · matched ${o.matched_signal_types.join(', ')}` : ''}
                {o.shared_signal_types?.length
                  ? ` · shared ${o.shared_signal_types.join(', ')}` : ''}
                {` · ${o.context} · ${new Date(o.created_at).toLocaleString()}`}
              </span>
            </div>
          ))}
          {(riskShadow.recent || []).length === 0
            && <p className="muted">No shadow observations yet.</p>}
        </>
      ) : <p className="muted">Risk shadow stats unavailable.</p>}

      <h3>Image rights (T0–T4)</h3>
      <p className="muted small">
        Identification, catalog images, and prices are free forever;
        paid plans charge only for services around cards. Public/share
        surfaces render T0/T1 only, beta T0–T3, T4 quarantine hidden.
        Kill-switch hides a whole category/source slice everywhere
        except internal QA, in one action.
      </p>
      {rights ? (
        <>
          <div className="founder-admin-counts" aria-label="Rights tier counts">
            {['T0','T1','T2','T3','T4'].map((t) => (
              <span key={t}><b>{rights.tiers?.[t] ?? 0}</b>{t}</span>
            ))}
            {['public','beta','hidden'].map((sc) => (
              <span key={sc}><b>{rights.scopes?.[sc] ?? 0}</b>{sc}</span>
            ))}
          </div>
          <p className="muted small">
            {Number(rights.backfill_auto_classified || 0).toLocaleString()} automatically classified ·
            {Number(rights.human_reviewed || 0).toLocaleString()} human-reviewed.
            Automated classification is not legal or licensing approval.
          </p>
          {(rights.by_category || []).map((row) => {
            const sw = (rights.kill_switches || []).find(
              (k) => k.scope_type === 'category' && k.scope_value === row.category)
            const hidden = Boolean(sw?.hidden)
            return (
              <div key={row.category} className="founder-admin-row">
                <span>{row.category}: {row.total} images · T1 {row.t1} · T3 {row.t3} · T4 {row.t4}{hidden ? ' · KILL-SWITCHED' : ''}</span>
                <button type="button" className="btn-ghost" disabled={!!busy}
                  onClick={() => run(hidden ? `Unhide ${row.category}` : `Kill-switch ${row.category}`,
                    () => founderRightsSetKillSwitch('category', row.category, !hidden, reason),
                    hidden ? null : `Hide ALL ${row.category} catalog images from every non-internal surface?`)}>
                  {hidden ? 'Unhide category' : 'Kill-switch category'}
                </button>
              </div>
            )
          })}
          {(rights.by_source || []).filter((r) => r.n >= 100).map((row) => {
            const sw = (rights.kill_switches || []).find(
              (k) => k.scope_type === 'source_name' && k.scope_value === row.source_name)
            const hidden = Boolean(sw?.hidden)
            return (
              <div key={row.source_name} className="founder-admin-row">
                <span>source {row.source_name}: {row.n}{hidden ? ' · KILL-SWITCHED' : ''}</span>
                <button type="button" className="btn-ghost" disabled={!!busy}
                  onClick={() => run(hidden ? `Unhide source ${row.source_name}` : `Kill-switch source ${row.source_name}`,
                    () => founderRightsSetKillSwitch('source_name', row.source_name, !hidden, reason),
                    hidden ? null : `Hide ALL images from source ${row.source_name}?`)}>
                  {hidden ? 'Unhide source' : 'Kill-switch source'}
                </button>
              </div>
            )
          })}
        </>
      ) : <p className="muted">Rights overview unavailable (migration 0046).</p>}

      <h3>Card photos</h3>
      <p className="muted small">
        Add, replace, or remove a card's front/back catalog photos.
        Uploads enter as T3/beta, rights unverified — visible in the
        beta app, never public/share until rights review. New photos
        show immediately; scanner embedding catches up in the embed
        lane. Uses the audit reason above.
      </p>
      <div className="founder-admin-row">
        <input className="search-input" type="search" value={cardQuery}
          placeholder="Search card, player, or number"
          aria-label="Search cards for photo editing"
          onChange={(e) => setCardQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') searchCardPhotos() }} />
        <button type="button" className="btn-primary" disabled={!!busy}
          onClick={searchCardPhotos}>
          Search cards
        </button>
      </div>
      <div className="founder-admin-users">
        {cardResults.map((c) => (
          <button key={c.id} type="button"
            className={cardPhotos?.card?.id === c.id
              ? 'founder-admin-user on' : 'founder-admin-user'}
            disabled={!!busy}
            onClick={() => openCardPhotos(c.id)}>
            <b>{c.subject_name || c.name} #{c.card_number}</b>
            <span>{[c.year, c.manufacturer, c.set_name, c.category]
              .filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
      {cardPhotos?.card && (
        <section className="founder-admin-panel"
          aria-label="Edit card photos">
          <h3>{cardPhotos.card.subject_name || cardPhotos.card.name}
            {' '}#{cardPhotos.card.card_number}</h3>
          <p className="muted small">
            {[cardPhotos.card.year, cardPhotos.card.manufacturer,
              cardPhotos.card.set_name, cardPhotos.card.category]
              .filter(Boolean).join(' · ')}
          </p>
          <label className="founder-admin-field">
            New photos belong to
            <select className="search-input" value={photoVariantId}
              onChange={(e) => setPhotoVariantId(e.target.value)}>
              <option value="">Base / no variant</option>
              {(cardPhotos.variants || []).map((v) => (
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
                {groupCardPhotos(cardPhotos.images)[side].map((image) => (
                  <figure key={image.id} className="founder-card-photo">
                    <FounderCardPhoto image={image} side={side} cardName={cardPhotos.card.name} />
                    <figcaption>
                      {cardPhotoLabel(image, cardPhotos.variants)}
                    </figcaption>
                    <div className="founder-admin-actions">
                      <label className="btn-ghost founder-photo-file">
                        Replace
                        <input type="file" accept="image/*" hidden
                          disabled={!!busy}
                          onChange={(e) => {
                            setCardPhoto(side, e.target.files?.[0], image)
                            e.target.value = ''
                          }} />
                      </label>
                      <button type="button" className="btn-ghost"
                        disabled={!!busy}
                        onClick={() => removeCardPhoto(image)}>
                        Remove
                      </button>
                    </div>
                  </figure>
                ))}
                {groupCardPhotos(cardPhotos.images)[side].length === 0
                  && <p className="muted">No {side} photo yet.</p>}
              </div>
              <label className="btn-ghost founder-photo-file">
                Add {side} photo
                <input type="file" accept="image/*" hidden
                  disabled={!!busy}
                  onChange={(e) => {
                    setCardPhoto(side, e.target.files?.[0])
                    e.target.value = ''
                  }} />
              </label>
            </div>
          ))}
        </section>
      )}

      <h3>Accounts</h3>
      <div className="founder-admin-row">
        <input className="search-input" type="search" value={query}
          placeholder="Search username or display name"
          aria-label="Search accounts"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') search() }} />
        <button type="button" className="btn-primary" disabled={!!busy} onClick={search}>
          Search
        </button>
      </div>
      <div className="founder-admin-users">
        {users.map((u) => (
          <button key={u.id} type="button"
            className={selectedName === u.username ? 'founder-admin-user on' : 'founder-admin-user'}
            onClick={() => setSelectedName(u.username)}>
            <b><HandleText username={u.username} /></b>
            <span>
              {u.is_founder ? 'Founder · ' : ''}{u.is_og ? 'OG · ' : ''}
              {u.is_beta_tester ? 'Beta · ' : ''}{entitlementLabel(u.entitlement)}
              {u.moderation_status !== 'active' ? ` · ${u.moderation_status}` : ''}
            </span>
          </button>
        ))}
        {users.length === 0 && <p className="muted">No claimed accounts match.</p>}
      </div>

      {selected && (
        <section className="founder-admin-panel" aria-label={`Manage @${selected.username}`}>
          <h3><HandleText username={selected.username} /></h3>
          <p className="muted small">
            {entitlementLabel(selected.entitlement)} · Beta admission:{' '}
            {selected.beta_admitted ? 'yes' : 'no'} · Moderation:{' '}
            {selected.moderation_status}
          </p>
          <div className="founder-admin-actions">
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run(selected.is_og ? 'Revoke OG' : 'Grant OG',
                () => founderAdminSetBadge(selected.username, 'og', !selected.is_og, reason))}>
              {selected.is_og ? 'Revoke OG' : 'Grant OG'}
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run(selected.is_beta_tester ? 'Revoke Beta badge' : 'Grant Beta badge',
                () => founderAdminSetBadge(selected.username, 'beta', !selected.is_beta_tester, reason))}>
              {selected.is_beta_tester ? 'Revoke Beta badge' : 'Grant Beta badge'}
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run(selected.beta_admitted ? 'Revoke beta admission' : 'Grant beta admission',
                () => founderAdminSetBetaAdmission(selected.username, !selected.beta_admitted, reason),
                selected.beta_admitted ? `Revoke beta admission for @${selected.username}?` : null)}>
              {selected.beta_admitted ? 'Revoke admission' : 'Grant admission'}
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run('Grant permanent Pro',
                () => founderAdminSetPremium(selected.username, 'pro', reason))}>
              Comp Pro forever
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run('Grant permanent Dealer',
                () => founderAdminSetPremium(selected.username, 'dealer', reason))}>
              Comp Dealer forever
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy || !selected.comp_tier}
              onClick={() => run('Revoke premium comp',
                () => founderAdminSetPremium(selected.username, null, reason),
                `Revoke permanent premium comp for @${selected.username}?`)}>
              Revoke comp
            </button>
            {['active', 'restricted', 'suspended'].map((status) => (
              <button key={status} type="button" className="btn-ghost"
                disabled={!!busy || selected.moderation_status === status}
                onClick={() => run(`Set moderation ${status}`,
                  () => founderAdminSetModeration(selected.username, status, reason),
                  status === 'active' ? null
                    : `${status === 'restricted' ? 'Restrict' : 'Suspend'} @${selected.username} from the marketplace?`)}>
                {status === 'active' ? 'Restore access' : status}
              </button>
            ))}
          </div>
          <p className="muted small">
            Restricted/suspended accounts are blocked from marketplace RPCs
            server-side. Travis's Founder accounts are protected from
            revocation and moderation.
          </p>
        </section>
      )}

      <h3>Limits</h3>
      <div className="founder-admin-row">
        <label className="founder-admin-field">
          Beta member limit
          <input className="search-input" type="number" min="1" max="1000"
            value={limit} onChange={(e) => setLimit(e.target.value)} />
        </label>
        <label className="founder-admin-check">
          <input type="checkbox" checked={inviteOnly}
            onChange={(e) => setInviteOnly(e.target.checked)} />
          Invite-only beta
        </label>
        <button type="button" className="btn-primary" disabled={!!busy}
          onClick={() => run('Update limits',
            () => founderAdminSetLimits(Number(limit), inviteOnly, reason),
            inviteOnly ? null : 'Turn invite-only beta OFF? Anyone secured could claim a username.')}>
          Save limits
        </button>
      </div>

      <h3>Reports</h3>
      {(overview?.reports || []).length === 0 && <p className="muted">No open reports.</p>}
      {(overview?.reports || []).map((r) => (
        <div key={r.id} className="founder-admin-item">
          <b>{r.listing_title || 'Listing'}</b>
          <span className="muted small">
            <HandleText username={r.seller_username || 'unknown'} /> · reported by <HandleText username={r.reporter_username || 'unknown'} /> · {r.status}
          </span>
          <span>{r.reason}</span>
          <div className="founder-admin-actions">
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run('Mark report reviewed',
                () => founderAdminResolveReport(r.id, 'reviewed', false, reason))}>
              Reviewed
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run('Close report',
                () => founderAdminResolveReport(r.id, 'closed', false, reason))}>
              Close
            </button>
            <button type="button" className="btn-ghost" disabled={!!busy}
              onClick={() => run('Close report and end listing',
                () => founderAdminResolveReport(r.id, 'closed', true, reason),
                'Close this report and end the listing?')}>
              Close + end listing
            </button>
          </div>
        </div>
      ))}

      <h3>Listings</h3>
      {(overview?.listings || []).length === 0 && <p className="muted">No active or ended listings.</p>}
      {(overview?.listings || []).map((l) => (
        <div key={l.id} className="founder-admin-item">
          <b>{l.title}</b>
          <span className="muted small">
            <HandleText username={l.seller_username || 'unknown'} /> · {l.status} · ${Number(l.price).toFixed(2)}
            {l.featured_at ? ' · Featured' : ''}
          </span>
          <div className="founder-admin-actions">
            {l.status === 'active' && (
              <button type="button" className="btn-ghost" disabled={!!busy}
                onClick={() => run(l.featured_at ? 'Unfeature listing' : 'Feature listing',
                  () => founderAdminModerateListing(l.id, l.featured_at ? 'unfeature' : 'feature', reason))}>
                {l.featured_at ? 'Unfeature' : 'Feature'}
              </button>
            )}
            {l.status === 'active' && (
              <button type="button" className="btn-ghost" disabled={!!busy}
                onClick={() => run('End listing',
                  () => founderAdminModerateListing(l.id, 'end', reason),
                  'End this listing?')}>
                End listing
              </button>
            )}
            {l.status === 'ended' && (
              <button type="button" className="btn-ghost" disabled={!!busy}
                onClick={() => run('Restore listing',
                  () => founderAdminModerateListing(l.id, 'restore', reason))}>
                Restore listing
              </button>
            )}
          </div>
        </div>
      ))}

      <h3>Audit log</h3>
      {(overview?.audit || []).length === 0 && <p className="muted">No admin actions yet.</p>}
      {(overview?.audit || []).map((a) => (
        <div key={a.id} className="founder-admin-item">
          <b>{a.action}</b>
          <span className="muted small">
            <HandleText username={a.actor_username || 'founder'} /> → {a.target_username ? <HandleText username={a.target_username} /> : a.target_type}
            {' · '}{new Date(a.created_at).toLocaleString()}
          </span>
          <span>{a.reason}</span>
        </div>
      ))}
    </div>
  )
}
