import { brandLeaf } from '../../brandLeaf'
import FounderBadge from './FounderBadge.jsx'
import { HandleText, PersonName } from '../../HandleText.jsx'
import { bannerById } from './leveling'
import './fb-profile.css'

/** Facebook-style profile building blocks (Dec 24, 2026, Travis request):
 * cover banner, overlapping avatar, name/handle/badges, action row,
 * stats strip, sticky tabs, intro card and feed-style post cards.
 * IridesMint branding throughout — leaf cover art, iridescent accents. */

export { COVER_DEFAULTS } from './covers.js'
import { COVER_DEFAULTS } from './covers.js'
export const resolveCover = (v) => !v ? null : v.startsWith('cover:') ? (COVER_DEFAULTS.find((c) => c.id === v.slice(6))?.url || null) : v

export function FbHeader({ profile, name, bio, bannerId, stats, actions, onEditCover, children }) {
  const initials = (profile?.display_name || profile?.username || name || '?').slice(0, 1).toUpperCase()
  const banner = bannerById(bannerId)
  return (
    <header className="fb-head">
      <div className="fb-cover" style={{ background: banner.css }}>
        {resolveCover(profile?.cover_url)
          ? <img className="fb-cover-img" src={resolveCover(profile.cover_url)} alt="" />
          : <><img className="fb-cover-leaf" src={brandLeaf} alt="" aria-hidden="true" /><span className="fb-cover-glow" aria-hidden="true" /></>}
        {onEditCover && <button type="button" className="fb-cover-edit" onClick={onEditCover}>📷 Edit cover</button>}
      </div>
      <div className="fb-head-body">
        <div className="fb-avatar-wrap">
          {profile?.avatar_url
            ? <img className="fb-avatar" src={profile.avatar_url} alt="" />
            : <span className="fb-avatar fb-avatar-ph">{initials}</span>}
          <img className="fb-avatar-leaf" src={brandLeaf} alt="" aria-hidden="true" />
        </div>
        <h1 className="fb-name">{name}</h1>
        {profile?.username && <p className="fb-handle"><HandleText username={profile.username} /></p>}
        {(profile?.is_founder || profile?.is_og || profile?.is_beta_tester) && (
          <p className="og-row founder-row fb-badges">
            {profile.is_founder && <FounderBadge compact />}
            {profile.is_og && <span className="og-badge" title="Founding OG — season zero">🍃 OG</span>}
            {profile.is_beta_tester && <span className="beta-badge" title="Closed-beta tester">🧪 Beta</span>}
          </p>
        )}
        {bio && <p className="fb-bio">{bio}</p>}
        {children}
        {actions && <div className="fb-actions">{actions}</div>}
        {stats?.length > 0 && (
          <div className="fb-stats" aria-label="Profile statistics">
            {stats.map(([value, label]) => (
              <div key={label}><b>{value}</b><span>{label}</span></div>
            ))}
          </div>
        )}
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

/** Feed-style post card: author row, caption, optional photo, footer. */
export function FbPost({ author, authorProfile, avatarUrl, when, caption, photo, footer, onClick }) {
  const Tag = onClick ? 'button' : 'article'
  return (
    <Tag type={onClick ? 'button' : undefined} className="fb-card fb-post" onClick={onClick}>
      <span className="fb-post-head">
        {avatarUrl
          ? <img className="avatar avatar-sm" src={avatarUrl} alt="" />
          : <span className="avatar avatar-sm avatar-ph">{(author || '?').slice(0, 1).toUpperCase()}</span>}
        <span className="fb-post-meta"><b>{authorProfile ? <PersonName profile={authorProfile} fallback={author || 'Collector'} /> : author}</b>{when && <span className="muted small">{when}</span>}</span>
      </span>
      {caption && <span className="fb-post-caption">{caption}</span>}
      {photo}
      {footer && <span className="fb-post-foot muted small">{footer}</span>}
    </Tag>
  )
}
