import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { PersonName } from './HandleText.jsx'
import {
  getRecentMessages, getThread, sendMessage, markThreadRead, getProfilesByIds,
  getMyProfile, isBlocked, setBlocked, reportMessage, messageError,
} from './supabase'

const nameOf = (p) => p?.display_name || (p?.username ? `@${p.username}` : 'Collector')

const when = (iso) => {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function Avatar({ profile }) {
  return profile?.avatar_url
    ? <img className="avatar avatar-sm" src={profile.avatar_url} alt="" />
    : <span className="avatar avatar-sm avatar-ph">{nameOf(profile).replace('@', '').slice(0, 1).toUpperCase()}</span>
}

/** Run fn now and every ms while the page is visible, never overlapping. */
function usePoll(fn, ms, key) {
  useEffect(() => {
    let live = true
    let timer
    const tick = async () => {
      if (!document.hidden) await fn(() => live)
      if (live) timer = setTimeout(tick, ms)
    }
    tick()
    return () => { live = false; clearTimeout(timer) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
}

function Inbox({ uid, onOpenChat, onFindCollectors, onGoProfile }) {
  const [rows, setRows] = useState(null)
  const [mine, setMine] = useState(undefined)
  const [err, setErr] = useState('')
  const people = useRef({})

  usePoll(async (live) => {
    try {
      const [messages, profile] = await Promise.all([getRecentMessages(), getMyProfile()])
      const latest = new Map()
      for (const m of messages) {
        const other = m.sender_id === uid ? m.recipient_id : m.sender_id
        if (!latest.has(other)) latest.set(other, { other, last: m, unread: 0 })
        if (m.recipient_id === uid && !m.read_at) latest.get(other).unread += 1
      }
      const missing = [...latest.keys()].filter((id) => !people.current[id])
      for (const p of await getProfilesByIds(missing)) people.current[p.id] = p
      if (live()) { setRows([...latest.values()]); setMine(profile); setErr('') }
    } catch (e) { if (live()) setErr(messageError(e)) }
  }, 10000, uid)

  return (
    <div className="messages-inbox">
      <div className="messages-head"><h1>Messages</h1><span className="muted small">Collectors</span></div>
      {err && <p className="err">{err}</p>}
      {mine !== undefined && !mine?.username && (
        <div className="panel">
          <p>Claim a username before you can send or receive messages.</p>
          <button className="btn-primary" onClick={onGoProfile}>Choose a username</button>
        </div>
      )}
      {!rows && !err && <p className="muted">Loading messages…</p>}
      {rows?.length === 0 && mine?.username && (
        <div className="panel">
          <p>No messages yet. Open a collector&apos;s profile and tap Message.</p>
          <button className="btn-primary" onClick={onFindCollectors}>Find collectors</button>
        </div>
      )}
      <div className="results">
        {rows?.map(({ other, last, unread }) => {
          const p = people.current[other]
          return (
            <button key={other} className="result-row" onClick={() => onOpenChat(p || { id: other })}>
              <Avatar profile={p} />
              <span className="thread-text">
                <b><PersonName profile={p} /></b>
                <span className={unread ? 'thread-last unread' : 'thread-last'}>{last.sender_id === uid ? 'You: ' : ''}{last.body}</span>
              </span>
              <span className="thread-meta">
                <span className="muted small">{when(last.created_at)}</span>
                {unread > 0 && <span className="badge" aria-label={`${unread} unread`}>{unread}</span>}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Chat({ uid, other, onBack, onOpenProfile }) {
  const [messages, setMessages] = useState(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [blocked, setBlockedState] = useState(false)
  const [reporting, setReporting] = useState(null) // message id awaiting confirm
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [reload, setReload] = useState(0)
  const bottom = useRef(null)

  useEffect(() => { isBlocked(other.id).then(setBlockedState).catch(() => {}) }, [other.id])

  usePoll(async (live) => {
    try {
      const rows = await getThread(other.id)
      if (!live()) return
      setMessages(rows)
      setErr((e) => (e.startsWith('Could not load') ? '' : e))
      if (rows.some((m) => m.recipient_id === uid && !m.read_at)) await markThreadRead(other.id)
    } catch { if (live()) setErr('Could not load messages. Retrying…') }
  }, 4000, `${other.id}:${reload}`)

  const lastId = messages?.[messages.length - 1]?.id
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [lastId])

  async function send(e) {
    e.preventDefault()
    if (!draft.trim() || sending) return
    setSending(true); setErr('')
    try {
      await sendMessage(other.id, draft)
      setDraft('') // only cleared once it is really sent
      setReload((n) => n + 1)
    } catch (error) { setErr(messageError(error)) }
    setSending(false)
  }

  async function toggleBlock() {
    setErr('')
    try {
      await setBlocked(other.id, !blocked)
      setBlockedState(!blocked)
      setNote(blocked ? 'Unblocked.' : 'Blocked. Neither of you can send messages to the other.')
    } catch (e) { setErr(messageError(e)) }
  }

  async function report(id) {
    setErr('')
    try { await reportMessage(id); setNote('Reported. You can also block this collector.') }
    catch (e) { setErr(messageError(e)) }
    setReporting(null)
  }

  return (
    <div className="chat">
      <header className="chat-head">
        <button className="chat-icon" onClick={onBack} aria-label="Back to messages"><Icon name="back" /></button>
        <button className="chat-who" disabled={!other.username} onClick={() => onOpenProfile(other.username)}>
          <Avatar profile={other} /><b><PersonName profile={other} /></b>
        </button>
        <button className="view-all" onClick={toggleBlock}>{blocked ? 'Unblock' : 'Block'}</button>
      </header>

      <div className="chat-log">
        {!messages && !err && <p className="muted">Loading…</p>}
        {messages?.length === 0 && <p className="muted">Say hello to <PersonName profile={other} />.</p>}
        {messages?.map((m) => {
          const own = m.sender_id === uid
          return (
            <div key={m.id} className={own ? 'bubble-row own' : 'bubble-row'}>
              <div className="bubble">{m.body}</div>
              <div className="bubble-meta">
                {when(m.created_at)}
                {!own && (reporting === m.id
                  ? <><button onClick={() => report(m.id)}>Confirm report</button><button onClick={() => setReporting(null)}>Cancel</button></>
                  : <button onClick={() => setReporting(m.id)}>Report</button>)}
              </div>
            </div>
          )
        })}
        {note && <p className="muted small" role="status">{note}</p>}
        <div ref={bottom} />
      </div>

      <form className="composer" onSubmit={send}>
        {err && <p className="err small" role="alert">{err}</p>}
        <div className="composer-row">
          <input value={draft} maxLength={2000} disabled={blocked} placeholder={blocked ? 'Unblock to send a message' : 'Message'} aria-label="Message" onChange={(e) => setDraft(e.target.value)} />
          <button className="btn-primary" disabled={blocked || sending || !draft.trim()}>{sending ? 'Sending…' : 'Send'}</button>
        </div>
      </form>
    </div>
  )
}

export default function MessagesView({ uid, chatWith, onOpenChat, onCloseChat, onOpenProfile, onFindCollectors, onGoProfile }) {
  if (!uid) return <p className="muted">Signing in…</p>
  return chatWith
    ? <Chat key={chatWith.id} uid={uid} other={chatWith} onBack={onCloseChat} onOpenProfile={onOpenProfile} />
    : <Inbox uid={uid} onOpenChat={onOpenChat} onFindCollectors={onFindCollectors} onGoProfile={onGoProfile} />
}
