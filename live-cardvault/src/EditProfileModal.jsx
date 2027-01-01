import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_AVATARS, claimUsername, updateProfile, uploadAvatar, uploadCover } from './supabase'
import { COVER_DEFAULTS, resolveCover } from './features/profile/FbProfile.jsx'
import {
  PROFILE_ACCENTS, PROFILE_BANNERS, SHOWCASE_MAX, accentById, bannerById,
  togglePinned, writeCustomization,
} from './features/profile/leveling'
import { registerBackHandler } from './navigation.js'
import {
  EDIT_PROFILE_TABS, customizationFromDraft, editProfileDirty, editProfileDraft,
  profilePatchFromDraft, validateEditProfile,
} from './editProfile.js'
import './edit-profile.css'

const itemId = (it) => String(it?.id ?? it?.collection_item_id ?? it?.card_id ?? '')
const itemName = (it) => {
  const c = it?.cards || it || {}
  const name = c.subject_name || c.name || c.card_name || 'Card'
  return c.card_number ? `#${c.card_number} ${name}` : name
}

export default function EditProfileModal({ profile, custom, collection = [], onClose, onSaved }) {
  const initial = useMemo(() => editProfileDraft(profile, custom), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState(initial)
  const [pane, setPane] = useState('profile')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const dialogRef = useRef(null)
  const dirty = editProfileDirty(draft, initial)
  const accent = accentById(draft.accent)
  const banner = bannerById(draft.banner)
  const coverSrc = resolveCover(draft.coverUrl)

  function patch(next) {
    setDraft((d) => ({ ...d, ...next }))
    setMsg('')
  }

  function requestClose() {
    if (busy) return
    if (dirty && !window.confirm('Discard your unsaved profile changes?')) return
    onClose()
  }

  useEffect(() => registerBackHandler('edit-profile', requestClose, {
    priority: 110, label: 'Back to profile', visible: false,
  }))

  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.querySelector('[data-autofocus]')?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); requestClose(); return }
      if (e.key !== 'Tab') return
      const focusable = [...(dialogRef.current?.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [href]',
      ) || [])].filter((el) => el.offsetParent !== null)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', onKey)
    }
  }) // requestClose intentionally reads the latest draft/busy state

  async function upload(kind, file) {
    if (!file) return
    setBusy(kind)
    setMsg('')
    try {
      const url = kind === 'avatar' ? await uploadAvatar(file) : await uploadCover(file)
      patch(kind === 'avatar' ? { avatarUrl: url } : { coverUrl: url })
      setMsg(`${kind === 'avatar' ? 'Avatar' : 'Cover'} uploaded — tap Save to keep it.`)
    } catch (e) {
      setMsg(`Upload failed: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  async function save() {
    const error = validateEditProfile(draft, profile)
    if (error) { setMsg(error); return }
    setBusy('save')
    setMsg('')
    try {
      let savedProfile = profile
      const username = draft.username.trim().toLowerCase()
      if (!profile?.username && username) {
        const claimed = await claimUsername(username)
        if (!claimed.ok) throw new Error(claimed.error)
        savedProfile = claimed.profile || savedProfile
      }
      savedProfile = await updateProfile(profilePatchFromDraft(draft)) || savedProfile
      const clean = writeCustomization(customizationFromDraft(draft))
      let note = 'Profile saved.'
      try {
        await updateProfile({
          bio: clean.bio, favorite: clean.favorite, goat: clean.goat,
          accent: clean.accent, banner: clean.banner,
          showcase_card_ids: clean.showcaseIds, visibility: clean.visibility,
        })
      } catch {
        note = 'Profile saved. Bio, style and showcase are saved on this device for now — server sync arrives with the profile update.'
      }
      onSaved(savedProfile, clean, note)
      onClose()
    } catch (e) {
      setMsg(`Could not save: ${e.message}`)
    } finally {
      setBusy('')
    }
  }

  const visibilityRows = [
    ['collection', 'Public collection', 'Other collectors can browse your saved cards. Purchase prices and private notes are never shown.'],
    ['showcase', 'Showcase shelf', 'Your pinned cards on your public profile.'],
    ['badges', 'Badge wall', 'Your accolades on your public profile.'],
    ['wishlist', 'Wishlist', 'Cards you are hunting, when wishlist launches.'],
  ]

  return (
    <div className="edit-profile-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose() }}>
      <section ref={dialogRef} className="edit-profile-modal" role="dialog" aria-modal="true" aria-labelledby="edit-profile-title">
        <header className="edit-profile-head">
          <button type="button" className="edit-profile-close" aria-label="Close edit profile" onClick={requestClose} disabled={!!busy}>×</button>
          <div>
            <h2 id="edit-profile-title">Edit profile</h2>
            <p>Everything about your IridesMint profile, in one place.</p>
          </div>
          <button type="button" className="edit-profile-save-top" onClick={save} disabled={!!busy || !dirty}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
        </header>

        <div className="edit-profile-preview" style={{ '--ep-accent': accent.color }}>
          <div className="edit-profile-preview-cover" style={{ background: banner.css }}>
            {coverSrc && <img src={coverSrc} alt="" />}
          </div>
          <div className="edit-profile-preview-body">
            {draft.avatarUrl
              ? <img className="edit-profile-preview-avatar" src={draft.avatarUrl} alt="" />
              : <span className="edit-profile-preview-avatar edit-profile-preview-ph">{(draft.displayName || draft.username || '?').slice(0, 1).toUpperCase()}</span>}
            <div>
              <b>{draft.displayName.trim() || (draft.username ? `@${draft.username}` : 'Collector')}</b>
              <span>{draft.username ? `@${draft.username}` : 'No username claimed yet'}</span>
              {draft.bio.trim() && <p>{draft.bio.trim()}</p>}
            </div>
          </div>
        </div>

        <div className="edit-profile-tabs" role="tablist" aria-label="Edit profile sections">
          {EDIT_PROFILE_TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={pane === id}
              className={pane === id ? 'on' : ''} onClick={() => setPane(id)}>{label}</button>
          ))}
        </div>

        <div className="edit-profile-body">
          {pane === 'profile' && (<>
            <label className="edit-profile-field">
              Display name
              <input data-autofocus value={draft.displayName} maxLength={60} placeholder="Display name"
                onChange={(e) => patch({ displayName: e.target.value })} />
            </label>
            <label className="edit-profile-field">
              Username
              <input value={draft.username} maxLength={20} placeholder="3–20 letters, numbers or _"
                disabled={!!profile?.username} autoCapitalize="none" autoCorrect="off"
                onChange={(e) => patch({ username: e.target.value.toLowerCase() })} />
              <small>{profile?.username
                ? 'Your username is your permanent IridesMint handle and profile link.'
                : 'Claim your permanent handle and public profile link.'}</small>
            </label>
            <label className="edit-profile-field">
              Bio
              <textarea value={draft.bio} maxLength={160} placeholder="Collector of… hunter of…"
                onChange={(e) => patch({ bio: e.target.value })} />
              <small>{draft.bio.length}/160</small>
            </label>
            <label className="edit-profile-field">
              Favorite team / player / Pokémon
              <input value={draft.favorite} maxLength={60} placeholder="e.g. LeBron James"
                onChange={(e) => patch({ favorite: e.target.value })} />
            </label>
            <label className="edit-profile-field">
              GOAT pick 🐐
              <input value={draft.goat} maxLength={60} placeholder="Settle it once and for all"
                onChange={(e) => patch({ goat: e.target.value })} />
            </label>
          </>)}

          {pane === 'photos' && (<>
            <h3>Avatar</h3>
            <p className="edit-profile-hint">Pick an IridesMint avatar or upload your own photo.</p>
            <div className="avatar-picker">
              {DEFAULT_AVATARS.map((a) => (
                <button key={a} type="button" aria-label={`IridesMint avatar ${a}`} aria-pressed={draft.avatarUrl === a}
                  className={draft.avatarUrl === a ? 'avatar-opt selected' : 'avatar-opt'}
                  onClick={() => patch({ avatarUrl: a })}>
                  <img src={a} alt="" />
                </button>
              ))}
            </div>
            <div className="edit-profile-actions">
              <label className="btn-ghost avatar-upload">
                {busy === 'avatar' ? 'Uploading…' : 'Upload your own photo'}
                <input type="file" accept="image/*" hidden disabled={!!busy}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; upload('avatar', f) }} />
              </label>
              {draft.avatarUrl && <button type="button" className="btn-ghost" onClick={() => patch({ avatarUrl: null })}>Remove avatar</button>}
            </div>

            <h3>Cover photo</h3>
            <p className="edit-profile-hint">Pick an IridesMint cover made for you, or upload your own.</p>
            <div className="fb-cover-grid">
              {COVER_DEFAULTS.map((c) => (
                <button key={c.id} type="button" aria-label={`Cover: ${c.name}`} aria-pressed={draft.coverUrl === `cover:${c.id}`}
                  className={draft.coverUrl === `cover:${c.id}` ? 'fb-cover-opt selected' : 'fb-cover-opt'}
                  onClick={() => patch({ coverUrl: `cover:${c.id}` })}>
                  <img src={c.url} alt="" /><span>{c.name}</span>
                </button>
              ))}
            </div>
            <div className="edit-profile-actions">
              <label className="btn-ghost avatar-upload">
                {busy === 'cover' ? 'Uploading…' : 'Upload your own cover'}
                <input type="file" accept="image/*" hidden disabled={!!busy}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; upload('cover', f) }} />
              </label>
              {draft.coverUrl && <button type="button" className="btn-ghost" onClick={() => patch({ coverUrl: null })}>Remove cover</button>}
            </div>
          </>)}

          {pane === 'style' && (<>
            <div className="edit-profile-field">
              Accent color
              <div className="ph-swatches">
                {PROFILE_ACCENTS.map((a) => (
                  <button key={a.id} type="button" title={a.name} aria-label={a.name} aria-pressed={draft.accent === a.id}
                    className={`ph-swatch${draft.accent === a.id ? ' ph-on' : ''}`} style={{ background: a.color }}
                    onClick={() => patch({ accent: a.id })} />
                ))}
              </div>
            </div>
            <div className="edit-profile-field">
              Banner
              <div className="ph-banner-opts">
                {PROFILE_BANNERS.map((b) => (
                  <button key={b.id} type="button" aria-pressed={draft.banner === b.id}
                    className={`ph-banner-opt${draft.banner === b.id ? ' ph-on' : ''}`} style={{ background: b.css }}
                    onClick={() => patch({ banner: b.id })}>{b.name}</button>
                ))}
              </div>
            </div>
            <h3>Showcase shelf</h3>
            <p className="edit-profile-hint">Pin up to {SHOWCASE_MAX} favorite cards. {draft.showcaseIds.length}/{SHOWCASE_MAX} pinned.</p>
            {collection?.length ? (
              <div className="ph-pin-list edit-profile-showcase">
                {collection.slice(0, 60).map((it) => {
                  const pinned = draft.showcaseIds.includes(itemId(it))
                  return (
                    <div key={itemId(it)} className="ph-pin-row">
                      <span>{itemName(it)}{it.grade_company && it.grade ? ` · ${it.grade_company} ${it.grade}` : ''}</span>
                      <button type="button" className={pinned ? 'ph-on' : ''} aria-pressed={pinned} onClick={() => {
                        const next = togglePinned(draft.showcaseIds, itemId(it), SHOWCASE_MAX)
                        if (next.full) { setMsg(`Showcase shelf holds ${SHOWCASE_MAX} cards — unpin one first.`); return }
                        patch({ showcaseIds: next.ids })
                      }}>{pinned ? '📌 Pinned' : 'Pin'}</button>
                    </div>
                  )
                })}
              </div>
            ) : <p className="edit-profile-hint">Save cards to your collection, then pin your favorites here.</p>}
          </>)}

          {pane === 'privacy' && (<>
            <h3>Visibility</h3>
            {visibilityRows.map(([key, label, hint]) => (
              <div key={key} className="ph-vis-row">
                <span>{label}<small>{hint}</small></span>
                <button type="button" role="switch" aria-checked={draft.visibility[key]} aria-label={label}
                  className={`ph-switch${draft.visibility[key] ? ' ph-on' : ''}`}
                  onClick={() => patch({ visibility: { ...draft.visibility, [key]: !draft.visibility[key] } })} />
              </div>
            ))}
            <div className="ph-vis-row">
              <span>Seller trust badge 🔒<small>Always visible once you sell — buyers need to see your seller rank and record.</small></span>
              <button type="button" role="switch" aria-checked="true" aria-label="Seller trust badge (always visible)"
                className="ph-switch ph-on" disabled />
            </div>
          </>)}

          {msg && <p className={/could not|failed|must|use 3|holds/i.test(msg) ? 'err' : 'ok'} role="status">{msg}</p>}
        </div>

        <footer className="edit-profile-foot">
          <button type="button" className="btn-ghost" onClick={requestClose} disabled={!!busy}>Cancel</button>
          <button type="button" className="btn-primary" onClick={save} disabled={!!busy || !dirty}>
            {busy === 'save' ? 'Saving…' : dirty ? 'Save profile' : 'No changes'}
          </button>
        </footer>
      </section>
    </div>
  )
}
