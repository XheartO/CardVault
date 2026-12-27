import { useEffect, useState } from 'react'
import { getFollowState, followUser, unfollowUser, getFollowList } from './supabase'
import { normalizeFollowState, followButtonLabel, emptyFollowListText } from './follows.js'
import { HandleText, PersonName } from './HandleText.jsx'

const nameOf = (p) => p?.display_name || (p?.username ? `@${p.username}` : 'Collector')

function PersonRow({ person, onOpenProfile, onMessage }) {
  return (
    <div className="follow-person">
      <button type="button" className="follow-person-main"
        onClick={() => person.username && onOpenProfile?.(person.username)}>
        {person.avatar_url
          ? <img className="avatar avatar-sm" src={person.avatar_url} alt="" />
          : <span className="avatar avatar-sm avatar-ph">{nameOf(person).replace('@', '').slice(0, 1).toUpperCase()}</span>}
        <span className="follow-person-text">
          <b><PersonName profile={person} showHandle={false} /></b>
          <span className="muted small"><HandleText username={person.username} />{person.is_founder ? ' · Founder' : ''}</span>
        </span>
      </button>
      {!person.is_self && onMessage && (
        <button type="button" className="follow-message-btn"
          onClick={() => onMessage(person)}>Message</button>
      )}
    </div>
  )
}

/** Follow button + followers/following counts and lists for an account.
 * Counts come from get_follow_state (real DB counts, never invented);
 * lists expand inline with honest empty states. Message opens the
 * existing Messages thread with that collector. */
export default function FollowSocial({ userId, isOwn = false, onOpenProfile, onMessage }) {
  const [state, setState] = useState(null)
  const [openList, setOpenList] = useState(null) // followers | following
  const [people, setPeople] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!userId) return undefined
    let live = true
    setState(null); setOpenList(null); setPeople(null); setErr('')
    getFollowState(userId)
      .then((r) => { if (live) setState(normalizeFollowState(r)) })
      .catch(() => { if (live) setState(normalizeFollowState(null)) })
    return () => { live = false }
  }, [userId])

  async function toggleFollow() {
    if (!state || busy) return
    setBusy(true); setErr('')
    try {
      const next = state.isFollowing
        ? await unfollowUser(userId)
        : await followUser(userId)
      setState(normalizeFollowState(next))
      if (openList) loadList(openList)
    } catch (e) {
      const m = String(e?.message || '')
      setErr(/cannot follow|claim a username|not found/i.test(m)
        ? m.replace(/^.*?"message":"([^"]+)".*$/, '$1')
        : 'Could not update follow. Try again.')
    }
    setBusy(false)
  }

  async function loadList(kind) {
    setPeople(null)
    try { setPeople(await getFollowList(userId, kind)) }
    catch { setPeople([]) }
  }

  function toggleList(kind) {
    if (openList === kind) { setOpenList(null); setPeople(null); return }
    setOpenList(kind)
    loadList(kind)
  }

  if (!state) return null
  const self = isOwn || state.isSelf
  return (
    <section className="follow-social" aria-label="Followers and following">
      <div className="follow-counts">
        <button type="button" className="follow-count" aria-expanded={openList === 'followers'}
          onClick={() => toggleList('followers')}>
          <b>{state.followersCount.toLocaleString()}</b><span>Followers</span>
        </button>
        <button type="button" className="follow-count" aria-expanded={openList === 'following'}
          onClick={() => toggleList('following')}>
          <b>{state.followingCount.toLocaleString()}</b><span>Following</span>
        </button>
        {!self && (
          <button type="button" disabled={busy} aria-pressed={state.isFollowing}
            className={state.isFollowing ? 'follow-btn on' : 'follow-btn'}
            onClick={toggleFollow}>
            {followButtonLabel(state, busy)}
          </button>
        )}
      </div>
      {!self && state.followsYou && <p className="muted small follow-follows-you">Follows you</p>}
      {err && <p className="err small" role="alert">{err}</p>}
      {openList && (
        <div className="follow-list" aria-label={openList === 'followers' ? 'Followers list' : 'Following list'}>
          {!people && <p className="muted small">Loading…</p>}
          {people?.length === 0 && (
            <p className="muted small">{emptyFollowListText(openList, self)}</p>
          )}
          {people?.map((p) => (
            <PersonRow key={p.id} person={p} onOpenProfile={onOpenProfile} onMessage={onMessage} />
          ))}
        </div>
      )}
    </section>
  )
}
