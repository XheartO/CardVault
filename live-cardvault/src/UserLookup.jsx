import { useEffect, useRef, useState } from 'react'
import { searchProfiles, listPublicCollectors, fmtDate } from './supabase'
import { normalizeUserQuery, profileBadges, followerLabel } from './userLookup.js'
import { HandleText, PersonName } from './HandleText.jsx'

/** Look up other IridesMint accounts by username/display name.
 * Only claimed profiles (username set) are returned by the data layer;
 * no email or private fields are ever requested or shown. Tapping a
 * result opens the public Facebook-style profile (follow/message/
 * listings live there). */
export default function UserLookup({ onOpenProfile }) {
  const [dir, setDir] = useState(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [err, setErr] = useState('')
  const seq = useRef(0)

  useEffect(() => {
    let live = true
    listPublicCollectors(50)
      .then((rows) => { if (live) setDir(rows) })
      .catch(() => { if (live) { setDir([]); setErr('Could not load collectors. Try again.') } })
    return () => { live = false }
  }, [])

  useEffect(() => {
    const query = normalizeUserQuery(q)
    if (query.length < 2) { setResults(null); setSearching(false); return undefined }
    const mine = ++seq.current
    setSearching(true); setErr('')
    const t = setTimeout(() => {
      searchProfiles(query)
        .then((rows) => { if (seq.current === mine) setResults(rows) })
        .catch(() => { if (seq.current === mine) { setResults([]); setErr('Search failed. Check your connection and try again.') } })
        .finally(() => { if (seq.current === mine) setSearching(false) })
    }, 250)
    return () => clearTimeout(t)
  }, [q])

  const list = results ?? dir
  const searchingNow = searching || (normalizeUserQuery(q).length >= 2 && results === null)
  return (
    <div className="user-lookup">
      <input
        className="search-input round" type="search" autoComplete="off"
        placeholder="🔍 Search people by username or name"
        aria-label="Search people by username or name"
        value={q} onChange={(e) => setQ(e.target.value)}
      />
      {q && normalizeUserQuery(q).length < 2 && (
        <p className="muted small">Type at least 2 characters to search.</p>
      )}
      {searchingNow && <p className="muted" role="status">Searching people…</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {!searchingNow && list === null && <p className="muted" role="status">Loading collectors…</p>}
      {!searchingNow && list?.length === 0 && (
        <p className="muted">
          {results
            ? `No collectors match “${normalizeUserQuery(q)}”. Check the spelling or try their display name.`
            : 'No claimed collector profiles yet.'}
        </p>
      )}
      {list?.length > 0 && (
        <div className="results" aria-label={results ? 'People search results' : 'Collectors directory'}>
          {list.map((p) => (
            <button key={p.id} type="button" className="result-row user-lookup-row"
              onClick={() => onOpenProfile?.(p.username)}
              aria-label={`View profile of ${p.display_name || `@${p.username}`}`}>
              {p.avatar_url
                ? <img className="avatar avatar-sm" src={p.avatar_url} alt="" />
                : <span className="avatar avatar-sm avatar-ph">{(p.display_name || p.username || '?').slice(0, 1).toUpperCase()}</span>}
              <span className="user-lookup-text">
                <b><PersonName profile={p} showHandle={false} /></b>
                <span className="muted small">
                  <HandleText username={p.username} /> · {followerLabel(p.followers_count)}
                  {p.following_count != null ? ` · ${Number(p.following_count).toLocaleString()} following` : ''}
                  {' · '}since {fmtDate(p.created_at)}
                </span>
                {profileBadges(p).length > 0 && (
                  <span className="user-lookup-badges">
                    {profileBadges(p).map((b) => <span key={b} className="user-lookup-badge">{b}</span>)}
                  </span>
                )}
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}
      <p className="muted small">Only claimed profiles are listed. Emails, purchase prices, and private notes are never shown.</p>
    </div>
  )
}
