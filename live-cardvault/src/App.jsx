import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { latestPriceLabel } from './priceBadge.js'
import Icon from './Icon'
import {
  restoreSession, signOut, getPriceEstimateDataForCards, getSets, countCardsInSet, countAllCards, getCardsForSet,
  getCardImage, imageUrl, getLatestPrice, getLatestPrices, getCollection,
  getScanHistory, getCardById, getSetById, identifyCard, findCard, searchCards, fmtPrice, fmtDate,
  cardNumberSort, displaySetName,
  getMyProfile, getProfileByUsername, getPublicCollection, claimUsername,
  updateProfile, uploadAvatar, uploadCover, getCurrentUser, getAuthSettings,
  secureWithEmail, linkWithGoogle, signInWithEmailLink, signInWithGoogle, takeAuthRedirectError, DEFAULT_AVATARS,
  deleteCollectionItems, signScanPhotos, signScanPhotoPaths, getUnreadCount, recordRiskSignals,
} from './supabase'
import { reportRiskSignals } from './riskSignals.js'
import { collectionPhotoPaths } from './collectionPhotos.js'
import CardDetail from './CardDetail'
import ScanView from './ScanView'
import { PublicProgress, UnlockToast, syncProgress, BetaExplorerCard } from './Progress'
import ExploreView from './ExploreView'
import { CategoryTiles, Shelf, CardGridPaged, useCategories, useLiveCatalog } from './Browse'
import { LiveCount, LiveDot } from './LiveCount.jsx'
import MessagesView from './MessagesView'
import MarketplaceView from './MarketplaceView.jsx'
import ProfileHub from './features/profile/ProfileHub'
import FounderBadge from './features/profile/FounderBadge.jsx'
import { FbHeader, FbTabs, FbIntro, FbPost, COVER_DEFAULTS } from './features/profile/FbProfile.jsx'
import CollectionHub from './features/collection/CollectionHub.jsx'
import EngageHub from './features/engage/EngageHub.jsx'
import SeasonZeroPacks from './features/engage/SeasonZeroPacks.jsx'
import { awardLocalXp, readCustomization } from './features/profile/leveling'
import { HomeValueHeader, CategoryChips } from './features/dec18/Dec18.jsx'
import './homeGrid.css'
import { brandLeaf } from './brandLeaf'
import MemberGate from './MemberGate.jsx'
import HomeStarter from './features/starter/HomeStarter.jsx'
import CardSightMeter from './features/quota/CardSightMeter.jsx'
import LegalPage, { legalRouteFromPath } from './LegalPages.jsx'
import PriceEstimate from './PriceEstimate.jsx'
import SubscriptionPlans from './SubscriptionPlans.jsx'
import FounderAdmin from './FounderAdmin.jsx'
import { isFounderAdminProfile } from './founderAdmin.js'
import { HandleText, PersonName, IridescentMentions } from './HandleText.jsx'
import { summarizePriceEstimate } from './priceEstimate.js'
import UserRatings from './UserRatings.jsx'
import FollowSocial from './FollowSocial.jsx'
import { deriveMemberGateState, friendlyMemberAuthError, isMemberState, MEMBER_GATE_STATES } from './memberGate.js'
import { todaysSpotlight } from './spotlight'
import { catalogCategoryLabel } from './scanQuality.js'
import { goBack, registerBackHandler, subscribeBack } from './navigation.js'
import { scanSoundEnabled, setScanSoundEnabled } from './identifySound.js'
import { SeasonTeaseBanner, TreasuresOfTheTomb, SeasonBadges } from './SeasonPharaoh.jsx'
import { EMPTY_STATES } from './emptyStates.js'

// Spotlight: curated pool + daily rotation in ./spotlight.js; only today's
// pick resolves live (set lookup or player identify), prices fetched live.
// Tag pills from a card's own real data only — same rules as CardDetail.
function spotPills(card) {
  const pills = []
  if (card.is_rookie) pills.push('RC')
  if (card.is_auto) pills.push('AU')
  if (card.is_relic) pills.push('Relic')
  if (card.insert_name) pills.push(card.insert_name)
  const meta = card.metadata && typeof card.metadata === 'object' ? card.metadata : {}
  const hay = [meta.serial, meta.numbering, meta.serial_number, meta.print_run].filter(Boolean).map(String).join(' ')
  const m = hay.match(/(\d+)\s*\/\s*(\d+)/)
  if (m) pills.push(`#/${m[2]}`)
  return [...new Set(pills)]
}

/** Marketplace beta entry (Dec 22): live listings/offers/deals for
 * invite-beta members. No payment processing or fees yet. */
function MarketplaceEntry({ onOpen }) {
  return (
    <section className="marketplace-soon" aria-label="Marketplace beta">
      <div className="marketplace-soon-head">
        <h2>Marketplace</h2>
        <span className="marketplace-soon-badge">Invite beta</span>
      </div>
      <p>Buy, sell, and make offers right inside IridesMint — exact variant, raw or graded, seller photos, tracked deals, buyer/seller ratings. No IridesMint payment or fees yet.</p>
      <button type="button" className="marketplace-notify on" onClick={() => onOpen('browse')}>
        Browse listings
      </button>
      <button type="button" className="marketplace-notify" onClick={() => onOpen('sell')}>
        Sell a card
      </button>
    </section>
  )
}

function CardThumb({ cardId, className }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    getCardImage(cardId).then((r) => { if (live && r) setSrc(imageUrl(r.storage_path)) })
    return () => { live = false }
  }, [cardId])
  // onError: a front-image row can point at a missing storage object
  // (e.g. Lorcana fronts, Dec 18 2026) — show "No photo", never the
  // browser's broken-image placeholder.
  return src ? <img className={className} src={src} alt="" loading="lazy" onError={() => setSrc(null)} /> : <span className={`thumb-missing ${className || ''}`}>No photo</span>
}

/** Read-only public profile: header + stats + the owner's public
 * collection (safe columns only — never purchase_price or notes).
 * Tapping a card opens the existing CardDetail; no save/add buttons. */
function PublicProfileView({ username, profile, collection, err, onBack, onDetail, onMessage, onOpenProfile, onMarketplace }) {
  const [fbTab, setFbTab] = useState('posts')
  const name = profile ? <PersonName profile={profile} showHandle={false} /> : <HandleText username={username} />
  const setCount = collection ? new Set(collection.map((r) => r.set_name).filter(Boolean)).size : 0
  const collGrid = profile?.collection_public && collection?.length > 0 && (
    <div className="coll-grid">
      {collection.map((r) => (
        <button key={r.collection_item_id} className="coll-tile" onClick={() => onDetail(r)}>
          <span className="coll-img-wrap"><CardThumb cardId={r.card_id} className="coll-img" /></span>
          <span className="coll-set">{r.set_name || ''}</span>
          <span className="coll-name">#{r.card_number} {r.subject_name || r.card_name}</span>
          {(r.grade_company && r.grade) && <span className="coll-price">{r.grade_company} {r.grade}</span>}
          {r.certification_number && <span className="muted small">Cert {r.certification_number}</span>}
        </button>
      ))}
    </div>
  )
  return (
    <div className="pub-profile">
      <button className="btn-ghost" onClick={onBack}>‹ Back</button>
      {err && <p className="err">{err}</p>}
      {!profile && !err && <p className="muted">Loading profile…</p>}
      {profile && (
        <>
          <FbHeader profile={profile} name={name}
            stats={[[collection?.length ?? '…', 'Cards'], [setCount, 'Sets'], [profile.collection_public ? 'Public' : 'Private', 'Collection']]}
            actions={<>
              {onMessage && <button className="btn-primary" onClick={() => onMessage(profile)}>Message</button>}
              {onMarketplace && <button className="btn-ghost" onClick={() => onMarketplace(profile)}>Listings</button>}
            </>}>
            <p className="muted small">Member since {fmtDate(profile.created_at)}</p>
            <UserRatings userId={profile.id} />
          </FbHeader>
          <FollowSocial userId={profile.id} onOpenProfile={onOpenProfile} onMessage={onMessage} />
          <FbTabs value={fbTab} onChange={setFbTab} options={[['posts', 'Posts'], ['collection', 'Collection'], ['about', 'About'], ['photos', 'Photos']]} />
          {fbTab === 'posts' && (<>
            <FbIntro rows={[['🍃', profile.is_founder ? 'Founder of IridesMint' : 'IridesMint collector'], ['🃏', `${collection?.length ?? '…'} cards · ${setCount} sets`], ['📅', `Joined ${fmtDate(profile.created_at)}`]]} />
            {!profile.collection_public && <p className="muted">This collector keeps their collection private.</p>}
            {profile.collection_public && collection?.length === 0 && <p className="muted">No cards in this collection yet.</p>}
            {profile.collection_public && collection?.slice(0, 10).map((r) => (
              <FbPost key={r.collection_item_id} author={profile.display_name || `@${profile.username}`} authorProfile={profile} avatarUrl={profile.avatar_url}
                caption={`#${r.card_number} ${r.subject_name || r.card_name}${r.set_name ? ` · ${r.set_name}` : ''}`}
                footer={(r.grade_company && r.grade) ? `${r.grade_company} ${r.grade}${r.certification_number ? ` · Cert ${r.certification_number}` : ''}` : 'In the collection 🍃'}
                onClick={() => onDetail(r)} />
            ))}
          </>)}
          {fbTab === 'collection' && (<>
            {!profile.collection_public && <p className="muted">This collector keeps their collection private.</p>}
            {profile.collection_public && collection?.length === 0 && <p className="muted">No cards in this collection yet.</p>}
            {collGrid}
          </>)}
          {fbTab === 'about' && (<>
            <FbIntro rows={[['👤', <HandleText key="handle" username={profile.username} />], ['📅', `Member since ${fmtDate(profile.created_at)}`], ['🃏', `Collection is ${profile.collection_public ? 'public' : 'private'}`]]} />
            <PublicProgress userId={profile.id} />
          </>)}
          {fbTab === 'photos' && (
            profile.collection_public && collection?.length > 0
              ? <div className="fb-photos">{collection.slice(0, 60).map((r) => (
                  <button key={r.collection_item_id} onClick={() => onDetail(r)} aria-label={r.subject_name || r.card_name}>
                    <CardThumb cardId={r.card_id} className="fb-photo-img" />
                  </button>))}</div>
              : <p className="muted">No public photos yet.</p>
          )}
          <p className="muted small">What the owner paid and their private notes are never shown on public profiles.</p>
        </>
      )}
    </div>
  )
}

function SegmentedTabs({ label, value, onChange, options }) {
  return (
    <div className="segmented-tabs" role="tablist" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id}
          className={value === id ? 'segmented-tab on' : 'segmented-tab'}
          onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  )
}

export default function App() {
  const [tab, setTab] = useState('home')
  const [uid, setUid] = useState(null)
  const [authErr, setAuthErr] = useState('')
  const [authLoading, setAuthLoading] = useState(true)
  const [gateMessage, setGateMessage] = useState('')
  const [recoveryPending, setRecoveryPending] = useState(false)
  const [detail, setDetail] = useState(null) // { card, featured?, collectionItem? }
  const [sets, setSets] = useState(null)
  const [setCounts, setSetCounts] = useState({})
  const [catalogTotal, setCatalogTotal] = useState(null)
  const [ownedBySet, setOwnedBySet] = useState({})
  const [collection, setCollection] = useState(null)
  const [collPrices, setCollPrices] = useState({})
  const [collErr, setCollErr] = useState('')
  const [selected, setSelected] = useState(null) // null = not selecting, else Set of item ids
  const [confirmBulk, setConfirmBulk] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [bulkMsg, setBulkMsg] = useState('')
  const [history, setHistory] = useState(null)
  const [featured, setFeatured] = useState([])
  const [featuredLoaded, setFeaturedLoaded] = useState(false)
  const [featuredPrices, setFeaturedPrices] = useState({})
  const [search, setSearch] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState(null)
  const [searchError, setSearchError] = useState('')
  const [carouselPaused, setCarouselPaused] = useState(false)
  const [openSet, setOpenSet] = useState(null) // { set, cards }
  const [setFilter, setSetFilter] = useState('')
  const [featuredSets, setFeaturedSets] = useState({})
  const [homeFilter, setHomeFilter] = useState('All Items') // 'All Items' or a category slug
  const [homePane, setHomePane] = useState('for-you') // for-you | spotlight | more
  const [homeShelf, setHomeShelf] = useState('rookie')
  const [setListFilter, setSetListFilter] = useState('')
  const [memberState, setMemberState] = useState(MEMBER_GATE_STATES.LOADING)
  const memberReady = isMemberState(memberState)
  const homeCats = useCategories(memberReady)
  const liveCatalog = useLiveCatalog(memberReady)
  const catalogTotalLive = liveCatalog.total ?? catalogTotal
  const [exploreCategory, setExploreCategory] = useState(null)
  const [slide, setSlide] = useState(0)
  const [chatWith, setChatWith] = useState(null) // profile of the open chat
  const [marketplacePane, setMarketplacePane] = useState('browse')
  const [marketplaceSeller, setMarketplaceSeller] = useState(null)
  const [marketplaceCard, setMarketplaceCard] = useState(null)
  const [sellPreset, setSellPreset] = useState(null)
  const [unread, setUnread] = useState(0)
  const [collView, setCollView] = useState('grid') // grid | list | single | binder
  const [collFolder, setCollFolder] = useState(null) // null = my cards, 'sets' = Sets folder
  const [collSearch, setCollSearch] = useState('')
  const [collSort, setCollSort] = useState('Newest')
  const [collType, setCollType] = useState('All types')
  const [collPriceFilter, setCollPriceFilter] = useState('All prices')
  const [collectionPane, setCollectionPane] = useState('cards') // cards | packs | insights | engage
  const [addMenu, setAddMenu] = useState(false)
  const [scanPhotos, setScanPhotos] = useState({}) // collection item id -> owner's scan photo_url (0048)
  const [lookup, setLookup] = useState({ setId: '', number: '' })
  const [lookupResult, setLookupResult] = useState(null)
  const [lookupMsg, setLookupMsg] = useState('')
  const [lookupPriceData, setLookupPriceData] = useState(null)
  // Profiles (Phase 1)
  const [myProfile, setMyProfile] = useState(null)
  const [viewUser, setViewUser] = useState(null) // username being publicly viewed
  const [publicProfile, setPublicProfile] = useState(null)
  const [publicCollection, setPublicCollection] = useState(null)
  const [publicErr, setPublicErr] = useState('')
  const [usernameInput, setUsernameInput] = useState('')
  const [usernameMsg, setUsernameMsg] = useState('')
  const [displayNameInput, setDisplayNameInput] = useState('')
  const [profileMsg, setProfileMsg] = useState('')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [showAllScans, setShowAllScans] = useState(false)
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false)
  const [scanSoundOn, setScanSoundOn] = useState(() => scanSoundEnabled())
  const [settingsSection, setSettingsSection] = useState(null)
  const [profileMenuSection, setProfileMenuSection] = useState(null)
  const [profilePane, setProfilePane] = useState('posts') // posts | collection | wishlist | about | photos
  const [profileCustom, setProfileCustom] = useState(() => readCustomization())
  const [profileShareMsg, setProfileShareMsg] = useState('')
  const [coverPickerOpen, setCoverPickerOpen] = useState(false)
  const [coverBusy, setCoverBusy] = useState(false)
  const [backUi, setBackUi] = useState({ canGoBack: false, label: 'Back', visible: false })
  const tabHistoryRef = useRef([])
  const profileReturnTabRef = useRef('explore')
  const riskReportedForRef = useRef(null)
  const openSetReturnRef = useRef(null)
  const [notificationPrefs, setNotificationPrefs] = useState(() => {
    try { return { messages: true, priceDrops: false, marketplace: false, ...JSON.parse(localStorage.getItem('iridesmint_notification_prefs') || '{}') } }
    catch { return { messages: true, priceDrops: false, marketplace: false } }
  })
  const [secureEmail, setSecureEmail] = useState('')
  const [signInEmail, setSignInEmail] = useState('')
  const [signInMsg, setSignInMsg] = useState('')
  const [secureMsg, setSecureMsg] = useState('')
  // Back from an auth link that failed: show it on the member gate.
  useEffect(() => {
    const m = takeAuthRedirectError()
    if (m) setGateMessage(m)
  }, [])
  const [secureUser, setSecureUser] = useState(null) // GoTrue user (is_anonymous, identities, email)
  const [googleEnabled, setGoogleEnabled] = useState(null) // null = unknown yet

  const scrollBack = useRef(0)
  const wasDetail = useRef(false)
  useLayoutEffect(() => {
    if (detail && !wasDetail.current) window.scrollTo(0, 0)
    if (!detail && wasDetail.current) window.scrollTo(0, scrollBack.current)
    wasDetail.current = !!detail
  }, [detail])
  useEffect(() => {
    const remember = () => { if (!wasDetail.current) scrollBack.current = window.scrollY }
    // capture the position at the moment of the tap, before the view swaps
    window.addEventListener('click', remember, true)
    return () => window.removeEventListener('click', remember, true)
  }, [])

  useEffect(() => subscribeBack((next) => setBackUi((prev) => (
    prev.canGoBack === next.canGoBack && prev.label === next.label && prev.visible === next.visible ? prev : next
  ))), [])

  // Browser Back and native Android Back run the same in-app back stack.
  useEffect(() => {
    if (!memberReady) return undefined
    try { window.history.pushState({ iridesmintBack: true }, '', window.location.href) } catch { /* private mode */ }
    const onPopState = () => {
      if (goBack()) {
        try { window.history.pushState({ iridesmintBack: true }, '', window.location.href) } catch { /* ignore */ }
      }
    }
    window.addEventListener('popstate', onPopState)
    let nativeHandle = null
    let cancelled = false
    Promise.all([import('@capacitor/core'), import('@capacitor/app')]).then(async ([core, appPlugin]) => {
      if (cancelled || !core.Capacitor.isNativePlatform()) return
      nativeHandle = await appPlugin.App.addListener('backButton', () => {
        if (!goBack()) appPlugin.App.exitApp()
      })
    }).catch(() => {})
    return () => {
      cancelled = true
      window.removeEventListener('popstate', onPopState)
      nativeHandle?.remove?.()
    }
  }, [memberReady])

  async function refreshMemberState({ recoveryDone = false } = {}) {
    setAuthLoading(true)
    setAuthErr('')
    try {
      const session = await restoreSession()
      const settingsPromise = getAuthSettings()
        .then((settings) => setGoogleEnabled(!!settings?.external?.google))
        .catch(() => setGoogleEnabled(false))
      if (!session) {
        setUid(null)
        setSecureUser(null)
        setMyProfile(null)
        setMemberState(MEMBER_GATE_STATES.SIGNED_OUT)
        await settingsPromise
        return MEMBER_GATE_STATES.SIGNED_OUT
      }
      setUid(session.user_id)
      const [user, profile] = await Promise.all([
        getCurrentUser(),
        getMyProfile().catch(() => null),
        settingsPromise,
      ])
      setSecureUser(user)
      setMyProfile(profile)
      setDisplayNameInput(profile?.display_name || '')
      const nextState = deriveMemberGateState({
        user,
        profile,
        recovery: recoveryPending && !recoveryDone,
      })
      setMemberState(nextState)
      if (recoveryDone) setRecoveryPending(false)
      if (isMemberState(nextState)) syncProgress().catch(() => {})
      // Phase 0 risk shadow mode (0042): log-only signal report, once
      // per account per page load. Fire-and-forget; never blocks UX.
      if (profile && riskReportedForRef.current !== session.user_id) {
        riskReportedForRef.current = session.user_id
        reportRiskSignals(recordRiskSignals, 'session').catch(() => {})
      }
      return nextState
    } catch (e) {
      const message = friendlyMemberAuthError(e, 'Could not restore your IridesMint session. Check your connection and try again.')
      setAuthErr(message)
      setMemberState(MEMBER_GATE_STATES.ERROR)
      return MEMBER_GATE_STATES.ERROR
    } finally {
      setAuthLoading(false)
    }
  }

  function handleSignedOut() {
    setUid(null)
    setSecureUser(null)
    setMyProfile(null)
    setCollection(null)
    setCollPrices({})
    setDetail(null)
    setViewUser(null)
    setChatWith(null)
    setUnread(0)
    setTab('home')
    setRecoveryPending(false)
    setMemberState(MEMBER_GATE_STATES.SIGNED_OUT)
    setGateMessage('Signed out. Log in to enter IridesMint.')
  }

  async function handleSignOut() {
    await signOut()
    handleSignedOut()
  }

  useEffect(() => { refreshMemberState() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onAuthReturn = (e) => {
      if (e.detail?.ok) {
        if (e.detail.authType === 'recovery') {
          setRecoveryPending(true)
          setGateMessage('Set a new password to finish recovering your account.')
        } else {
          setGateMessage('Account secured — welcome back.')
        }
        // refreshMemberState reads recoveryPending state; for a recovery
        // callback set the gate explicitly after the refresh resolves.
        refreshMemberState().then((nextState) => {
          if (e.detail.authType === 'recovery' && nextState !== MEMBER_GATE_STATES.SIGNED_OUT) {
            setMemberState(MEMBER_GATE_STATES.RECOVERY)
          }
        }).catch(() => {})
      } else if (e.detail?.error) {
        setGateMessage(e.detail.error)
        refreshMemberState().catch(() => {})
      }
    }
    window.addEventListener('iridesmint:auth-return', onAuthReturn)
    return () => window.removeEventListener('iridesmint:auth-return', onAuthReturn)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Coming back to the app (e.g. the next morning) checks in for the new local day.
  useEffect(() => {
    let last = Date.now()
    const onVisible = () => {
      if (document.hidden || !memberReady || Date.now() - last < 5 * 60 * 1000) return
      last = Date.now()
      syncProgress().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [memberReady])

  // Public profile hash routing: #/u/<username> is shareable.
  useEffect(() => {
    const onHash = () => {
      const m = window.location.hash.match(/^#\/u\/([A-Za-z0-9_]+)/)
      setViewUser(m ? m[1].toLowerCase() : null)
    }
    onHash()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  function openProfile(username) {
    const name = String(username || '').trim().toLowerCase()
    if (!name) return
    if (!viewUser) profileReturnTabRef.current = tab
    window.location.hash = `#/u/${name}`
    setViewUser(name)
  }

  function closeProfile() {
    setViewUser(null)
    if (window.location.hash.startsWith('#/u/')) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setTab(profileReturnTabRef.current || 'explore')
    window.scrollTo(0, 0)
  }

  function goTab(t, { recordHistory = true } = {}) {
    if (recordHistory && t !== tab && !viewUser) {
      tabHistoryRef.current = [...tabHistoryRef.current.slice(-9), tab]
    }
    setChatWith(null)
    setProfileSettingsOpen(false)
    setSettingsSection(null)
    window.scrollTo(0, 0)
    setSelected(null); setConfirmBulk(false); setBulkMsg('')
    setViewUser(null)
    if (window.location.hash.startsWith('#/u/')) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setTab(t)
  }


  function openMarketplace(pane = 'browse', opts = {}) {
    setMarketplacePane(pane)
    setMarketplaceSeller(opts.seller || null)
    setMarketplaceCard(opts.cardId || null)
    setSellPreset(opts.sellPreset || null)
    setDetail(null)
    goTab('marketplace')
  }

  function scrollToProfileSetup() {
    setProfileSettingsOpen(false)
    setTimeout(() => document.getElementById('profile-setup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
  function openProfileCustomize() {
    setProfileSettingsOpen(false)
    setProfilePane('progress')
    setTimeout(() => {
      const el = document.getElementById('profile-customize')
      if (el) { el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
    }, 50)
  }
  async function shareMyProfile() {
    if (!myProfile?.username) { scrollToProfileSetup(); return }
    const url = `${window.location.origin}${window.location.pathname}#/u/${myProfile.username}`
    try {
      if (navigator.share) await navigator.share({ title: 'IridesMint profile', text: `See @${myProfile.username} on IridesMint`, url })
      else { await navigator.clipboard.writeText(url); setProfileShareMsg('Profile link copied.') }
    } catch { /* user cancelled share sheet */ }
  }
  function toggleNotificationPref(key) {
    setNotificationPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try { localStorage.setItem('iridesmint_notification_prefs', JSON.stringify(next)) } catch { /* private mode */ }
      return next
    })
  }

  // Unread badge: checked on screen changes and every 20s while visible.
  useEffect(() => {
    if (!memberReady) return
    let live = true
    const check = () => { if (!document.hidden) getUnreadCount().then((n) => live && setUnread(n)).catch(() => {}) }
    check()
    const t = setInterval(check, 20000)
    return () => { live = false; clearInterval(t) }
  }, [memberReady, tab, chatWith])

  // Own profile + securing state, loaded on the Profile tab.
  useEffect(() => {
    if (!memberReady || tab !== 'profile') return
    setProfileCustom(readCustomization())
    getMyProfile().then((p) => { setMyProfile(p); setDisplayNameInput(p?.display_name || '') }).catch(() => {})
    getCurrentUser().then(setSecureUser).catch(() => {})
    getAuthSettings().then((s) => setGoogleEnabled(!!s?.external?.google)).catch(() => setGoogleEnabled(false))
  }, [memberReady, tab])

  // Public profile being viewed (needs sign-in: profiles are readable by
  // any signed-in user, never logged out).
  useEffect(() => {
    if (!viewUser || !memberReady) return
    setPublicProfile(null); setPublicCollection(null); setPublicErr('')
    getProfileByUsername(viewUser).then(async (p) => {
      setPublicProfile(p)
      if (!p) { setPublicErr('No collector with that username.'); return }
      if (!p.collection_public) { setPublicCollection([]); return }
      try { setPublicCollection(await getPublicCollection(viewUser)) }
      catch (e) { setPublicErr(`Could not load this collection: ${e.message}`) }
    }).catch((e) => setPublicErr(`Could not load this profile: ${e.message}`))
  }, [viewUser, memberReady])

  // Load sets + catalog total once signed in. Per-set counts are NOT
  // fetched here: with hundreds of sets that flood starved every other
  // Home query and the page never populated. Owned-set counts load
  // lazily below; other set counts load where a set list is opened.
  useEffect(() => {
    if (!memberReady) return
    getSets().then(setSets).catch(() => {})
    countAllCards().then(setCatalogTotal).catch(() => {})
  }, [memberReady])

  // Counts only for sets the user owns (heat map / completion rings).
  useEffect(() => {
    const missing = Object.keys(ownedBySet).filter((id) => setCounts[id] === undefined)
    if (!missing.length) return
    let live = true
    Promise.all(missing.map(async (id) => [id, await countCardsInSet(id).catch(() => null)]))
      .then((pairs) => {
        if (!live) return
        setSetCounts((m) => ({ ...m, ...Object.fromEntries(pairs.filter(([, n]) => n !== null)) }))
      })
    return () => { live = false }
  }, [ownedBySet]) // eslint-disable-line react-hooks/exhaustive-deps

  // Featured row: live lookup + live prices + live set titles
  useEffect(() => {
    if (!memberReady) return
    Promise.all(todaysSpotlight().map(async (f) => {
      let row = null
      if (f.player) {
        const rows = await identifyCard({ player: f.player }).catch(() => [])
        // First row that actually belongs to the entry's category.
        for (const r of rows.slice(0, 5)) {
          if (!r?.card_id) continue
          const full = await getCardById(r.card_id).catch(() => null)
          if (full && (!f.category || full.category === f.category)) { row = r; break }
        }
        if (!row) row = rows[0] || null
      } else {
        row = await findCard(f.manufacturer, f.seasonYear, f.number, f.setName).catch(() => null)
      }
      if (!row?.card_id) {
        // identify_card returns nothing for some pool names (accented or
        // variant subject names, e.g. Luka Doncic / Umbreon / Exodia on
        // Dec 19 2026) — fall back to catalog search, category-matched.
        const label = f.label || f.player || ''
        // Full label first, then first word (accented surnames like
        // Doncic/Doncic-with-caron never ilike-match the plain label).
        for (const q of [label, label.split(/\s+/)[0]]) {
          if (!q || q.length < 2) continue
          const hits = await searchCards(q).catch(() => [])
          const inCat = hits.filter((c) => !f.category || c.category === f.category)
          const named = inCat.find((c) => (c.subject_name || c.name || '').toLowerCase().includes(q.split(/\s+/)[0].toLowerCase()))
          if (named || inCat[0]) return named || inCat[0]
        }
        return null
      }
      // Resolve to the full card row (category, rookie/auto flags, metadata)
      return await getCardById(row.card_id).catch(() => null)
    }))
      .then(async (cards) => {
        const found = cards.filter(Boolean)
        setFeatured(found)
        setFeaturedPrices(await getLatestPrices(found.map((c) => c.id)))
        const names = {}
        await Promise.all(found.map(async (c) => {
          if (!c.set_id) return
          const s = await getSetById(c.set_id).catch(() => null)
          if (s) names[c.id] = displaySetName(s)
        }))
        setFeaturedSets(names)
      }).catch(() => {}).finally(() => setFeaturedLoaded(true))
  }, [memberReady])

  useEffect(() => { if (tab !== 'explore') setExploreCategory(null) }, [tab])

  // Promo carousel auto-advance
  useEffect(() => {
    if (carouselPaused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    const t = setInterval(() => setSlide((s) => (s + 1) % 3), 5000)
    return () => clearInterval(t)
  }, [carouselPaused])

  async function refreshCollection() {
    let items
    try { items = await getCollection() }
    catch (e) { setCollErr(`Could not load your collection: ${e.message}`); throw e }
    setCollErr('')
    setCollection(items)
    const bySet = {}
    for (const it of items) {
      const sid = it.cards?.set_id
      if (sid) bySet[sid] = (bySet[sid] || 0) + 1
    }
    setOwnedBySet(bySet)
    // Item-specific valuation: exact variant + exact grade (or raw).
    // Keyed by collection item id so two copies of one card at PSA 5 and
    // PSA 10 never share a price.
    const priceData = await getPriceEstimateDataForCards(items.map((i) => i.card_id)).catch(() => ({}))
    const itemPrices = {}
    for (const item of items) {
      const data = priceData[item.card_id] || { variants: [], observations: [], history: [] }
      const summary = summarizePriceEstimate({
        observations: data.observations,
        variants: data.variants,
        history: data.history,
        selectedVariantId: item.variant_id || null,
        selectedGradeCompany: item.grade_company || null,
        selectedGrade: item.grade || null,
      })
      itemPrices[item.id] = summary.headline && summary.headline.currency === 'USD'
        ? {
            sale_price: summary.headline.estimate,
            currency: summary.headline.currency,
            grade_company: item.grade_company || null,
            grade: item.grade || null,
            variant_id: summary.selectedVariantId,
            source: summary.headline.sources.join(', '),
            observed_at: summary.headline.latestAt ? new Date(summary.headline.latestAt).toISOString() : null,
            confidence: summary.headline.confidence,
            freshness: summary.headline.freshness,
            basis: summary.headline.basis,
          }
        : null
    }
    setCollPrices(itemPrices)
    // Own photos (0048): each item carries the private path of the photo
    // the user actually scanned for that copy — sign those. Items saved
    // before 0048 without a stored path fall back to the newest scan
    // session that identified the card; otherwise the reference image.
    const signedPaths = await signScanPhotoPaths(
      items.map((it) => collectionPhotoPaths(it).front)).catch(() => ({}))
    const byItem = {}
    for (const it of items) {
      const path = collectionPhotoPaths(it).front
      if (path && signedPaths[path]) byItem[it.id] = signedPaths[path]
    }
    if (items.some((it) => !byItem[it.id])) {
      const hist = await getScanHistory(100).catch(() => [])
      const photos = {}
      for (const h of hist) {
        if (h.identified_card_id && h.photo_url && !photos[h.identified_card_id]) photos[h.identified_card_id] = h.photo_url
      }
      const fresh = await signScanPhotos(Object.values(photos)).catch(() => ({}))
      for (const it of items) {
        if (!byItem[it.id] && photos[it.card_id] && fresh[photos[it.card_id]]) {
          byItem[it.id] = fresh[photos[it.card_id]]
        }
      }
    }
    setScanPhotos(byItem)
  }
  useEffect(() => { if (memberReady && (tab === 'home' || tab === 'collection' || tab === 'profile')) refreshCollection().catch(() => {}) }, [memberReady, tab]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (memberReady && (tab === 'profile' || tab === 'home')) {
      getScanHistory(tab === 'home' ? 5 : 25).then(async (rows) => {
        const withCards = await Promise.all(rows.map(async (r) => ({ ...r, card: r.identified_card_id ? await getCardById(r.identified_card_id).catch(() => null) : null })))
        const fresh = await signScanPhotos(withCards.map((r) => r.photo_url)).catch(() => ({}))
        setHistory(withCards.map((r) => ({ ...r, photo_url: fresh[r.photo_url] || null })))
      }).catch(() => {})
    }
  }, [memberReady, tab])

  function stopSelecting() { setSelected(null); setConfirmBulk(false) }

  function toggleSelected(id) {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id); else next.add(id)
    setSelected(next)
    setConfirmBulk(false)
  }

  function openItem(it) {
    if (selected) { toggleSelected(it.id); return }
    if (it.cards?.id) setDetail({ card: it.cards, collectionItem: it })
  }

  async function removeSelected(ids) {
    setRemoving(true); setBulkMsg('')
    try {
      const r = await deleteCollectionItems(ids)
      const n = r.deleted.length
      setBulkMsg(r.failed.length
        ? `Removed ${n}. ${r.failed.length} could not be removed: ${r.failed[0].message}`
        : `Removed ${n} item${n === 1 ? '' : 's'}.`)
      setSelected(r.failed.length ? new Set(r.failed.map((f) => f.id)) : null)
      await refreshCollection().catch(() => {})
    } catch (e) { setBulkMsg(`Could not remove: ${e.message}`) }
    setConfirmBulk(false); setRemoving(false)
  }

  const searchTimer = useRef(null)
  const searchSeq = useRef(0)
  function doSearch(q) {
    setSearch(q)
    const seq = ++searchSeq.current
    clearTimeout(searchTimer.current)
    if (q.trim().length < 2) { setSearchResults(null); setSearching(false); setSearchError(''); return }
    setSearching(true); setSearchError('')
    // Debounced catalog search by name, set, or card number; stale
    // responses are dropped so fast typing never shows old results.
    searchTimer.current = setTimeout(async () => {
      try {
        const rows = await searchCards(q.trim())
        if (searchSeq.current === seq) setSearchResults(rows)
      } catch { if (searchSeq.current === seq) { setSearchResults(null); setSearchError('Search could not reach the catalog. Check your connection and try again.') } }
      if (searchSeq.current === seq) setSearching(false)
    }, 250)
  }

  async function openSetDetail(set) {
    const cards = await getCardsForSet(set.id)
    cards.sort((a, b) => cardNumberSort(a.card_number, b.card_number))
    setOpenSet({ set, cards })
    setSetFilter('')
  }

  async function doLookup() {
    setLookupMsg('')
    setLookupResult(null)
    setLookupPriceData(null)
    if (!lookup.setId || !lookup.number.trim()) { setLookupMsg('Pick a set and enter a card number.'); return }
    try {
      const rows = await identifyCard({ setId: lookup.setId, cardNumber: lookup.number.trim() })
      if (!rows[0]) { setLookupMsg('No card with that number in this set.'); return }
      setLookupResult(rows[0])
      getPriceEstimateDataForCards([rows[0].card_id])
        .then((byCard) => setLookupPriceData(byCard[rows[0].card_id] || { variants: [], observations: [], history: [] }))
        .catch(() => setLookupPriceData({ variants: [], observations: [], history: [] }))
    } catch (e) { setLookupMsg(`Lookup failed: ${e.message}`) }
  }

  // Shared back stack: detail/chat/settings keep their own on-screen back
  // buttons (visible:false here) while browser/native Back still work;
  // nested screens without a local button show the global Back bar.
  useEffect(() => {
    if (!memberReady) return undefined
    const offs = []
    if (detail != null) offs.push(registerBackHandler('app-detail', () => setDetail(null), { priority: 100, label: 'Back', visible: false }))
    if (chatWith) offs.push(registerBackHandler('app-chat', () => setChatWith(null), { priority: 90, label: 'Back to messages', visible: false }))
    if (viewUser) offs.push(registerBackHandler('app-profile', closeProfile, { priority: 80, label: 'Back', visible: false }))
    if (profileSettingsOpen) offs.push(registerBackHandler('app-settings', () => {
      if (settingsSection) setSettingsSection(null)
      else setProfileSettingsOpen(false)
    }, { priority: 70, label: 'Back to profile', visible: false }))
    if (openSet) offs.push(registerBackHandler('app-open-set', () => {
      const ret = openSetReturnRef.current
      setOpenSet(null)
      if (ret?.tab && ret.tab !== 'collection') { setTab(ret.tab); setCollFolder(ret.collFolder ?? null) }
    }, { priority: 60, label: 'Back' }))
    else if (tab === 'collection' && collFolder === 'sets') {
      offs.push(registerBackHandler('app-sets', () => setCollFolder(null), { priority: 55, label: 'Back to My Collection' }))
    }
    if (tab === 'home' && searchResults) offs.push(registerBackHandler('app-home-search', () => doSearch(''), { priority: 50, label: 'Back' }))
    if (tab === 'home' && homePane !== 'for-you') offs.push(registerBackHandler('app-home-pane', () => setHomePane('for-you'), { priority: 30, label: 'Back to For You' }))
    if (selected) offs.push(registerBackHandler('app-selecting', stopSelecting, { priority: 45, label: 'Back' }))
    if (addMenu) offs.push(registerBackHandler('app-add-menu', () => setAddMenu(false), { priority: 45, label: 'Back' }))
    if (tabHistoryRef.current.length) {
      offs.push(registerBackHandler('app-tab-history', () => {
        const prev = tabHistoryRef.current[tabHistoryRef.current.length - 1]
        tabHistoryRef.current = tabHistoryRef.current.slice(0, -1)
        setChatWith(null); setProfileSettingsOpen(false); setSettingsSection(null)
        setSelected(null); setConfirmBulk(false); setBulkMsg('')
        setTab(prev || 'home')
        window.scrollTo(0, 0)
      }, { priority: 10, label: 'Back' }))
    } else if (tab !== 'home') {
      offs.push(registerBackHandler('app-tab-home', () => goTab('home', { recordHistory: false }), { priority: 10, label: 'Back' }))
    }
    return () => offs.forEach((off) => off())
  }, [memberReady, detail, chatWith, viewUser, profileSettingsOpen, settingsSection, openSet, tab, collFolder, searchResults, selected, addMenu, homePane])

  const legalPage = typeof window !== 'undefined' ? legalRouteFromPath(window.location.pathname) : null
  if (legalPage) return <LegalPage page={legalPage} />

  // Member-only gate: no catalog, scan, collection, packs, marketplace,
  // messages, public profile, or card detail renders before a secured
  // account with a claimed username is inside.
  if (authLoading || memberState === MEMBER_GATE_STATES.LOADING) {
    return (
      <div className="member-gate member-gate-loading" role="status" aria-label="Loading IridesMint">
        <img className="member-brand-leaf" src={brandLeaf} alt="" width="64" height="86" />
        <p className="member-wordmark"><span>Irides</span><span>Mint</span></p>
        <p className="muted">Point, shoot, slabracadabra.</p>
        <div className="spinner" aria-hidden="true" />
      </div>
    )
  }
  if (!memberReady) {
    return (
      <MemberGate
        state={memberState}
        user={secureUser}
        profile={myProfile}
        googleEnabled={googleEnabled}
        initialMessage={authErr || gateMessage}
        onRefresh={refreshMemberState}
        onSignedOut={handleSignedOut}
      />
    )
  }

  // ---- Card detail overlay (used from every surface) ----
  if (detail) {
    return (
      <div className="app">
        <CardDetail
          card={detail.card}
          featured={detail.featured}
          collectionItem={detail.collectionItem}
          onBack={() => setDetail(null)}
          onSaved={() => { awardLocalXp('collection_add'); refreshCollection().catch(() => {}); syncProgress().catch(() => {}) }}
          onItemChanged={(item) => setDetail((d) => d && { ...d, collectionItem: item })}
          onSell={() => openMarketplace('sell', { sellPreset: { card: detail.card, collectionItem: detail.collectionItem || null } })}
          onListings={() => openMarketplace('browse', { cardId: detail.card.id })}
        />
      </div>
    )
  }

  // Collection filtering / sorting over the user's real items. Unpriced
  // items contribute nothing to the value and are counted, never $0-forced.
  const collFiltered = (collection || []).filter((it) => {
    const c = it.cards || {}
    const q = collSearch.trim().toLowerCase()
    if (q && !(`${c.card_number || ''} ${c.subject_name || ''} ${c.name || ''} ${c.set_name || ''}`.toLowerCase().includes(q))) return false
    const p = collPrices[it.id]?.sale_price
    if (collPriceFilter === 'Priced only' && !p) return false
    if (collPriceFilter === 'Unpriced only' && p) return false
    if (collType === 'Rookies only' && !c.is_rookie) return false
    if (collType === 'Graded only' && !(it.grade_company && it.grade)) return false
    if (collType === 'Ungraded only' && (it.grade_company && it.grade)) return false
    if (collType === 'Basketball' && !/basketball/i.test(`${c.category || ''} ${c.sport || ''}`)) return false
    if (collType === 'Pokémon' && !/pok/i.test(`${c.category || ''} ${c.sport || ''} ${c.set_name || ''}`)) return false
    return true
  })
  if (collSort === 'Value: high to low') collFiltered.sort((a, b) => (Number(collPrices[b.id]?.sale_price) || -1) - (Number(collPrices[a.id]?.sale_price) || -1))
  else if (collSort === 'Value: low to high') collFiltered.sort((a, b) => (Number(collPrices[a.id]?.sale_price) || Infinity) - (Number(collPrices[b.id]?.sale_price) || Infinity))
  else if (collSort === 'Name A–Z') collFiltered.sort((a, b) => String(a.cards?.subject_name || '').localeCompare(String(b.cards?.subject_name || '')))
  else if (collSort === 'Card number') collFiltered.sort((a, b) => cardNumberSort(a.cards?.card_number, b.cards?.card_number))
  const collFilteredValue = collFiltered.reduce((sum, it) => sum + (Number(collPrices[it.id]?.sale_price) || 0) * (it.quantity || 1), 0)
  const collCount = collFiltered.reduce((sum, it) => sum + (it.quantity || 1), 0)
  // Only what is visible can be removed, so a filter never hides a deletion.
  const selectedIds = selected ? collFiltered.filter((it) => selected.has(it.id)).map((it) => it.id) : []
  const collFilteredUnpriced = collFiltered.filter((it) => !collPrices[it.id]?.sale_price).length


  // Profile header stats/chips: real collection, price, set, scan and
  // customization data only. No follower counts exist in the backend yet.
  const profileItemCount = (collection || []).reduce((sum, it) => sum + (Number(it.quantity) || 1), 0)
  const profilePricedItems = (collection || []).filter((it) => Number(collPrices[it.id]?.sale_price) > 0)
  const profileCollectionValue = profilePricedItems.reduce((sum, it) => sum + Number(collPrices[it.id].sale_price) * (Number(it.quantity) || 1), 0)
  const profileUnpricedCount = Math.max(0, (collection?.length || 0) - profilePricedItems.length)
  const profileIncomplete = !!(myProfile && secureUser && (!myProfile.username || secureUser.is_anonymous))
  const collectingChips = (() => {
    const chips = []
    const add = (label) => {
      const clean = String(label || '').trim()
      if (clean && !chips.some((c) => c.toLowerCase() === clean.toLowerCase())) chips.push(clean)
    }
    add(profileCustom.favorite)
    add(profileCustom.goat)
    const counts = {}
    for (const it of collection || []) {
      const slug = it.cards?.category
      if (slug) counts[slug] = (counts[slug] || 0) + (Number(it.quantity) || 1)
    }
    Object.entries(counts).sort((a, b) => b[1] - a[1]).forEach(([slug]) => {
      add(homeCats?.find((c) => c.slug === slug)?.name || slug.replace(/[-_]/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))
    })
    return chips.slice(0, 4)
  })()

  return (
    <div className="app">
      <UnlockToast />
      <main className="main">
        {backUi.visible && backUi.canGoBack && (
          <div className="app-back-bar">
            <button type="button" className="app-back-btn" aria-label={backUi.label} onClick={() => goBack()}>
              <Icon name="back" size={22} /><span>{backUi.label}</span>
            </button>
          </div>
        )}
        {viewUser && (
          <PublicProfileView
            username={viewUser}
            profile={publicProfile}
            collection={publicCollection}
            err={publicErr}
            onBack={closeProfile}
            onMessage={publicProfile && publicProfile.id !== uid ? (p) => { goTab('messages'); setChatWith(p) } : null}
            onOpenProfile={openProfile}
            onMarketplace={(p) => openMarketplace('browse', { seller: p })}
            onDetail={async (row) => { const c = await getCardById(row.card_id); if (c) setDetail({ card: c }) }}
          />
        )}
        {!viewUser && tab === 'home' && (
          <div className="home home-scrolley">
            {/* Mockup brand header: leaf + IridesMint wordmark */}
            <div className="brand-head">
              <img className="brand-leaf" src={brandLeaf} alt="IridesMint logo" width="41" height="54" />
              <div className="brand-word"><span className="brand-irides">Irides</span><span className="brand-mint">Mint</span><span className="brand-tag">TRADE · SCAN · COLLECT</span></div>
              <div className="top-icons">
                <button onClick={() => openMarketplace('browse')} aria-label="Marketplace" title="Marketplace"><Icon name="tag" /></button>
                <button className="has-badge" onClick={() => goTab('messages')} aria-label={unread ? `Messages, ${unread} unread` : 'Messages'} title="Messages"><Icon name="chat" />{unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}</button>
                <button onClick={() => goTab('profile')} aria-label="Profile" title="Profile"><Icon name="user" /></button>
              </div>
            </div>
            <div className="search-row home-search home-search-top" style={{ position: 'relative', top: 'auto', zIndex: 'auto' }}>
              <span className="home-search-ic"><Icon name="search" size={20} /></span>
              <input className="search-input round" type="search" placeholder="Search cards, players, sets…" aria-label="Search the catalog" enterKeyHint="search" autoComplete="off" value={search} onChange={(e) => doSearch(e.target.value)} />
              {search && <button className="home-search-clear" aria-label="Clear search" onClick={() => doSearch('')}>×</button>}
            </div>
            {searching && <p className="muted" role="status">Searching cards, players and sets…</p>}
            {searchError && !searching && <p className="search-error" role="alert">{searchError} <button type="button" className="view-all" onClick={() => doSearch(search)}>Retry</button></p>}
            {searchResults && (
              <div className="results">
                {searchResults.length === 0 && !searching && <p className="muted">No matches for “{search}”. Try a player name, set name, or card number.</p>}
                {searchResults.map((c) => (
                  <button key={c.id} className="result-row" onClick={() => setDetail({ card: c })}>
                    <CardThumb cardId={c.id} className="result-thumb" />
                    <span><b>#{c.card_number} {c.subject_name || c.name}</b><br /><span className="muted">{c.set_name || ''}</span></span>
                    <span className="cta-chev">›</span>
                  </button>
                ))}
              </div>
            )}
            <div className="home-summary">
            <HomeValueHeader collection={collection} prices={collPrices} onOpenCollection={() => { goTab('collection'); setCollFolder(null); setCollectionPane('insights') }} />
            <div className="live-catalog" aria-label="Live catalog size">
              <span className="live-catalog-label">Catalog <LiveDot live={liveCatalog.live} /></span>
              <span className="live-catalog-total"><LiveCount value={catalogTotalLive} countFromZero /></span>
              <span className="live-catalog-sub">cards across {catalogCategoryLabel(homeCats?.length, liveCatalog.cats?.length)}</span>
            </div>
            </div>
            <SegmentedTabs label="Home sections" value={homePane} onChange={setHomePane} options={[['for-you', 'For You'], ['spotlight', 'Spotlight'], ['more', 'More']]} />
            {homePane === 'for-you' && (<>
            {collection && collection.length === 0 && <HomeStarter onScan={() => goTab('scan')} onExplore={() => goTab('explore')} />}
            <SeasonTeaseBanner />

            <div className="spot-head"><h2>Spotlight</h2><button className="view-all" onClick={() => { setHomeFilter('All Items'); setHomePane('spotlight') }} aria-label="See all Spotlight featured cards">See All ›</button></div>
            {/* Promo carousel — real IridesMint content only, no discount claims */}
            <div className="carousel" onTouchStart={() => setCarouselPaused(true)} onMouseEnter={() => setCarouselPaused(true)} onMouseLeave={() => setCarouselPaused(false)}>
              {slide === 0 && (
                <button className="slide slide-scan" onClick={() => setTab('scan')}>
                  <span className="slide-big">Scan any<br />card</span>
                  <span className="slide-sub">See what it is and what it last sold for.</span>
                  <span className="slide-cta">Open scanner</span>
                </button>
              )}
              {slide === 1 && featured[0] && (
                <button className="slide slide-featured" onClick={() => setDetail({ card: featured[0], featured: true })}>
                  <CardThumb cardId={featured[0].id} className="slide-thumb" />
                  <span className="slide-text">
                    <span className="slide-big">Iconic<br />rookies</span>
                    <span className="slide-sub">#{featured[0].card_number} {featured[0].subject_name || featured[0].name} and more — tap to view.</span>
                  </span>
                </button>
              )}
              {slide === 1 && !featured[0] && (
                <button className="slide slide-catalog" onClick={() => { setTab('collection'); setCollFolder('sets') }}>
                  <span className="slide-big">{sets ? sets.length : '…'} sets</span>
                  <span className="slide-sub">Browse every set in the catalog.</span>
                  <span className="slide-cta">Browse sets</span>
                </button>
              )}
              {slide === 2 && (
                <button className="slide slide-catalog" onClick={() => { setTab('collection'); setCollFolder('sets') }}>
                  <span className="slide-big">{sets ? sets.length : '…'} sets</span>
                  <span className="slide-sub"><LiveCount value={catalogTotalLive} /> cards and growing — browse every set in the catalog.</span>
                  <span className="slide-cta">Browse sets</span>
                </button>
              )}
              <div className="dots">
                {[0, 1, 2].map((i) => (
                  <button key={i} className={slide === i ? 'dot on' : 'dot'} onClick={() => { setSlide(i); setCarouselPaused(true) }} aria-label={`Slide ${i + 1}`} aria-current={slide === i ? 'true' : undefined} />
                ))}
              </div>
            </div>

            <div className="spot-head"><h2>Browse Categories</h2><LiveDot live={liveCatalog.live} /></div>
            <CategoryChips variant="carousel" live={liveCatalog.live} cats={homeCats} active={homeFilter === 'All Items' ? null : homeFilter} onPick={(c) => { if (c) { setExploreCategory(c.slug); goTab('explore') } else setHomeFilter('All Items') }} />
            <div className="spot-head"><h2>Trending Scans</h2><button className="view-all" onClick={() => goTab('explore')}>View All ›</button></div>
            {featuredLoaded && featured.length > 0 ? (
              <div className="trend-list">
                {(featured.length > 3 ? featured.slice(1, 4) : featured.slice(0, 3)).map((c) => (
                  <button key={c.id} className="trend-row" onClick={() => setDetail({ card: c, featured: true })}>
                    <CardThumb cardId={c.id} className="trend-thumb" />
                    <span className="trend-main"><b>#{c.card_number} {c.subject_name || c.name}</b><span className="muted">{featuredSets[c.id] || c.set_name || 'Spotlight card'}</span></span>
                    <span className="trend-price">{featuredPrices[c.id]?.sale_price ? fmtPrice(featuredPrices[c.id].sale_price) : '—'}</span>
                    <span className="cta-chev">›</span>
                  </button>
                ))}
              </div>
            ) : <p className="muted">{featuredLoaded ? 'No trending scans yet — scan a card to start the list.' : 'Loading trending scans…'}</p>}

            {/* A little more scroll (Dec 22): richer For You feed below the
                fold, still bounded — no endless feed, no repeated Spotlight
                cards (carousel uses featured[0], Trending featured[1..3]). */}
            {featured.length > 4 && (
              <section className="scroll-section" aria-label="More from today's Spotlight">
                <div className="spot-head"><h2>More Spotlight</h2><button className="view-all" onClick={() => setHomePane('spotlight')}>View all ›</button></div>
                <div className="spot-grid home-spotlight-preview">
                  {featured.slice(4, 8).map((c) => (
                    <button key={c.id} className="spot-tile" onClick={() => setDetail({ card: c, featured: true })}>
                      <span className="spot-img-wrap"><CardThumb cardId={c.id} className="spot-img" /></span>
                      <span className="spot-set">{featuredSets[c.id] || c.set_name || ''}</span>
                      <span className="spot-name">#{c.card_number} {c.subject_name || c.name}</span>
                      {featuredPrices[c.id]?.sale_price && <span className="spot-price">{latestPriceLabel(featuredPrices[c.id].sale_type)} {fmtPrice(featuredPrices[c.id].sale_price)}</span>}
                    </button>
                  ))}
                </div>
              </section>
            )}
            <Shelf title="Newly added" slug={null} opts={{ order: 'new', limit: 12 }} onOpen={(c) => setDetail({ card: c })} onViewAll={() => goTab('explore')} />
            {['pokemon', 'basketball'].map((slug) => (homeCats || []).find((c) => c.slug === slug)).filter(Boolean).map((c) => (
              <Shelf key={c.slug} title={`${c.name} shelf`} slug={c.slug} opts={{ order: 'number', limit: 12 }} onOpen={(card) => setDetail({ card })} onViewAll={() => { setExploreCategory(c.slug); goTab('explore') }} />
            ))}
            {history && history.length > 0 && (
              <section className="scroll-section" aria-label="Your recent scans">
                <div className="spot-head"><h2>Your recent scans</h2><button className="view-all" onClick={() => { goTab('profile'); setProfilePane('scans') }}>View all ›</button></div>
                <div className="trend-list">
                  {history.slice(0, 5).map((h) => (
                    <button key={h.id} className="trend-row" onClick={() => h.card && setDetail({ card: h.card })}>
                      {h.photo_url ? <img className="trend-thumb" src={h.photo_url} alt="" loading="lazy" /> : <span className="thumb-missing trend-thumb">—</span>}
                      <span className="trend-main"><b>{h.card ? `#${h.card.card_number} ${h.card.subject_name || h.card.name}` : h.status === 'done' ? 'Identified card' : 'Scan in progress'}</b><span className="muted">{fmtDate(h.created_at)}{h.confidence != null ? ` · ${Math.round(h.confidence * 100)}% match` : ''}</span></span>
                      <span className="cta-chev">›</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <section className="marketplace-soon" aria-label="Season Zero exclusive packs"><div><h2>Season Zero packs</h2><p>Pull IridesMint-exclusive mythical creatures — earned, never bought, no real-world value.</p></div><button className="btn-primary" onClick={() => { goTab('collection'); setCollFolder(null); setCollectionPane('packs') }}>Open packs</button></section>
            <MarketplaceEntry onOpen={openMarketplace} />
            <p className="muted small home-beta-note">Beta — the catalog is still growing. Prices shown are real recorded sales; cards with no sales show no price.</p>
            </>)}
            {homePane === 'more' && (<>
            <MarketplaceEntry onOpen={openMarketplace} />
            <section className="marketplace-soon" aria-label="Season Zero exclusive packs"><div><h2>Season Zero packs</h2><p>Pull IridesMint-exclusive mythical creatures — earned, never bought, no real-world value.</p></div><button className="btn-primary" onClick={() => { goTab('collection'); setCollFolder(null); setCollectionPane('packs') }}>Open packs</button></section>
            </>)}
            {homePane === 'spotlight' && (<>
            <TreasuresOfTheTomb />
            <div className="topbar">
              <select className="filter-select" value={homeFilter} onChange={(e) => setHomeFilter(e.target.value)} aria-label="Filter by category">
                <option value="All Items">All Items</option>
                {(homeCats || []).map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </div>
            {/* Banner slot: scanner call-to-action. No paid subscription exists, so no upsell. */}
            <button className="cta-banner" onClick={() => setTab('scan')}>
              <span className="cta-ic"><Icon name="scan" size={30} /></span>
              <span className="cta-text"><b>{collection && collection.length === 0 ? 'Scan your first card' : 'Scan a card'}</b><br />Free — point your camera and identify any card</span>
              <span className="cta-chev">›</span>
            </button>

            {/* Today's Spotlight (daily rotation grid; carousel above keeps "Spotlight") */}
            <div className="spot-head">
              <h2>Today's Spotlight</h2>
              <button className="view-all" onClick={() => setHomeFilter('All Items')} aria-label="Show all Spotlight featured cards">View all</button>
            </div>
            {homeFilter !== 'All Items'
              ? <CardGridPaged key={homeFilter} slug={homeFilter} opts={{ rookie: true, order: 'new' }} onOpen={(c) => setDetail({ card: c })} />
              : !featuredLoaded
              ? <p className="muted">Loading Today's Spotlight…</p>
              : featured.length === 0
              ? <p className="muted">Today's Spotlight cards unavailable right now.</p>
              : (() => {
                  const visible = featured.filter((c) => {
                    if (homeFilter === 'All Items') return true
                    const hay = `${c.category || ''} ${c.sport || ''} ${featuredSets[c.id] || ''}`.toLowerCase()
                    if (homeFilter === 'Pokémon') return hay.includes('pok')
                    return hay.includes('basketball') || !hay.includes('pok')
                  })
                  if (visible.length === 0) return <p className="muted">No {homeFilter} cards in Spotlight yet — try All Items.</p>
                  return (
                    <div className="spot-grid spot-carousel">
                      {visible.map((c) => (
                        <button key={c.id} className="spot-tile" onClick={() => setDetail({ card: c, featured: true })}>
                          <span className="spot-img-wrap">
                            <CardThumb cardId={c.id} className="spot-img" />
                            {spotPills(c).length > 0 && (
                              <span className="spot-pills">
                                {spotPills(c).map((p) => <span key={p} className="spot-pill">{p}</span>)}
                              </span>
                            )}
                          </span>
                          <span className="spot-set">{featuredSets[c.id] || c.set_name || ''}</span>
                          <span className="spot-name">#{c.card_number} {c.subject_name || c.name}</span>
                          {featuredPrices[c.id]?.sale_price && (
                            <span className="spot-price">{latestPriceLabel(featuredPrices[c.id].sale_type)} {fmtPrice(featuredPrices[c.id].sale_price)}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )
                })()}
            {homeFilter === 'All Items' && (
              <section className="home-shelf-picker" aria-label="More card shelves">
                <div className="chip-row shelf-chip-row" role="tablist" aria-label="Choose a shelf">
                  {[['rookie', 'Rookies'], ['new', 'Newly added'], ...(homeCats || []).slice(0, 6).map((c) => [c.slug, c.name])].map(([id, label]) => (
                    <button key={id} type="button" role="tab" aria-selected={homeShelf === id}
                      className={'chip' + (homeShelf === id ? ' on' : '')} onClick={() => setHomeShelf(id)}>{label}</button>
                  ))}
                </div>
                {homeShelf === 'rookie' && <Shelf title="Rookie cards" slug={null} opts={{ rookie: true, order: 'new' }} onOpen={(c) => setDetail({ card: c })} onViewAll={() => goTab('explore')} />}
                {homeShelf === 'new' && <Shelf title="Newly added" slug={null} opts={{ order: 'new' }} onOpen={(c) => setDetail({ card: c })} onViewAll={() => goTab('explore')} />}
                {(homeCats || []).slice(0, 6).filter((c) => c.slug === homeShelf).map((c) => (
                  <Shelf key={c.slug} title={c.name} slug={c.slug} opts={{ order: 'new' }} onOpen={(card) => setDetail({ card })} onViewAll={() => setHomeFilter(c.slug)} />
                ))}
              </section>
            )}
            </>)}
            {homePane === 'more' && <p className="muted small home-beta-note">Beta — the catalog is still growing. Prices shown are real recorded sales; cards with no sales show no price. Reference photos are unlicensed proof-of-concept images.</p>}
          </div>
        )}

        {!viewUser && tab === 'explore' && (
          <>
          <ExploreView
            onDetail={(card) => setDetail({ card })}
            onOpenSet={async (set) => { openSetReturnRef.current = { tab: 'explore', collFolder: null }; await openSetDetail(set); setTab('collection'); setCollFolder('sets') }}
            onOpenProfile={openProfile}
            initialCategory={exploreCategory}
          />
          </>
        )}
        {!viewUser && tab === 'collection' && collFolder === 'sets' && (
          <div className="sets">
            <h1>Sets</h1>
            {!openSet && (
              <>
                <div className="sticky-toolbar sets-toolbar">
                  <input className="search-input round" placeholder="Search sets…" aria-label="Search sets" value={setListFilter} onChange={(e) => setSetListFilter(e.target.value)} />
                  <span className="muted small">{sets ? `${sets.filter((s) => !setListFilter || [s.season, s.manufacturer, s.name].filter(Boolean).join(' ').toLowerCase().includes(setListFilter.toLowerCase())).length} sets` : ''}</span>
                </div>
                {!sets && <p className="muted">Loading sets…</p>}
                {sets?.length === 0 && <p className="muted">No sets in the catalog yet.</p>}
                {sets?.filter((s) => !setListFilter || [s.season, s.manufacturer, s.name].filter(Boolean).join(' ').toLowerCase().includes(setListFilter.toLowerCase())).map((s) => (
                  <button key={s.id} className="set-row" onClick={() => { openSetReturnRef.current = { tab: 'collection', collFolder: 'sets' }; openSetDetail(s) }}>
                    <span><b>{[s.season, s.manufacturer, s.name].filter(Boolean).join(' ')}</b><br /><span className="muted">{setCounts[s.id] ?? '…'} cards{ownedBySet[s.id] ? ` · ${ownedBySet[s.id]} owned` : ''}</span></span>
                    <span>›</span>
                  </button>
                ))}
              </>
            )}
            {openSet && (
              <div>
                <h2>{[openSet.set.season, openSet.set.manufacturer, openSet.set.name].filter(Boolean).join(' ')}</h2>
                <input className="search-input round sticky-set-filter" placeholder="Filter by player…" value={setFilter} onChange={(e) => setSetFilter(e.target.value)} />
                <p className="muted">{openSet.cards.length} cards</p>
                {openSet.cards
                  .filter((c) => !setFilter || (c.subject_name || '').toLowerCase().includes(setFilter.toLowerCase()))
                  .map((c) => (
                    <button key={c.id} className="result-row" onClick={() => setDetail({ card: c })}>
                      <CardThumb cardId={c.id} className="result-thumb" />
                      <span>#{c.card_number} {c.subject_name || c.name}{c.is_rookie ? ' · RC' : ''}</span>
                      <span className="muted">{ownedBySet[openSet.set.id] && collection?.some((i) => i.card_id === c.id) ? '✓ Owned' : ''}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}

        {!viewUser && tab === 'scan' && (
          <div className="scan-tab">
            <ScanView userId={uid} onSaved={() => { refreshCollection().catch(() => {}); syncProgress().catch(() => {}) }} />
          </div>
        )}

        {!viewUser && tab === 'collection' && collFolder !== 'sets' && (
          <div className="collection">
            {/* Header: title + add. Select mode sits under the filters. */}
            <div className="coll-head">
              <div><h1>My Collection</h1><p className="muted coll-count">{collection ? `${collection.length} card${collection.length===1?'':'s'}` : 'Loading…'}</p></div>
              <button className="add-btn" onClick={() => setAddMenu(!addMenu)} aria-label="Add a card"><Icon name="plus" size={26} /></button>
            </div>
            {addMenu && (
              <div className="add-menu">
                <button onClick={() => { setAddMenu(false); setTab('scan') }}>Scan a card</button>
                <button onClick={() => { setAddMenu(false); setTab('scan') }}>Bulk scan a binder page</button>
                
              </div>
            )}
            <SegmentedTabs label="Collection sections" value={collectionPane} onChange={setCollectionPane} options={[['cards', 'Cards'], ['packs', 'Packs'], ['insights', 'Insights'], ['engage', 'Engage']]} />
            {collectionPane === 'packs' && <SeasonZeroPacks />}
            {collectionPane === 'insights' && <CollectionHub collection={collection} prices={collPrices} onDetail={async (card) => { const c = card?.subject_name && card?.set_id && !card?.category ? await getCardById(card.id).catch(() => card) : card; const item = (collection || []).find((it) => String(it.card_id) === String(card.id)); setDetail({ card: c || card, collectionItem: item || null }) }} />}
            {collectionPane === 'engage' && <EngageHub collection={collection} onDetail={(card) => setDetail({ card })} />}
            {collectionPane === 'cards' && collFolder !== 'sets' && (
              <>
                <HomeValueHeader collection={collection} prices={collPrices} />
            <div className="sticky-toolbar coll-toolbar">
            <input className="search-input round" placeholder="Search your cards" aria-label="Search your cards" value={collSearch} onChange={(e) => setCollSearch(e.target.value)} />
            <details className="filter-sheet">
              <summary>Sort &amp; filters</summary>
            <div className="filter-pills">
              <select className="filter-pill" value={collSort} onChange={(e) => setCollSort(e.target.value)} aria-label="Sort by">
                <option>Newest</option>
                <option>Value: high to low</option>
                <option>Value: low to high</option>
                <option>Name A–Z</option>
                <option>Card number</option>
              </select>
              <select className="filter-pill" value={collType} onChange={(e) => setCollType(e.target.value)} aria-label="Product type">
                <option>All types</option>
                <option>Basketball</option>
                <option>Pokémon</option>
                <option>Rookies only</option>
                <option>Graded only</option>
                <option>Ungraded only</option>
              </select>
              <select className="filter-pill" value={collPriceFilter} onChange={(e) => setCollPriceFilter(e.target.value)} aria-label="Price">
                <option>All prices</option>
                <option>Priced only</option>
                <option>Unpriced only</option>
              </select>
            </div>
            </details>
            </div>

                <div className="chip-row" role="tablist" aria-label="Collection filters">
                  {[['All', 'All types'], ['Rookies', 'Rookies only'], ['Graded', 'Graded only'], ['Ungraded', 'Ungraded only']].map(([label, val]) => (
                    <button key={val} className={'chip' + (collType === val ? ' on' : '')} onClick={() => setCollType(val)}>{label}</button>
                  ))}
                  <button className={'chip' + (collSort === 'Value: high to low' ? ' on' : '')} onClick={() => setCollSort(collSort === 'Value: high to low' ? 'Newest' : 'Value: high to low')}>Sort: Value</button>
                </div>
                <button className="folder-row" onClick={() => setCollFolder('sets')}>
                  <span><b>Browse sets</b><br /><span className="muted">{sets ? `${sets.length} set${sets.length === 1 ? '' : 's'} in the catalog` : 'Browse every set'}</span></span>
                  <span>›</span>
                </button>
                <p className="filtered-line">
              <b>{collFiltered.length > collFilteredUnpriced ? fmtPrice(collFilteredValue) : '—'}</b> <span>{collCount} card{collCount === 1 ? '' : 's'}</span>
            </p>
            {collFilteredUnpriced > 0 && (
              <p className="muted small">{collFilteredUnpriced} item{collFilteredUnpriced === 1 ? '' : 's'} without recorded sale data {collFilteredUnpriced === 1 ? 'is' : 'are'} excluded from the value.</p>
            )}

            {/* View toggle: grid / list / single / binder, active underlined */}
            <div className="view-toggle">
              {[
                ['grid', 'grid', 'Grid'],
                ['list', 'list', 'List'],
                ['single', 'single', 'Single'],
                ['binder', 'binder', 'Binder'],
              ].map(([v, icon, label]) => (
                <button key={v} className={collView === v ? 'active' : ''} onClick={() => setCollView(v)} aria-label={label} aria-pressed={collView === v}><Icon name={icon} /></button>
              ))}
            </div>

            {collection && collection.length > 0 && (
              <div className="select-bar">
                {!selected ? (
                  <button className="view-all" onClick={() => { setSelected(new Set()); setBulkMsg('') }}>Select</button>
                ) : (
                  <>
                    <span>{selectedIds.length} selected</span>
                    <button className="view-all" disabled={removing} onClick={() => { setSelected(new Set(collFiltered.map((i) => i.id))); setConfirmBulk(false) }}>Select all</button>
                    {!confirmBulk
                      ? <button className="view-all err" disabled={!selectedIds.length} onClick={() => setConfirmBulk(true)}>Remove</button>
                      : <button className="view-all err" disabled={removing || !selectedIds.length} onClick={() => removeSelected(selectedIds)}>{removing ? 'Removing…' : `Confirm remove ${selectedIds.length}`}</button>}
                    <button className="view-all" disabled={removing} onClick={stopSelecting}>Done</button>
                  </>
                )}
              </div>
            )}
            {bulkMsg && <p className="muted" role="status">{bulkMsg}</p>}
            {collErr && <p className="err">{collErr} <button className="view-all" onClick={() => refreshCollection().catch(() => {})}>Retry</button></p>}

            {!collection && !collErr && <p className="muted">Loading…</p>}
            {collection?.length === 0 && <p className="muted"><b>{EMPTY_STATES.emptyCollection}</b> Tap + and scan a card to add it. Only scanned cards can join your collection.</p>}
            {collection && collection.length > 0 && collFiltered.length === 0 && (
              <p className="muted">No items match these filters.</p>
            )}

            {collView === 'list' ? (
              <div className="results">
                {collFiltered.map((it) => {
                  const c = it.cards || {}
                  const p = collPrices[it.id]
                  return (
                    <button key={it.id} className={selected?.has(it.id) ? 'result-row picked' : 'result-row'} aria-pressed={selected ? selected.has(it.id) : undefined} onClick={() => openItem(it)}>
                      {scanPhotos[it.id]
                        ? <img className="result-thumb" src={scanPhotos[it.id]} alt="" />
                        : <CardThumb cardId={it.card_id} className="result-thumb" />}
                      <span>#{c.card_number} {c.subject_name || c.name}{it.grade_company && it.grade ? ` · ${it.grade_company} ${it.grade}` : ''}{it.quantity > 1 ? ` · ×${it.quantity}` : ''}<br />
                        <span className="muted">{p?.sale_price ? `Est. ${it.grade_company && it.grade ? `${it.grade_company} ${it.grade}` : 'raw'} ${fmtPrice(p.sale_price)}` : 'Exact-grade price pending'}</span></span>
                      <span>›</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className={collView === 'binder' ? 'coll-grid binder' : collView === 'single' ? 'coll-grid single' : 'coll-grid'}>
                {collFiltered.map((it) => {
                  const c = it.cards || {}
                  const p = collPrices[it.id]
                  return (
                    <button key={it.id} className={selected?.has(it.id) ? 'coll-tile picked' : 'coll-tile'} aria-pressed={selected ? selected.has(it.id) : undefined} onClick={() => openItem(it)}>
                      <span className="coll-img-wrap">
                        {scanPhotos[it.id]
                          ? <img className="coll-img" src={scanPhotos[it.id]} alt="" />
                          : <CardThumb cardId={it.card_id} className="coll-img" />}
                      </span>
                      <span className="coll-set">{c.set_name || ''}</span>
                      <span className="coll-name">#{c.card_number} {c.subject_name || c.name}{it.quantity > 1 ? ` ×${it.quantity}` : ''}</span>
                      {p?.sale_price && <span className="coll-price">{fmtPrice(p.sale_price)}</span>}
                    </button>
                  )
                })}
              </div>
            )}
              </>
            )}
          </div>
        )}

        {!viewUser && tab === 'marketplace' && (
          <MarketplaceView
            uid={uid}
            collection={collection}
            history={history}
            initialPane={marketplacePane}
            sellerFilter={marketplaceSeller}
            cardFilter={marketplaceCard}
            sellPreset={sellPreset}
            onMessage={(p) => { goTab('messages'); setChatWith(p) }}
            onOpenProfile={openProfile}
            onOpenCard={async (cardId) => { const c = await getCardById(cardId); if (c) setDetail({ card: c }) }}
          />
        )}

        {!viewUser && tab === 'messages' && (
          <MessagesView
            uid={uid}
            chatWith={chatWith}
            onOpenChat={setChatWith}
            onCloseChat={() => setChatWith(null)}
            onOpenProfile={openProfile}
            onFindCollectors={() => goTab('explore')}
            onGoProfile={() => goTab('profile')}
          />
        )}

        {!viewUser && tab === 'profile' && (
          <div className="profile profile-collx">
            {profileSettingsOpen ? (
              <section className="settings-view" aria-label="Settings">
                <div className="settings-head">
                  <button type="button" className="profile-icon-btn" aria-label="Back to profile" onClick={() => setProfileSettingsOpen(false)}><Icon name="back" size={30} /></button>
                  <h1>Settings</h1>
                  <button type="button" className="profile-icon-btn" aria-label="My Payment" onClick={() => setSettingsSection('payment')}><Icon name="money" size={30} /></button>
                </div>
                <div className="settings-list">
                  {[
                    ['appearance', 'moon', 'Appearance & Display'],
                    ['account', 'user', 'Account'],
                    ['notification', 'bell', 'Notification'],
                    ['shipping', 'box', 'My Shipping'],
                    ['payment', 'card', 'My Payment'],
                    ['seller', 'tag', 'Seller'],
                    ['about', 'info', 'About'],
                    ['privacy', 'info', 'Privacy Policy'],
                    ['terms', 'info', 'Terms of Use'],
                    ['support', 'chat', 'Support'],
                    ['delete-account', 'user', 'Delete Account'],
                    ['copyright', 'info', 'Copyright & Takedown'],
                    ['whats-new', 'sparkles', "What's New"],
                    ['chat', 'chat', 'Chat'],
                    ['priority-chat', 'chat', 'Priority Chat', 'Soon'],
                    ['pro', 'gift', 'Pro', 'Soon'],
                    ['export', 'export', 'Export', 'Soon'],
                    ['iridesmint-pro', 'crown', 'IridesMint Pro', 'Soon'],
                    ...(isFounderAdminProfile(myProfile)
                      ? [['founder-admin', 'crown', 'Founder Admin', 'Founder']]
                      : []),
                  ].map(([key, icon, label, badge]) => (
                    <div key={key} className="settings-row-wrap">
                      <button type="button" className="settings-row" aria-expanded={key === 'chat' ? undefined : settingsSection === key}
                        onClick={() => key === 'chat' ? goTab('messages') : setSettingsSection(settingsSection === key ? null : key)}>
                        <span className="settings-row-icon"><Icon name={icon} size={29} /></span>
                        <span className="settings-row-label">{label}</span>
                        {key === 'chat' && unread > 0 && <span className="badge">{unread}</span>}
                        {badge && <span className="settings-soon">{badge}</span>}
                        <span className="profile-chevron" aria-hidden="true">›</span>
                      </button>
                      {settingsSection === key && key !== 'chat' && (
                        <div className="settings-panel settings-sheet" role="dialog" aria-label={label}>
                          <button type="button" className="settings-sheet-close" aria-label={`Close ${label}`} onClick={() => setSettingsSection(null)}>×</button>
                          {key === 'appearance' && (<>
                            <p>Black iridescent theme, profile accent, banner, bio, favorite and GOAT live in profile customization. Motion follows your device reduced-motion setting.</p>
                            <div className="settings-sub">
                              <h3>Identify sound</h3>
                              <p className="muted small">A chime plays when a card is identified — richer for higher-value cards. Your device silent switch and volume still apply.</p>
                              <div className="seg-toggle">
                                <button className={scanSoundOn ? 'active' : ''} onClick={() => { setScanSoundOn(true); setScanSoundEnabled(true) }}>On</button>
                                <button className={!scanSoundOn ? 'active' : ''} onClick={() => { setScanSoundOn(false); setScanSoundEnabled(false) }}>Off</button>
                              </div>
                            </div>
                            <button type="button" className="btn-primary" onClick={openProfileCustomize}>Open profile customization</button>
                          </>)}
                          {key === 'account' && (<>
                            <p>{myProfile?.username ? <>Username <b><HandleText username={myProfile.username} /></b></> : 'No username claimed yet.'} · {secureUser && !secureUser.is_anonymous ? `Account secured${secureUser.email ? ` with ${secureUser.email}` : ''}.` : 'Member account secured.'}</p>
                            {profileIncomplete && <button type="button" className="btn-primary" onClick={scrollToProfileSetup}>Finish setting up</button>}
                            <button type="button" className="btn-ghost member-settings-signout" onClick={handleSignOut}>Sign out</button>
                            <details className="panel profile-settings">
              <summary><b>Edit profile / Settings</b><span className="muted small">Display name, avatar, visibility, sign-in</span></summary>
                <div className="settings-sub">
              <h3>Display name</h3>
              <input className="search-input" placeholder="Display name" value={displayNameInput} onChange={(e) => setDisplayNameInput(e.target.value)} />
              <button className="btn-ghost" onClick={async () => {
                setProfileMsg('')
                try { const p = await updateProfile({ display_name: displayNameInput.trim() || null }); setMyProfile(p); setProfileMsg('Display name saved.') }
                catch (e) { setProfileMsg(`Could not save: ${e.message}`) }
              }}>Save display name</button>
              </div>
                <div className="settings-sub">
              <h3>Avatar</h3>
              <p className="muted small">Pick an IridesMint avatar or upload your own photo.</p>
              <div className="avatar-picker">
                {DEFAULT_AVATARS.map((a) => (
                  <button key={a} className={myProfile?.avatar_url === a ? 'avatar-opt selected' : 'avatar-opt'} onClick={async () => {
                    try { const p = await updateProfile({ avatar_url: a }); setMyProfile(p) }
                    catch (e) { setProfileMsg(`Could not save avatar: ${e.message}`) }
                  }} aria-label={`IridesMint avatar ${a}`}>
                    <img src={a} alt="" />
                  </button>
                ))}
              </div>
              <label className="btn-ghost avatar-upload">
                {avatarBusy ? 'Uploading…' : 'Upload your own photo'}
                <input type="file" accept="image/*" hidden disabled={avatarBusy} onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  setAvatarBusy(true); setProfileMsg('')
                  try { const url = await uploadAvatar(f); const p = await updateProfile({ avatar_url: url }); setMyProfile(p); setProfileMsg('Avatar uploaded.') }
                  catch (err) { setProfileMsg(`Upload failed: ${err.message}`) }
                  setAvatarBusy(false)
                }} />
              </label>
              {profileMsg && <p className={/could not|failed/i.test(profileMsg) ? 'err' : 'ok'}>{profileMsg}</p>}
              </div>
                <div className="settings-sub">
              <h3>Collection visibility</h3>
              <p className="muted small">Collections are public by default — anyone signed in to IridesMint can view your cards. Your purchase prices and private notes are never shown to anyone. Turn this off to keep your collection visible only to you.</p>
              <div className="seg-toggle">
                <button className={myProfile?.collection_public !== false ? 'active' : ''} onClick={async () => { try { const p = await updateProfile({ collection_public: true }); setMyProfile(p) } catch (e) { setProfileMsg(`Could not save: ${e.message}`) } }}>Public</button>
                <button className={myProfile?.collection_public === false ? 'active' : ''} onClick={async () => { try { const p = await updateProfile({ collection_public: false }); setMyProfile(p) } catch (e) { setProfileMsg(`Could not save: ${e.message}`) } }}>Private</button>
              </div>
              </div>
                <div className="settings-sub">
              <h3>Already have an account?</h3>
              <p className="muted small">Use a sign-in link or Google to switch to another secured IridesMint account on this device.</p>
              <input className="search-input" type="email" placeholder="you@example.com" aria-label="Sign-in email" value={signInEmail} onChange={(e) => setSignInEmail(e.target.value)} />
              <button className="btn-primary" onClick={async () => {
                setSignInMsg('')
                if (!/^\S+@\S+\.\S+$/.test(signInEmail.trim())) { setSignInMsg('Enter a valid email address.'); return }
                try { await signInWithEmailLink(signInEmail.trim()); setSignInMsg('Check your email — we sent a sign-in link. Click it to sign in on this device.') }
                catch (e) { setSignInMsg(e.message) }
              }}>Email me a sign-in link</button>
              {googleEnabled !== false && <button className="btn-ghost" onClick={async () => {
                setSignInMsg('')
                try {
                  const url = await signInWithGoogle()
                  if (url) window.location.href = url
                  else setSignInMsg('Google sign-in opened — follow the prompts to sign in.')
                } catch (e) {
                  if (e.message === 'google-not-enabled') setSignInMsg('Google sign-in isn’t available yet. Use email instead.')
                  else setSignInMsg(`Google sign-in failed: ${e.message}`)
                }
              }}>Sign in with Google</button>}
              {signInMsg && <p className={signInMsg.startsWith('Check your email') ? 'ok' : 'err'}>{signInMsg}</p>}
              </div>
            </details>
                          </>)}
                          {key === 'notification' && (<>
                            <p>Push notifications are not wired yet. These preferences are saved on this device only and do not send messages.</p>
                            {[['messages', 'Messages'], ['priceDrops', 'Wishlist price drops'], ['marketplace', 'Marketplace offers & deals']].map(([pref, label]) => (
                              <div key={pref} className="settings-toggle-row">
                                <span>{label}</span>
                                <button type="button" role="switch" aria-checked={!!notificationPrefs[pref]} aria-label={label}
                                  className={`ph-switch${notificationPrefs[pref] ? ' ph-on' : ''}`} onClick={() => toggleNotificationPref(pref)} />
                              </div>
                            ))}
                          </>)}
                          {key === 'shipping' && <p><b>Marketplace beta shipping:</b> sellers ship with tracking and enter it in Deals. No shipping address is collected in-app yet — arrange it in Messages, and never share more than the deal needs.</p>}
                          {key === 'payment' && <p><b>No IridesMint payment yet.</b> Marketplace beta deals arrange payment between buyer and seller; IridesMint charges no fees and never holds money. Never enter card details in chat.</p>}
                          {key === 'seller' && (<><p><b>Marketplace invite beta is live.</b> List from your collection, a scan, or manual lookup — exact variant, seller photos required.</p><button type="button" className="btn-primary" onClick={() => openMarketplace('sell')}>Sell a card</button></>)}
                          {key === 'about' && (<>
                            <p><b>IridesMint</b> — Point, shoot, slabracadabra. Version 1.0.0.</p>
                            <p>Scan photos are private to your account and are purged after 90 days, except photos of cards in your collection, kept while the card stays there. Purchase prices and private notes are never shown on public profiles.</p>
                          </>)}
                          {key === 'privacy' && <p>Read the <a href="/privacy">Privacy Policy</a>. Scan photos are private and purged after 90 days, except collection photos kept while the card stays in your collection.</p>}
                          {key === 'terms' && <p>Read the <a href="/terms">Terms of Use</a>. Season Zero is a beta; catalog and prices are still growing.</p>}
                          {key === 'support' && <p>Get help on the <a href="/support">Support page</a> or email support@iridesmint.com.</p>}
                          {key === 'delete-account' && <p>See <a href="/delete-account">Delete account</a> for how to permanently delete your account and personal data.</p>}
                          {key === 'copyright' && <p>See <a href="/copyright">Copyright &amp; Takedown</a>. IridesMint is unofficial and not endorsed by card rights holders.</p>}
                          {key === 'whats-new' && (
                            <ul className="settings-new-list">
                              <li>CollX-style profile and dedicated Settings view.</li>
                              <li>Season Zero packs, daily pack, scan streak and compact binder.</li>
                              <li>Founding OG and Beta insignia.</li>
                              <li>Marketplace invite beta: listings, offers, tracked deals, ratings.</li>
                              <li>Scanner auto-crop, rotation, OCR boost and “Did you mean?” candidates.</li>
                            </ul>
                          )}
                          {key === 'priority-chat' && <p><b>Coming soon.</b> Regular Chat is available now from the row above; priority support is not live yet.</p>}
                          {key === 'pro' && <p><b>Coming soon.</b> Pro rewards are not available yet and nothing can be purchased here.</p>}
                          {key === 'export' && <p><b>Coming soon.</b> Collection export is not available yet.</p>}
                          {key === 'iridesmint-pro' && <SubscriptionPlans />}
                          {key === 'founder-admin' && isFounderAdminProfile(myProfile) && <FounderAdmin />}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            ) : (<>
            <div className="profile-top-actions" aria-label="Profile actions">
              <button type="button" className="profile-icon-btn" aria-label={myProfile?.username ? 'Share profile with a collector' : 'Claim a username to share your profile'} onClick={shareMyProfile}><Icon name="userPlus" size={29} /></button>
              <button type="button" className="profile-icon-btn profile-gear-btn" aria-label="Settings" onClick={() => setProfileSettingsOpen(true)}><Icon name="gear" size={31} /></button>
              <button type="button" className="profile-icon-btn" aria-label={myProfile?.username ? 'Share profile' : 'Claim a username to share your profile'} onClick={shareMyProfile}><Icon name="share" size={29} /></button>
            </div>
            {profileShareMsg && <p className="ok profile-share-msg" role="status">{profileShareMsg}</p>}
            {/* Account setup first (Dec 19): claim + secure before stats/XP/showcase.
                Done users get a compact status, no nagging, no duplicate fields. */}
            {myProfile && secureUser && (!myProfile.username || secureUser.is_anonymous) && (
              <section id="profile-setup" className="panel profile-setup" aria-label="Finish setting up your account">
                <h2>Finish setting up</h2>
                <p className="muted small">Two quick steps so collectors can find you and you never lose your collection.</p>
                {myProfile.username
                  ? <p className="ok">✓ Username claimed — <b><HandleText username={myProfile.username} /></b></p>
                  : (<>
                <div className="settings-sub">
              <h3>1. Claim your username</h3>
                <>
                  <p className="muted small">Get a public profile collectors can visit and share.</p>
                  <input className="search-input" placeholder="3–20 letters, numbers or _" aria-label="Username" value={usernameInput} onChange={(e) => setUsernameInput(e.target.value)} />
                  <button className="btn-primary" onClick={async () => {
                    setUsernameMsg('')
                    const r = await claimUsername(usernameInput)
                    if (r.ok) { setMyProfile(r.profile); setUsernameMsg(`Username claimed — welcome to IridesMint, @${r.profile.username}.`); setUsernameInput('') }
                    else setUsernameMsg(r.error)
                  }}>Claim username</button>
                  {usernameMsg && <p className={usernameMsg.startsWith('Username claimed') ? 'ok' : 'err'}><IridescentMentions text={usernameMsg} /></p>}
                </>
              </div>
                    </>)}
                {!secureUser.is_anonymous
                  ? <p className="ok">✓ Account secured{secureUser.email ? ` with ${secureUser.email}` : ''}</p>
                  : (<>
                <div className="settings-sub">
              <h3>2. Secure your account</h3>
              <p className="muted small">Link email or Google so a new device never wipes your profile and collection.</p>
                <>
                  <input className="search-input" type="email" placeholder="you@example.com" value={secureEmail} onChange={(e) => setSecureEmail(e.target.value)} />
                  <button className="btn-primary" onClick={async () => {
                    setSecureMsg('')
                    if (!/^\S+@\S+\.\S+$/.test(secureEmail.trim())) { setSecureMsg('Enter a valid email address.'); return }
                    try { await secureWithEmail(secureEmail.trim()); setSecureMsg('Check your email — we sent a confirmation link. Click it to secure this account.') }
                    catch (e) { setSecureMsg(`Could not send the link: ${e.message}`) }
                  }}>Send secure link to my email</button>
                  {googleEnabled === false && <p className="muted small">Google sign-in isn’t available yet — use email instead.</p>}
                  {googleEnabled !== false && <button className="btn-ghost" onClick={async () => {
                    setSecureMsg('')
                    try {
                      const url = await linkWithGoogle()
                      if (url) window.location.href = url
                      else setSecureMsg('Google sign-in opened — follow the prompts to link your account.')
                    } catch (e) {
                      if (e.message === 'google-not-enabled') setSecureMsg('Google sign-in isn’t available yet. Use email instead.')
                      else setSecureMsg(`Google link failed: ${e.message}`)
                    }
                  }}>Continue with Google</button>}
                  {secureMsg && <p className={secureMsg.startsWith('Check your email') ? 'ok' : 'err'}>{secureMsg}</p>}
                </>
              </div>
                    </>)}
              </section>
            )}
            {myProfile?.username && secureUser && !secureUser.is_anonymous && (
              <p className="profile-setup-done muted small">✓ <b><HandleText username={myProfile.username} /></b> · account secured — share your profile: <span className="user-id">{`${window.location.origin}${window.location.pathname}#/u/${myProfile.username}`}</span></p>
            )}
            <FbHeader profile={myProfile} name={myProfile ? <PersonName profile={myProfile} showHandle={false} /> : 'Collector'}
              bio={profileCustom.bio} bannerId={profileCustom.banner} onEditCover={() => setCoverPickerOpen((v) => !v)}
              stats={[[collection ? profileItemCount.toLocaleString() : '…', 'Items'], [collection ? (profilePricedItems.length ? fmtPrice(profileCollectionValue) : '—') : '…', 'Value'], [Object.keys(ownedBySet).length, 'Sets'], [history?.length ?? '…', 'Scans']]}
              actions={<>
                <button type="button" className="btn-primary" onClick={openProfileCustomize}>Edit profile</button>
                <button type="button" className="btn-ghost" onClick={shareMyProfile}>Share</button>
                <button type="button" className="btn-ghost" onClick={() => goTab('scan')}>Scan</button>
              </>}>
              {!myProfile?.username && <p className="muted">No username claimed yet</p>}
              <p className="muted small">{secureUser && !secureUser.is_anonymous ? `Secured${secureUser.email ? ` · ${secureUser.email}` : ''}` : 'Signed in anonymously'}{myProfile?.created_at ? ` · Member since ${fmtDate(myProfile.created_at)}` : ''}</p>
                        </FbHeader>
            {coverPickerOpen && (
              <section className="fb-card fb-cover-picker" aria-label="Choose cover photo">
                <h2>Cover photo</h2>
                <p className="muted small">Pick an IridesMint cover made for you, or upload your own.</p>
                <div className="fb-cover-grid">
                  {COVER_DEFAULTS.map((c) => (
                    <button key={c.id} type="button" disabled={coverBusy}
                      className={myProfile?.cover_url === `cover:${c.id}` ? 'fb-cover-opt selected' : 'fb-cover-opt'}
                      aria-label={`Cover: ${c.name}`} aria-pressed={myProfile?.cover_url === `cover:${c.id}`}
                      onClick={async () => { setCoverBusy(true); try { const p = await updateProfile({ cover_url: `cover:${c.id}` }); setMyProfile(p); setProfileMsg('Cover saved.') } catch (e) { setProfileMsg(`Could not save cover: ${e.message}`) } setCoverBusy(false) }}>
                      <img src={c.url} alt="" /><span>{c.name}</span>
                    </button>
                  ))}
                </div>
                <label className="btn-ghost avatar-upload">
                  {coverBusy ? 'Uploading…' : 'Upload your own cover'}
                  <input type="file" accept="image/*" hidden disabled={coverBusy} onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = ''
                    if (!f) return
                    setCoverBusy(true)
                    try { const url = await uploadCover(f); const p = await updateProfile({ cover_url: url }); setMyProfile(p); setProfileMsg('Cover uploaded.') }
                    catch (err) { setProfileMsg(`Cover upload failed: ${err.message}`) }
                    setCoverBusy(false)
                  }} />
                </label>
                {myProfile?.cover_url && <button type="button" className="btn-ghost" disabled={coverBusy} onClick={async () => { const p = await updateProfile({ cover_url: null }); setMyProfile(p) }}>Remove cover</button>}
                {profileMsg && <p className={/could not|failed/i.test(profileMsg) ? 'err' : 'ok'}>{profileMsg}</p>}
              </section>
            )}
            {myProfile?.id && <UserRatings userId={myProfile.id} />}
            {myProfile?.id && <FollowSocial userId={myProfile.id} isOwn onOpenProfile={openProfile} onMessage={(p) => { goTab('messages'); setChatWith(p) }} />}
            {profileUnpricedCount > 0 && <p className="muted small profile-value-note">Value covers {profilePricedItems.length} priced item{profilePricedItems.length === 1 ? '' : 's'}; {profileUnpricedCount} unpriced item{profileUnpricedCount === 1 ? ' is' : 's are'} not counted.</p>}
            <section className="profile-collecting" aria-label="What I'm Collecting">
              <div className="profile-section-head">
                <h2>What I’m Collecting</h2>
                <button type="button" className="profile-edit-link" onClick={openProfileCustomize}>Edit</button>
              </div>
              <div className="profile-collecting-chips">
                {collectingChips.length > 0
                  ? collectingChips.map((chip) => <span key={chip} className="profile-collecting-chip" title={chip}>{chip}</span>)
                  : <button type="button" className="profile-collecting-chip profile-collecting-empty" onClick={openProfileCustomize}>Add your favorites</button>}
              </div>
            </section>
            {myProfile?.is_founder && <CardSightMeter />}
            <button type="button" className="profile-main-cta" onClick={() => profileIncomplete ? scrollToProfileSetup() : goTab('scan')}>
              <span className="profile-cta-icon"><Icon name={profileIncomplete ? 'userPlus' : 'scan'} size={27} /></span>
              <span>{profileIncomplete ? 'Finish setting up your account' : 'Scan a card'}</span>
              <span className="profile-chevron" aria-hidden="true">›</span>
            </button>
            <FbTabs value={profilePane} onChange={setProfilePane} options={[['posts', 'Posts'], ['collection', 'Collection'], ['wishlist', 'Wishlist'], ['about', 'About'], ['photos', 'Photos']]} />
            {profilePane === 'posts' && (<>
            <BetaExplorerCard uid={uid} />
            <FbIntro rows={[['🍃', profileCustom.bio || 'IridesMint collector'], ['⭐', profileCustom.favorite && `Favorite: ${profileCustom.favorite}`], ['🐐', profileCustom.goat && `GOAT: ${profileCustom.goat}`], ['📅', myProfile?.created_at && `Joined ${fmtDate(myProfile.created_at)}`]]} />
            {(history || []).slice(0, 5).map((h) => (
              <FbPost key={h.id} author={myProfile?.display_name || 'Collector'} authorProfile={myProfile} avatarUrl={myProfile?.avatar_url}
                when={fmtDate(h.created_at)}
                caption={h.card ? `Scanned #${h.card.card_number} ${h.card.subject_name || h.card.name}` : 'Scanned a card'}
                photo={h.photo_url ? <img className="fb-post-photo" src={h.photo_url} alt="" /> : null}
                footer={`${h.confidence != null ? `${Math.round(h.confidence * 100)}% match` : h.status}${h.ocr_verified ? ' · OCR ✓' : ''}`}
                onClick={h.card ? () => setDetail({ card: h.card }) : undefined} />
            ))}
            {history?.length === 0 && <p className="muted">No posts yet — scan a card and it shows up here.</p>}
            <nav className="profile-menu" aria-label="Profile menu">
              <button type="button" className="profile-menu-row" onClick={() => goTab('messages')}>
                <span className="profile-menu-icon"><Icon name="chat" size={27} /></span><span>Messages</span>
                {unread > 0 && <span className="badge">{unread}</span>}<span className="profile-chevron" aria-hidden="true">›</span>
              </button>
              {[
                ['money', 'money', 'My Money', 'deals'],
                ['listings', 'tag', 'My Listings', 'sell'],
                ['purchases', 'bag', 'My Purchases', 'deals'],
                ['sales', 'tag', 'My Sales', 'deals'],
                ['deals', 'cart', 'My Deals', 'offers'],
                ['buyers', 'users', 'My Buyers', 'offers'],
              ].map(([key, icon, label, pane]) => (
                <button key={key} type="button" className="profile-menu-row"
                  onClick={() => openMarketplace(pane)}>
                  <span className="profile-menu-icon"><Icon name={icon} size={27} /></span><span>{label}</span>
                  <span className="settings-soon">Beta</span>
                  <span className="profile-chevron" aria-hidden="true">›</span>
                </button>
              ))}
            </nav>
            </>)}
            {profilePane === 'collection' && (<>
              {!collection && <p className="muted">Loading…</p>}
              {collection?.length === 0 && <p className="muted"><b>{EMPTY_STATES.emptyCollection}</b> Scan your first card to begin.</p>}
              <div className="coll-grid">
                {(collection || []).slice(0, 60).map((it) => { const c = it.cards || {}; return (
                  <button key={it.id} className="coll-tile" onClick={() => openItem(it)}>
                    <span className="coll-img-wrap"><CardThumb cardId={it.card_id} className="coll-img" /></span>
                    <span className="coll-set">{c.set_name || ''}</span>
                    <span className="coll-name">#{c.card_number} {c.subject_name || c.name}{it.quantity > 1 ? ` ×${it.quantity}` : ''}</span>
                  </button>) })}
              </div>
              {collection?.length > 60 && <button type="button" className="btn-ghost" onClick={() => goTab('collection')}>See full collection</button>}
            </>)}
            {profilePane === 'wishlist' && (
              <FbIntro title="Wishlist" rows={[['🎯', EMPTY_STATES.noWatchlist], ['🃏', 'Wishlist missing cards from Set completion in Collection → Insights.']]} />
            )}
            {profilePane === 'about' && <><SeasonBadges /><ProfileHub collection={collection} refreshKey={collection?.length ?? 0} onDetail={(d) => setDetail(d)} onCustomizationChange={setProfileCustom} /></>}
            {profilePane === 'photos' && (<>
            <h2>Scan photos</h2>
            <div className="fb-photos">
              {(history || []).filter((h) => h.photo_url).slice(0, 60).map((h) => (
                <button key={h.id} onClick={() => h.card && setDetail({ card: h.card })} aria-label="Scan photo">
                  <img src={h.photo_url} alt="" />
                </button>))}
            </div>
            {history && !history.some((h) => h.photo_url) && <p className="muted">No scan photos yet.</p>}
            <h2>Recent scans</h2>
            {!history && <p className="muted">Loading…</p>}
            {history?.length === 0 && <p className="muted"><b>{EMPTY_STATES.noScans}</b></p>}
            {(showAllScans ? history : history?.slice(0, 5))?.map((h) => (
              <button key={h.id} className="result-row" onClick={() => h.card && setDetail({ card: h.card })}>
                {h.photo_url ? <img className="result-thumb" src={h.photo_url} alt="" /> : <span className="thumb-missing result-thumb">—</span>}
                <span>{h.card ? `#${h.card.card_number} ${h.card.subject_name || h.card.name}` : h.status === 'done' ? 'Identified (card unavailable)' : h.status}<br />
                  <span className="muted">{fmtDate(h.created_at)}{h.confidence != null ? ` · ${Math.round(h.confidence * 100)}%` : ''}{h.ocr_verified ? ' · OCR ✓' : ''}</span></span>
                <span>›</span>
              </button>
            ))}
            {history?.length > 5 && (
              <button className="btn-ghost" aria-expanded={showAllScans} onClick={() => setShowAllScans((v) => !v)}>
                {showAllScans ? 'Show fewer scans' : `Show all ${history.length} scans`}
              </button>
            )}
            </>)}
            </>)}
          </div>
        )}
      </main>

      {!(tab === 'messages' && chatWith && !viewUser) && <nav className="bottom-nav" aria-label="Main">
        <button className={!viewUser && tab === 'home' ? 'active' : ''} aria-current={!viewUser && tab === 'home' ? 'page' : undefined} onClick={() => goTab('home')}><Icon name="home" size={22} /><span>Home</span></button>
        <button className={!viewUser && tab === 'explore' ? 'active' : ''} aria-current={!viewUser && tab === 'explore' ? 'page' : undefined} onClick={() => goTab('explore')}><Icon name="search" size={22} /><span>Explore</span></button>
        <button className={!viewUser && tab === 'marketplace' ? 'active' : ''} aria-current={!viewUser && tab === 'marketplace' ? 'page' : undefined} onClick={() => openMarketplace('browse')}><Icon name="bag" size={22} /><span>Marketplace</span></button>
        <button className={'scan-fab' + (!viewUser && tab === 'scan' ? ' active' : '')} aria-current={!viewUser && tab === 'scan' ? 'page' : undefined} onClick={() => goTab('scan')} aria-label="Scan"><Icon name="scan" size={28} /><span>Scan</span></button>
        <button className={!viewUser && tab === 'collection' ? 'active' : ''} aria-current={!viewUser && tab === 'collection' ? 'page' : undefined} onClick={() => { goTab('collection'); setCollFolder(null) }}><Icon name="cards" size={22} /><span>Collection</span></button>
        <button className={(!viewUser && tab === 'messages' ? 'active ' : '') + 'has-badge'} aria-current={!viewUser && tab === 'messages' ? 'page' : undefined} aria-label={unread ? `Messages, ${unread} unread` : 'Messages'} onClick={() => goTab('messages')}><Icon name="chat" size={22} /><span>Messages</span>{unread > 0 && <span className="badge nav-badge">{unread > 99 ? '99+' : unread}</span>}</button>
        <button className={!viewUser && tab === 'profile' ? 'active' : ''} aria-current={!viewUser && tab === 'profile' ? 'page' : undefined} onClick={() => goTab('profile')}><Icon name="user" size={22} /><span>Profile</span></button>
      </nav>}
    </div>
  )
}
