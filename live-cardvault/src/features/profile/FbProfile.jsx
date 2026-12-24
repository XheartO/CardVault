import { brandLeaf } from '../../brandLeaf'
import FounderBadge from './FounderBadge.jsx'
import { bannerById } from './leveling'
import './fb-profile.css'

/** Facebook-style profile (Dec 24, 2026, Travis screenshot layout):
 * full cover, huge centered circular avatar overlapping, camera buttons
 * on cover + avatar, centered name with verified-style Founder check,
 * subtitle, followers/following, bio, friends row, Dashboard/Create
 * buttons, sticky tabs, intro + feed post cards. No share-a-note bubble
 * (Travis correction Dec 24). IridesMint branding — leaf, iridescent. */

export { COVER_DEFAULTS } from './covers.js'
import { COVER_DEFAULTS } from './covers.js'
export const resolveCover = (v) => !v ? null : v.startsWith('cover:') ? (COVER_DEFAULTS.find((c) => c.id === v.slice(6))?.url || null) : v

export function FbHeader({ profile, name, subtitle, bio, bannerId, actions, onEditCover, onAvatarFile, onEditProfile, onShare, children }) {
  const initials = (profile?.display_name || profile?.username || name || '?').slice(0, 1).toUpperCase()
  const banner = bannerById(bannerId)
  const cover = resolveCover(profile?.cover_url)
  return (
    <header className="fb-head">
      <div className="fb-cover" style={{ background: banner.css }}>
        {cover
          ? <img className="fb-cover-img" src={cover} alt="" />
          : <><img className="fb-cover-leaf" src={brandLeaf} alt="" aria-hidden="true" /><span className="fb-cover-glow" aria-hidden="true" /></>}
        {(onEditProfile || onShare) && (
          <div className="fb-cover-tools">
            {onEditProfile && <button type="button" className="fb-cover-tool" aria-label="Edit profile" onClick={onEditProfile}>✎</button>}
            {onShare && <button type="button" className="fb-cover-tool" aria-label="Share profile" onClick={onShare}>•••</button>}
          </div>
        )}
        {onEditCover && (
          <button type="button" className="fb-cam fb-cam-cover" aria-label="Edit cover photo" onClick={onEditCover}>📷</button>
        )}
      </div>
      <div className="fb-head-body">
        <div className="fb-avatar-wrap">
          {profile?.avatar_url
            ? <img className="fb-avatar" src={profile.avatar_url} alt="" />
            : <span className="fb-avatar fb-avatar-ph">{initials}</span>}
          {onAvatarFile
            ? (
              <label className="fb-cam fb-cam-avatar" aria-label="Change profile photo">
                📷
                <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onAvatarFile(f) }} />
              </label>
            )
            : <img className="fb-avatar-leaf" src={brandLeaf} alt="" aria-hidden="true" />}
        </div>
        <h1 className="fb-name">
          {name}
          {profile?.is_founder && <span className="fb-verified" title="Founder of IridesMint" aria-label="Founder of IridesMint">✓</span>}
          {onEditProfile && <button type="button" className="fb-name-chev" aria-label="Edit profile" onClick={onEditProfile}>⌄</button>}
        </h1>
        {subtitle && <p className="fb-subtitle">{subtitle}</p>}
        {profile?.username && <p className="fb-handle">@{profile.username}</p>}
        {(profile?.is_founder || profile?.is_og || profile?.is_beta_tester) && (
          <p className="og-row founder-row fb-badges">
            {profile.is_founder && <FounderBadge compact />}
            {profile.is_og && <span className="og-badge" title="Founding OG — season zero">🍃 OG</span>}
            {profile.is_beta_tester && <span className="beta-badge" title="Closed-beta tester">🧪 Beta</span>}
          </p>
        )}
        {children}
        {bio && <p className="fb-bio">{bio}</p>}
        {actions && <div className="fb-actions">{actions}</div>}
      </div>
    </header>
  )
}

export function FbTabs({ value, onChange, options }) {
  return (
    <div className="fb-tabs" role="tablist" aria-label="Profile sections">
      {options.map(([id, text]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id}
          className={value === id ? 'fb-tab on' : 'fb-tab'}
          onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  )
}

export function FbIntro({ title = 'Intro', rows, children }) {
  return (
    <section className="fb-card fb-intro" aria-label={title}>
      <h2>{title}</h2>
      {rows?.filter(([, v]) => v).map(([label, value]) => (
        <p key={label} className="fb-intro-row"><span aria-hidden="true">{label}</span>{value}</p>
      ))}
      {children}
    </section>
  )
}

/** Weekly progress card (screenshot layout): real scan count this week. */
export function FbWeekly({ done, goal = 8, onOpen, onDismiss }) {
  const pct = Math.min(100, Math.round((done / goal) * 100))
  return (
    <section className="fb-card fb-weekly" aria-label="Weekly progress">
      <div className="fb-weekly-head">
        <h2>Weekly progress</h2>
        {onDismiss && <button type="button" className="fb-weekly-x" aria-label="Dismiss weekly progress" onClick={onDismiss}>✕</button>}
      </div>
      <p className="fb-weekly-sub">Complete steps this week to help you reach your goals.</p>
      <button type="button" className="fb-weekly-row" onClick={onOpen}>
        <span className="fb-weekly-icon" aria-hidden="true">✎</span>
        <span className="fb-weekly-text">
          <b>Scan {goal} cards this week</b>
          <span>{done}/{goal} complete</span>
          <span className="fb-weekly-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
        </span>
        <span className="fb-weekly-chev" aria-hidden="true">›</span>
      </button>
    </section>
  )
}

/** Feed-style post card: author row, caption, optional photo, footer. */
export function FbPost({ author, avatarUrl, when, caption, photo, footer, onClick }) {
  const Tag = onClick ? 'button' : 'article'
  return (
    <Tag type={onClick ? 'button' : undefined} className="fb-card fb-post" onClick={onClick}>
      <span className="fb-post-head">
        {avatarUrl
          ? <img className="avatar avatar-sm" src={avatarUrl} alt="" />
          : <span className="avatar avatar-sm avatar-ph">{(author || '?').slice(0, 1).toUpperCase()}</span>}
        <span className="fb-post-meta"><b>{author}</b>{when && <span className="muted small">{when}</span>}</span>
      </span>
      {caption && <span className="fb-post-caption">{caption}</span>}
      {photo}
      {footer && <span className="fb-post-foot muted small">{footer}</span>}
    </Tag>
  )
}
