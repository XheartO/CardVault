import { useEffect, useMemo, useState } from 'react'
import { getMyProfile, getMyProgress, updateProfile, setFlair, getFrontImages } from '../../supabase'
import {
  XP_TABLE, SELLER_RANKS, PROFILE_ACCENTS, PROFILE_BANNERS, SHOWCASE_MAX, PINNED_BADGES_MAX,
  normalizeCollectorProgress, sellerSummary, awardLocalXp, readLocalXpState, resetLocalXp,
  readCustomization, writeCustomization, togglePinned, accentById, bannerById,
} from './leveling'
import { BADGE_CATEGORIES, RARITIES, deriveBadgeStats, evaluateBadges, badgeSummary } from './badges'
import './profile.css'

// IridesMint ProfileHub — Lane A (profile + dual leveling + badges).
//
// Integration: <ProfileHub collection={collection} onDetail={fn} />
//   collection — collection_items rows from getCollection()
//                ({ id, card_id, quantity, grade_company, grade, cards:{…} });
//                may be null/[] while loading.
//   onDetail   — called as onDetail({ card, collectionItem }) when a showcase
//                card is tapped (same shape as App's detail state).
// Optional: profile / progress props override the internal fetches (tests,
// public-profile reuse); refreshKey re-fetches progress when it changes.
//
// Real vs local/demo (also labelled in the UI copy):
//   REAL  collector XP/rank/streak/badges/flair via getMyProgress + setFlair;
//         display name + collection visibility via updateProfile.
//   LOCAL seller track (pre-marketplace preview, this device only), accent /
//         banner / bio / favorite / GOAT / showcase / visibility toggles —
//         persisted to localStorage, with an updateProfile attempt for the
//         extended fields that falls back gracefully until those profile
//         columns exist server-side.

export { awardLocalXp } from './leveling'

const nf = (n) => Number(n || 0).toLocaleString()
const itemId = (it) => String(it?.id ?? it?.collection_item_id ?? it?.card_id ?? '')
const itemName = (it) => {
  const c = it?.cards || it || {}
  const name = c.subject_name || c.name || c.card_name || 'Card'
  return c.card_number ? `#${c.card_number} ${name}` : name
}

function RankLadder({ ladder, currentRankNo, label }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="ph-toggle-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? `Hide ${label} ladder` : `Show ${label} ladder · ${ladder.length} ranks`}
      </button>
      {open && (
        <ol className="ph-ladder">
          {ladder.map((r) => (
            <li key={r.rank_no} className={r.rank_no === currentRankNo ? 'ph-here' : r.rank_no < currentRankNo ? 'ph-done' : ''}>
              <span>{r.flair ? `${r.flair} ` : ''}{r.rank_no}. {r.name}</span>
              <span>{nf(r.min_xp)} XP</span>
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

function TrackCard({ kind, title, prog, ladder, children }) {
  const isSeller = kind === 'seller'
  return (
    <section className="ph-card" aria-label={`${title} track`}>
      <div className="ph-track-head">
        <span className="ph-track-title">{isSeller ? '🛍️' : '🃏'} {title} track</span>
        <span className={`ph-level${isSeller ? ' ph-seller-level' : ''}`}>Level {prog.level} / {prog.maxLevel}</span>
      </div>
      <p className="ph-rank-name">{prog.rank?.flair ? `${prog.rank.flair} ` : ''}{prog.rank?.name || 'Unranked'}</p>
      <p className="ph-muted ph-small ph-xp-num" style={{ margin: 0 }}>
        {nf(prog.xp)} XP{prog.next ? ` · ${nf(prog.xpToNext)} XP to ${prog.next.name}` : ' · Top rank reached 👑'}
      </p>
      <progress className={`ph-bar${isSeller ? ' ph-bar-seller' : ''}`} max="100" value={prog.pct}
        aria-label={`${title} progress${prog.next ? ` to ${prog.next.name}` : ''}`} />
      {children}
      <RankLadder ladder={ladder} currentRankNo={prog.level} label={title.toLowerCase()} />
    </section>
  )
}

export default function ProfileHub({ collection = [], onDetail, profile: profileProp, progress: progressProp, refreshKey }) {
  const [profile, setProfile] = useState(profileProp || null)
  const [progressData, setProgressData] = useState(progressProp || null)
  const [progressErr, setProgressErr] = useState('')
  const [custom, setCustom] = useState(() => readCustomization())
  const [draft, setDraft] = useState(null) // customization form draft; null = not editing values yet
  const [saveMsg, setSaveMsg] = useState('')
  const [saving, setSaving] = useState(false)
  const [localXp, setLocalXp] = useState(() => readLocalXpState())
  const [demoMsg, setDemoMsg] = useState('')
  const [badgeCat, setBadgeCat] = useState('all')
  const [showGuide, setShowGuide] = useState(false)
  const [xpOpen, setXpOpen] = useState(false)
  const [showPinPicker, setShowPinPicker] = useState(false)
  const [shelfImgs, setShelfImgs] = useState({})
  const [flairMsg, setFlairMsg] = useState('')

  const items = useMemo(() => (Array.isArray(collection) ? collection : []), [collection])
  const collectionCount = useMemo(
    () => items.reduce((sum, it) => sum + Math.max(1, Number(it?.quantity) || 1), 0),
    [items],
  )

  useEffect(() => { if (profileProp) setProfile(profileProp) }, [profileProp])
  useEffect(() => {
    if (profileProp) return
    let live = true
    getMyProfile()
      .then((p) => { if (live && p) setProfile(p) })
      .catch(() => {})
    return () => { live = false }
  }, [profileProp])

  useEffect(() => {
    if (progressProp) { setProgressData(progressProp); return }
    let live = true
    getMyProgress()
      .then((d) => { if (live) { setProgressData(d); setProgressErr('') } })
      .catch(() => { if (live) setProgressErr('Could not load server XP — showing a collection-based preview instead.') })
    return () => { live = false }
  }, [progressProp, refreshKey])

  const collector = useMemo(
    () => normalizeCollectorProgress(progressData, { collectionCount }),
    [progressData, collectionCount],
  )
  const seller = useMemo(() => sellerSummary(localXp), [localXp])

  const stats = useMemo(
    () => deriveBadgeStats({ collection: items, progress: collector, seller, customization: custom, profile }),
    [items, collector, seller, custom, profile],
  )
  const badges = useMemo(() => evaluateBadges(stats, collector.badges), [stats, collector.badges])
  const summary = useMemo(() => badgeSummary(badges), [badges])
  const pinnedBadges = badges.filter((b) => custom.pinnedBadgeIds.includes(b.id) && b.unlocked && b.id !== 'founding-og' && b.id !== 'beta-tester')
  const visibleBadges = badgeCat === 'all' ? badges : badges.filter((b) => b.category === badgeCat)

  const accent = accentById(custom.accent)
  const banner = bannerById(custom.banner)
  const form = draft || custom

  const showcaseItems = useMemo(() => {
    const byId = new Map(items.map((it) => [itemId(it), it]))
    return custom.showcaseIds.map((id) => byId.get(id)).filter(Boolean)
  }, [items, custom.showcaseIds])

  useEffect(() => {
    const ids = showcaseItems.map((it) => it.card_id).filter(Boolean)
    if (!ids.length) return
    let live = true
    getFrontImages(ids).then((map) => { if (live) setShelfImgs(map) }).catch(() => {})
    return () => { live = false }
  }, [showcaseItems])

  // Flair options from the real server ladder/badges (same rules as Progress.jsx).
  const flairOptions = useMemo(() => {
    if (collector.source !== 'server') return []
    const opts = []
    for (const r of collector.ladder) {
      if (r.flair && r.rank_no <= collector.level) opts.push({ code: `rank:${r.rank_no}`, label: `${r.flair} ${r.name}` })
    }
    for (const b of collector.badges) {
      if (b.unlocked && b.flair) opts.push({ code: `ach:${b.code}`, label: `${b.flair} ${b.name}` })
    }
    return opts
  }, [collector])

  async function pickFlair(code) {
    setFlairMsg('')
    try {
      const d = await setFlair(code || null)
      if (d) setProgressData(d)
    } catch { setFlairMsg('Could not change flair.') }
  }

  function editCustom(patch) {
    setDraft({ ...form, ...patch })
    setSaveMsg('')
  }

  async function saveCustomization() {
    setSaving(true)
    setSaveMsg('')
    const clean = writeCustomization(form) // always persists on this device
    setCustom(clean)
    setDraft(null)
    const notes = []
    // Real server fields first: display name + collection visibility.
    try {
      const updated = await updateProfile({ collection_public: clean.visibility.collection })
      if (updated) setProfile(updated)
      notes.push('Collection visibility saved to your profile.')
    } catch {
      notes.push('Could not reach the server for collection visibility.')
    }
    // Extended fields: attempt the write so this lights up automatically
    // once the profile columns land; until then localStorage is the store.
    try {
      await updateProfile({
        bio: clean.bio, favorite: clean.favorite, goat: clean.goat,
        accent: clean.accent, banner: clean.banner,
        showcase_card_ids: clean.showcaseIds, visibility: clean.visibility,
      })
      notes.push('Customization synced to your profile.')
    } catch {
      notes.push('Accent, banner, bio, favorite, GOAT and showcase are saved on this device for now — server sync arrives with the profile update.')
    }
    setSaveMsg(notes.join(' '))
    setSaving(false)
  }

  function toggleShowcase(it) {
    const { ids, full } = togglePinned(custom.showcaseIds, itemId(it), SHOWCASE_MAX)
    if (full) { setSaveMsg(`Showcase shelf holds ${SHOWCASE_MAX} cards — unpin one first.`); return }
    const clean = writeCustomization({ ...custom, showcaseIds: ids })
    setCustom(clean)
    if (draft) setDraft({ ...draft, showcaseIds: ids })
  }

  function toggleBadgePin(badge) {
    if (!badge.unlocked) return
    const { ids, full } = togglePinned(custom.pinnedBadgeIds, badge.id, PINNED_BADGES_MAX)
    if (full) { setSaveMsg(`You can pin ${PINNED_BADGES_MAX} favorite badges — unpin one first.`); return }
    setCustom(writeCustomization({ ...custom, pinnedBadgeIds: ids }))
  }

  function demoAward(event, opts, label) {
    const res = awardLocalXp(event, opts)
    setLocalXp(res.state)
    setDemoMsg(res.xpAwarded > 0
      ? `Demo: +${res.xpAwarded} seller XP (${label}) — preview only, on this device.`
      : `Demo: no XP awarded (${res.reason.replaceAll('_', ' ')}).`)
  }


  return (
    <div className="ph-hub" style={{ '--ph-accent': accent.color }}>
      {/* ---- Identity strip (single header lives in App) ---- */}
      <section className="ph-identity-strip" style={{ background: banner.css }} aria-label="Collector identity">
        <div className="ph-rank-badges">
          <span className="ph-rank-badge">
            {collector.flair || collector.rank?.flair || '🃏'} {collector.rank?.name || 'Collector'}
            <small>Collector Lv {collector.level}</small>
          </span>
          {/* Founding OG + Beta insignia: permanent, always pinned, never hideable. */}
          {profile?.is_og && <span className="ph-rank-badge og-badge" title="Founding OG — started in season zero">🍃 Founding OG<small>Season zero</small></span>}
          {profile?.is_beta_tester && <span className="ph-rank-badge beta-badge" title="Closed-beta tester">🧪 Beta<small>Closed-beta tester</small></span>}
          {/* Seller trust badge: always shown, never hideable (profile brief). */}
          <span className="ph-rank-badge ph-seller" title="Seller trust badge — always visible once you sell">
            {seller.rank?.flair || '🌱'} {seller.rank?.name || 'Sprout Seller'}
            <small>Seller Lv {seller.level} · pre-marketplace</small>
          </span>
          {pinnedBadges.length > 0 && (
            <span className="ph-pinned-badges" aria-label="Pinned badges">
              {pinnedBadges.map((b) => <span key={b.id} title={`${b.name} (${RARITIES[b.rarity].name})`}>{b.icon}</span>)}
            </span>
          )}
        </div>
        {custom.bio && <p className="ph-bio">{custom.bio}</p>}
        {(custom.favorite || custom.goat) && (
          <div className="ph-identity">
            {custom.favorite && <span>⭐ Favorite: <b>{custom.favorite}</b></span>}
            {custom.goat && <span>🐐 GOAT: <b>{custom.goat}</b></span>}
          </div>
        )}
      </section>

      {/* ---- XP + badges dropdown (collapsed by default) ---- */}
      <section className="ph-card ph-xp-dropdown" aria-label="XP and badges">
        <button type="button" className="ph-xp-summary" aria-expanded={xpOpen}
          aria-controls="ph-xp-expanded" onClick={() => setXpOpen((v) => !v)}>
          <span className="ph-xp-summary-main">
            <b>⚡ Lv {collector.level} · {collector.rank?.name || 'Collector'}</b>
            <span className="ph-muted ph-small">
              {nf(collector.xp)} XP{collector.next ? ` · ${nf(collector.xpToNext)} to ${collector.next.name}` : ' · Top rank 👑'}
              {collector.streak > 0 ? ` · 🔥 ${nf(collector.streak)}-day streak` : ''}
              {` · 🏅 ${summary.unlocked}/${summary.total} badges`}
            </span>
            <progress className="ph-bar ph-bar-mini" max="100" value={collector.pct}
              aria-label={`Collector progress${collector.next ? ` to ${collector.next.name}` : ''}`} />
          </span>
          <span className="ph-xp-chevron" aria-hidden="true">{xpOpen ? '▾' : '▸'}</span>
        </button>
        {xpOpen && (
          <div id="ph-xp-expanded" className="ph-xp-expanded">
      {/* ---- Dual leveling ---- */}
      <div className="ph-tracks">
        <TrackCard kind="collector" title="Collector" prog={collector} ladder={collector.ladder}>
          {collector.source === 'server' ? (
            <>
              <div className="ph-chips">
                <span className="ph-chip">{collector.checkedIn ? '✓ Checked in today' : 'Not checked in yet'}</span>
                {collector.streak > 0 && <span className="ph-chip">🔥 <b>{nf(collector.streak)}</b>-day streak</span>}
                <span className="ph-chip">+<b>{nf(collector.todayXp)}</b> XP today</span>
                <span className="ph-chip">Daily <b>{nf(collector.dailyXp)}</b></span>
                <span className="ph-chip">Collection <b>{nf(collector.collectionXp)}</b></span>
                <span className="ph-chip">Best streak <b>{nf(collector.bestStreak)}</b></span>
              </div>
              {flairOptions.length > 0 && (
                <label className="ph-field">
                  Profile flair
                  <select value={collector.flairCode || ''} onChange={(e) => pickFlair(e.target.value)}>
                    <option value="">None</option>
                    {flairOptions.map((o) => <option key={o.code} value={o.code}>{o.label}</option>)}
                  </select>
                </label>
              )}
              {flairMsg && <p className="ph-err">{flairMsg}</p>}
            </>
          ) : (
            <p className="ph-note">
              {progressErr || 'Server XP is not available yet.'} This preview estimates collector XP from your{' '}
              {nf(collectionCount)} saved card{collectionCount === 1 ? '' : 's'} at the published rate — your real
              XP, streaks and check-ins load from the server when available.
            </p>
          )}
        </TrackCard>

        <TrackCard kind="seller" title="Seller" prog={seller} ladder={SELLER_RANKS}>
          <div className="ph-chips">
            <span className="ph-chip"><b>{nf(seller.sales)}</b> sales</span>
            <span className="ph-chip"><b>{nf(seller.listings)}</b> listings</span>
            <span className="ph-chip">⚡ <b>{nf(seller.fastShips)}</b> fast ships</span>
            <span className="ph-chip">⭐ <b>{nf(seller.fiveStarRatings)}</b> five-star</span>
            {seller.frozen && <span className="ph-chip">⏸️ XP frozen — dispute open</span>}
            {seller.disputesLost > 0 && <span className="ph-chip">⚠️ <b>{nf(seller.disputesLost)}</b> dispute{seller.disputesLost === 1 ? '' : 's'} lost</span>}
          </div>
          <p className="ph-note">
            <b>Pre-marketplace:</b> seller XP is earned from completed, dispute-free sales once the marketplace
            launches — it can never be bought or ground out by collecting, and your seller badge stays visible
            on your profile and listings so buyers can trust it. The numbers here are a preview stored only on
            this device.
          </p>
          <div className="ph-demo-row" aria-label="Preview seller XP (demo)">
            <button type="button" onClick={() => demoAward('listing_created', {}, 'list a card')}>Demo: list a card +5</button>
            <button type="button" onClick={() => demoAward('sale_completed', { valueUsd: 120, buyerId: `demo-${Date.now()}` }, 'completed sale')}>Demo: complete a sale</button>
            <button type="button" onClick={() => demoAward('shipped_fast', {}, 'ship in 24h')}>Demo: ship fast +25</button>
            <button type="button" onClick={() => demoAward('rating_five_star', {}, '5-star rating')}>Demo: 5★ rating +20</button>
            <button type="button" onClick={() => { setLocalXp(resetLocalXp()); setDemoMsg('Seller preview reset.') }}>Reset preview</button>
          </div>
          {demoMsg && <p className="ph-note" role="status">{demoMsg}</p>}
        </TrackCard>
      </div>

      {/* ---- Badge wall ---- */}
      <section className="ph-card" aria-label="Badge wall">
        <h2>🏅 Accolades · {summary.unlocked}/{summary.total}</h2>
        <p className="ph-muted ph-small" style={{ margin: 0 }}>
          Pin up to {PINNED_BADGES_MAX} earned badges to your header with 📌.
          {stats.scansIsProxy ? ' Scanning progress is based on saved cards until scan counts sync from the server.' : ''}
          {' '}Selling badges unlock with the marketplace.
        </p>
        <div className="ph-cat-tabs" role="tablist" aria-label="Badge categories">
          <button type="button" role="tab" aria-selected={badgeCat === 'all'}
            className={badgeCat === 'all' ? 'ph-active' : ''} onClick={() => setBadgeCat('all')}>
            All · {summary.unlocked}/{summary.total}
          </button>
          {BADGE_CATEGORIES.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={badgeCat === c.id}
              className={badgeCat === c.id ? 'ph-active' : ''} onClick={() => setBadgeCat(c.id)}>
              {c.icon} {c.name} · {summary.byCategory[c.id].unlocked}/{summary.byCategory[c.id].total}
            </button>
          ))}
        </div>
        <div className="ph-badge-grid">
          {visibleBadges.map((b) => {
            const mystery = b.hidden && !b.unlocked
            const pinned = custom.pinnedBadgeIds.includes(b.id)
            return (
              <article key={b.id}
                className={`ph-badge ph-rarity-border-${b.rarity}${b.unlocked ? '' : ' ph-locked'}`}
                aria-label={mystery ? 'Hidden badge, locked' : `${b.name}, ${RARITIES[b.rarity].name}, ${b.unlocked ? 'unlocked' : `locked, ${b.progress} of ${b.threshold}`}`}>
                {b.unlocked && (
                  <button type="button" className={`ph-pin-btn${pinned ? ' ph-pinned' : ''}`}
                    aria-pressed={pinned} aria-label={`${pinned ? 'Unpin' : 'Pin'} ${b.name} to profile header`}
                    onClick={() => toggleBadgePin(b)}>📌</button>
                )}
                <span className="ph-badge-icon" aria-hidden="true">{mystery ? '❔' : b.unlocked ? b.icon : '🔒'}</span>
                <span className="ph-badge-name">{mystery ? '???' : b.name}</span>
                <span className={`ph-rarity ph-rarity-${b.rarity}`}>{RARITIES[b.rarity].name}{b.xpBonus ? ` · +${b.xpBonus} XP` : ''}</span>
                <span className="ph-badge-desc">{mystery ? 'A secret badge — keep collecting to discover it.' : b.description}</span>
                {b.unlocked
                  ? <span className="ph-small" style={{ color: '#34d399', fontWeight: 700 }}>✓ Unlocked</span>
                  : (
                    <>
                      <progress className="ph-badge-bar" max={b.threshold} value={b.progress}
                        aria-label={`${b.name} progress`} />
                      <span className="ph-muted ph-small ph-xp-num">{nf(b.progress)} / {nf(b.threshold)}</span>
                    </>
                  )}
              </article>
            )
          })}
        </div>
      </section>

          </div>
        )}
      </section>

      {/* ---- Showcase shelf ---- */}
      <section className="ph-card" aria-label="Showcase shelf">
        <h2>🖼️ Showcase shelf</h2>
        <p className="ph-muted ph-small" style={{ margin: 0 }}>
          Pin up to {SHOWCASE_MAX} favorite cards from your collection. {showcaseItems.length}/{SHOWCASE_MAX} pinned.
        </p>
        {showcaseItems.length > 0 ? (
          <div className="ph-shelf">
            {showcaseItems.map((it) => (
              <button key={itemId(it)} type="button" className="ph-shelf-item"
                onClick={() => onDetail && onDetail({ card: it.cards || it, collectionItem: it })}>
                {shelfImgs[it.card_id]
                  ? <img className="ph-shelf-img" src={shelfImgs[it.card_id]} alt="" />
                  : <span className="ph-shelf-img" aria-hidden="true">🃏</span>}
                <span className="ph-shelf-name">{itemName(it)}
                  {it.grade_company && it.grade ? ` · ${it.grade_company} ${it.grade}` : ''}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="ph-note">{items.length ? 'Nothing pinned yet — pick your grails below.' : 'Save cards to your collection, then pin your favorites here.'}</p>
        )}
        {items.length > 0 && (
          <>
            <button type="button" className="ph-toggle-btn" aria-expanded={showPinPicker}
              onClick={() => setShowPinPicker((v) => !v)}>
              {showPinPicker ? 'Done pinning' : 'Pin cards from your collection'}
            </button>
            {showPinPicker && (
              <div className="ph-pin-list">
                {items.slice(0, 60).map((it) => {
                  const pinned = custom.showcaseIds.includes(itemId(it))
                  return (
                    <div key={itemId(it)} className="ph-pin-row">
                      <span>{itemName(it)}{it.grade_company && it.grade ? ` · ${it.grade_company} ${it.grade}` : ''}</span>
                      <button type="button" className={pinned ? 'ph-on' : ''} aria-pressed={pinned}
                        onClick={() => toggleShowcase(it)}>
                        {pinned ? '📌 Pinned' : 'Pin'}
                      </button>
                    </div>
                  )
                })}
                {items.length > 60 && <p className="ph-note">Showing your 60 most recent cards.</p>}
              </div>
            )}
          </>
        )}
      </section>

      {/* ---- Customization ---- */}
      <details className="ph-card ph-details">
        <summary><b>🎨 Customize your profile</b><span className="ph-muted ph-small">Bio, favorite, GOAT, accent, banner, visibility</span></summary>
        <label className="ph-field">
          Bio
          <textarea value={form.bio} maxLength={160} placeholder="Collector of… hunter of…"
            onChange={(e) => editCustom({ bio: e.target.value })} />
        </label>
        <label className="ph-field">
          Favorite team / player / Pokémon
          <input value={form.favorite} maxLength={60} placeholder="e.g. LeBron James"
            onChange={(e) => editCustom({ favorite: e.target.value })} />
        </label>
        <label className="ph-field">
          GOAT pick 🐐
          <input value={form.goat} maxLength={60} placeholder="Settle it once and for all"
            onChange={(e) => editCustom({ goat: e.target.value })} />
        </label>

        <div className="ph-field">
          Accent color
          <div className="ph-swatches">
            {PROFILE_ACCENTS.map((a) => (
              <button key={a.id} type="button" className={`ph-swatch${form.accent === a.id ? ' ph-on' : ''}`}
                style={{ background: a.color }} title={a.name} aria-label={a.name}
                aria-pressed={form.accent === a.id} onClick={() => editCustom({ accent: a.id })} />
            ))}
          </div>
        </div>
        <div className="ph-field">
          Banner
          <div className="ph-banner-opts">
            {PROFILE_BANNERS.map((b) => (
              <button key={b.id} type="button" className={`ph-banner-opt${form.banner === b.id ? ' ph-on' : ''}`}
                style={{ background: b.css }} aria-pressed={form.banner === b.id}
                onClick={() => editCustom({ banner: b.id })}>{b.name}</button>
            ))}
          </div>
        </div>

        <h3 style={{ marginTop: 18 }}>Visibility</h3>
        {[
          ['collection', 'Public collection', 'Other collectors can browse your saved cards.'],
          ['showcase', 'Showcase shelf', 'Your pinned cards on your public profile.'],
          ['badges', 'Badge wall', 'Your accolades on your public profile.'],
          ['wishlist', 'Wishlist', 'Cards you are hunting, when wishlist launches.'],
        ].map(([key, label, hint]) => (
          <div key={key} className="ph-vis-row">
            <span>{label}<small>{hint}</small></span>
            <button type="button" role="switch" aria-checked={form.visibility[key]}
              aria-label={label} className={`ph-switch${form.visibility[key] ? ' ph-on' : ''}`}
              onClick={() => editCustom({ visibility: { ...form.visibility, [key]: !form.visibility[key] } })} />
          </div>
        ))}
        <div className="ph-vis-row">
          <span>Seller trust badge 🔒<small>Always visible once you sell — buyers need to see your seller rank and record. This one can't be hidden.</small></span>
          <button type="button" role="switch" aria-checked="true" aria-label="Seller trust badge (always visible)"
            className="ph-switch ph-on" disabled />
        </div>

        <button type="button" className="ph-save" disabled={saving} onClick={saveCustomization}>
          {saving ? 'Saving…' : 'Save profile'}
        </button>
        {saveMsg && <p className="ph-note" role="status">{saveMsg}</p>}
      </details>

      {/* ---- XP earning guide ---- */}
      <section className="ph-card" aria-label="How XP works">
        <h2>⚡ How XP works</h2>
        <p className="ph-muted ph-small" style={{ margin: 0 }}>
          Two tracks, one profile. Collector XP comes from scanning and collecting; seller XP only ever comes
          from real, completed sales — neither track can inflate the other.
        </p>
        <button type="button" className="ph-toggle-btn" aria-expanded={showGuide}
          onClick={() => setShowGuide((v) => !v)}>
          {showGuide ? 'Hide XP table' : 'Show XP table'}
        </button>
        {showGuide && ['collector', 'seller'].map((track) => (
          <div key={track}>
            <h3 style={{ marginTop: 16 }}>{track === 'collector' ? '🃏 Collector XP' : '🛍️ Seller XP (at marketplace launch)'}</h3>
            <table className="ph-xp-table">
              <thead><tr><th>Action</th><th>XP</th><th>Rules</th></tr></thead>
              <tbody>
                {XP_TABLE.filter((r) => r.track === track).map((r) => (
                  <tr key={r.event}>
                    <td>{r.label}</td>
                    <td className={`ph-xp-amt${r.xp < 0 ? ' ph-neg' : ''}`}>
                      {r.xp > 0 ? `+${r.xp}` : r.xp}{r.event === 'sale_completed' ? '±' : ''}
                    </td>
                    <td className="ph-muted">{r.note}{r.dailyCap ? ` Daily cap ${r.dailyCap} XP.` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  )
}
