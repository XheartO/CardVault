// Recent scans (this device, per account). Local only — honest label in UI.
export const HISTORY_MAX = 5
const keyFor = (scope) => `iridesmint_scan_history${scope ? `:${scope}` : ''}`
const defaultStorage = () => { try { return globalThis.localStorage } catch { return null } }

export function normalizeEntry(e, now = Date.now()) {
  if (!e || e.cardId == null || String(e.cardId).trim() === '') return null
  const clip = (v, n) => String(v ?? '').trim().slice(0, n)
  return {
    cardId: String(e.cardId),
    name: clip(e.name, 80) || 'Card',
    number: clip(e.number, 20),
    setName: clip(e.setName, 80),
    at: Number.isFinite(Number(e.at)) ? Number(e.at) : now,
  }
}

export function getScanHistory(scope, storage = defaultStorage()) {
  try {
    const raw = JSON.parse(storage?.getItem(keyFor(scope)) || '[]')
    return (Array.isArray(raw) ? raw : []).map((e) => normalizeEntry(e)).filter(Boolean).slice(0, HISTORY_MAX)
  } catch { return [] }
}

/** Newest first, one row per card, capped. Returns the new list. */
export function addScanHistory(scope, entry, storage = defaultStorage(), now = Date.now()) {
  const e = normalizeEntry({ at: now, ...entry }, now)
  if (!e) return getScanHistory(scope, storage)
  const next = [e, ...getScanHistory(scope, storage).filter((x) => x.cardId !== e.cardId)].slice(0, HISTORY_MAX)
  try { storage?.setItem(keyFor(scope), JSON.stringify(next)) } catch { /* private mode: skip */ }
  return next
}

export function clearScanHistory(scope, storage = defaultStorage()) {
  try { storage?.removeItem(keyFor(scope)) } catch { /* ignore */ }
}

export function timeAgo(at, now = Date.now()) {
  const mins = Math.max(0, Math.floor((now - Number(at)) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return days < 30 ? `${days}d ago` : 'a while ago'
}
