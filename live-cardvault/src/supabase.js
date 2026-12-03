// Supabase data layer for CardVault standalone.
// Data flow mirrors ~/workspace/cardvault/worker/verify_scope_fix.py exactly:
// anonymous signup -> storage upload -> signed URL -> scan_sessions insert ->
// poll until the worker fills in candidates / OCR. All reads via PostgREST
// with the anon key + the user's JWT. No data is ever invented here.

export const BASE = import.meta.env.VITE_SUPABASE_URL
export const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY
export const IMG_BASE = `${BASE}/storage/v1/object/public/card-images`

const SESSION_KEY = 'cardvault_session'

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') } catch { return null }
}
function storeSession(s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)) }

function sessionFromAuth(auth) {
  return {
    access_token: auth.access_token,
    refresh_token: auth.refresh_token,
    user_id: auth.user.id,
    expires_at: Date.now() + (auth.expires_in || 3600) * 1000,
  }
}

async function authFetch(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`Auth ${res.status}: ${JSON.stringify(data)}`)
  return data
}

/** Anonymous sign-in (POST /auth/v1/signup with {}), refreshed when expired. */
export async function ensureAuth() {
  let s = loadSession()
  if (s && s.expires_at > Date.now() + 60_000) return s
  if (s?.refresh_token) {
    try {
      const auth = await authFetch('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token })
      s = sessionFromAuth(auth)
      storeSession(s)
      return s
    } catch { /* fall through to fresh signup */ }
  }
  const auth = await authFetch('/auth/v1/signup', {})
  s = sessionFromAuth(auth)
  storeSession(s)
  return s
}

export function currentUserId() { return loadSession()?.user_id || null }

/** Generic PostgREST call. opts: { method, body, prefer, count } */
export async function api(path, opts = {}) {
  const s = await ensureAuth()
  const headers = { apikey: ANON, Authorization: `Bearer ${s.access_token}` }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.prefer) headers.Prefer = opts.prefer
  const res = await fetch(`${BASE}/rest/v1${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!res.ok) throw new Error(`Supabase ${res.status} on ${path.split('?')[0]}: ${text.slice(0, 200)}`)
  const count = res.headers.get('content-range')?.split('/')[1]
  return { data, count: count ? Number(count) : null }
}

// ---- Catalog ----

export async function getSets() {
  const { data } = await api('/sets?select=*&order=season_start_year.asc.nullsfirst&order=name.asc')
  return data || []
}

export async function countCardsInSet(setId) {
  const { count } = await api(`/cards?select=id&set_id=eq.${setId}&limit=1`, { prefer: 'count=exact' })
  return count ?? 0
}

export async function getCardsForSet(setId) {
  const { data } = await api(`/cards?select=*&set_id=eq.${setId}&limit=2000`)
  return data || []
}

/** Cards by a list of ids (PostgREST in-list). */
export async function getCardsByIds(ids) {
  if (!ids.length) return []
  const { data } = await api(`/cards?select=*&id=in.(${ids.join(',')})&limit=${ids.length}`)
  return data || []
}

/** First card ids of a set (for a representative image lookup). */
export async function getCardIdsForSet(setId, limit = 24) {
  const { data } = await api(`/cards?select=id&set_id=eq.${setId}&order=card_number.asc&limit=${limit}`)
  return (data || []).map((r) => r.id)
}

/** Rookie cards, paginated. */
export async function getRookieCards(limit = 60, offset = 0) {
  const { data } = await api(`/cards?select=*&is_rookie=eq.true&limit=${limit}&offset=${offset}`)
  return data || []
}

/** Card ids with a recorded sale at a given grade (one observation row per
 * sale, so callers must dedupe). Paginated by observation, newest first. */
export async function getCardIdsByGrade(gradeCompany, grade, limit = 1000, offset = 0) {
  const { data } = await api(
    `/price_observations?select=card_id&grade_company=eq.${gradeCompany}&grade=eq.${encodeURIComponent(grade)}&order=observed_at.desc&limit=${limit}&offset=${offset}`,
  )
  return (data || []).map((r) => r.card_id)
}

/** First front image among a list of card ids (one call). */
export async function getFirstImageForCardIds(ids) {
  if (!ids.length) return null
  const { data } = await api(
    `/card_images?select=storage_path,card_id&card_id=in.(${ids.join(',')})&side=eq.front&limit=1`,
  )
  return data?.[0] || null
}

export async function getCardById(cardId) {
  const { data } = await api(`/cards?select=*&id=eq.${cardId}&limit=1`)
  return data?.[0] || null
}

export async function getSetById(setId) {
  const { data } = await api(`/sets?select=*&id=eq.${setId}&limit=1`)
  return data?.[0] || null
}

export async function getCardImage(cardId) {
  const { data } = await api(`/card_images?select=storage_path,side,source&card_id=eq.${cardId}&side=eq.front&limit=1`)
  return data?.[0] || null
}

export function imageUrl(storagePath) {
  if (!storagePath) return null
  // Some early rows stored the full public URL as storage_path; use those
  // as-is instead of prepending IMG_BASE a second time (which broke the
  // image, e.g. the 1986-87 Fleer MJ rookie).
  if (storagePath.startsWith('http://') || storagePath.startsWith('https://')) return storagePath
  return `${IMG_BASE}/${storagePath}`
}

// Set display name: season + manufacturer + name, dropping a part whose
// text is already contained in a longer part (e.g. manufacturer "Fleer"
// inside name "Fleer Basketball" rendered "1986-87 Fleer Fleer Basketball").
export function displaySetName(set) {
  if (!set) return ''
  const parts = [set.season, set.manufacturer, set.name].filter(Boolean)
  const seen = new Set()
  const uniq = parts.filter((p) => {
    const k = String(p).toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return uniq
    .filter((p) => !uniq.some((q) => q.length > p.length && String(q).toLowerCase().includes(String(p).toLowerCase())))
    .join(' ')
}

/** Identify by set+number (exact, confidence 1.0) or by player name (fuzzy). */
export async function identifyCard({ setId, cardNumber, player }) {
  const body = {}
  if (setId) body.p_set_id = setId
  if (cardNumber) body.p_card_number = String(cardNumber)
  if (player) body.p_player = player
  const { data } = await api('/rpc/identify_card', { method: 'POST', body })
  return data || []
}

/** Find one card by set lookup (manufacturer + season year) and card number. */
export async function findCard(manufacturer, seasonYear, cardNumber) {
  const sets = await getSets()
  const set = sets.find((x) => x.manufacturer === manufacturer && x.season_start_year === seasonYear)
  if (!set) return null
  const rows = await identifyCard({ setId: set.id, cardNumber })
  return rows[0] || null
}

// ---- Prices (never invented: only rows from price_observations) ----

export async function getLatestPrice(cardId) {
  const { data } = await api(
    `/price_observations?select=sale_price,currency,grade_company,grade,source,observed_at&card_id=eq.${cardId}&order=observed_at.desc&limit=1`,
  )
  return data?.[0] || null
}

export async function getSales(cardId, limit = 25) {
  const { data } = await api(
    `/price_observations?select=sale_price,currency,grade_company,grade,source,observed_at&card_id=eq.${cardId}&order=observed_at.desc&limit=${limit}`,
  )
  return data || []
}

export async function getLatestPrices(cardIds) {
  const out = {}
  await Promise.all(cardIds.map(async (id) => { out[id] = await getLatestPrice(id) }))
  return out
}

// ---- Collection ----

export async function getCollection() {
  const s = await ensureAuth()
  const { data } = await api(
    `/collection_items?select=*,cards(*)&user_id=eq.${s.user_id}&order=created_at.desc`,
  )
  return data || []
}

export async function saveToCollection({ cardId, holder, gradeCompany, grade, cert, condition, purchasePrice, notes }) {
  const s = await ensureAuth()
  const body = {
    user_id: s.user_id,
    card_id: cardId,
    quantity: 1,
    grade_company: gradeCompany || null,
    grade: grade || null,
    certification_number: cert || null,
    condition: condition || null,
    purchase_price: purchasePrice ? Number(purchasePrice) : null,
    notes: notes || null,
  }
  // Holder has no dedicated column in the documented schema; the v4 app
  // kept it in a metadata object. If that column does not exist, retry
  // without it and keep the holder in the notes so nothing is lost.
  try {
    if (holder) body.metadata = { holder }
    const { data } = await api('/collection_items', { method: 'POST', body, prefer: 'return=representation' })
    return data?.[0] || null
  } catch (e) {
    if (!holder || !/metadata/i.test(e.message)) throw e
    delete body.metadata
    body.notes = `Holder: ${holder}${body.notes ? ` — ${body.notes}` : ''}`
    const { data } = await api('/collection_items', { method: 'POST', body, prefer: 'return=representation' })
    return data?.[0] || null
  }
}

// ---- Scan flow ----

function uniqueName() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`
}

export async function uploadScanPhoto(blob) {
  const s = await ensureAuth()
  const filename = uniqueName()
  const path = `${s.user_id}/${filename}`
  const up = await fetch(`${BASE}/storage/v1/object/card-scans/${path}`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'image/jpeg' },
    body: blob,
  })
  if (!up.ok) throw new Error(`Photo upload failed (${up.status})`)
  const signRes = await fetch(`${BASE}/storage/v1/object/sign/card-scans/${path}`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 3600 }),
  })
  const signed = await signRes.json()
  if (!signRes.ok) throw new Error(`Signing photo failed (${signRes.status})`)
  return `${BASE}/storage/v1${signed.signedURL}`
}

export async function createScanSession(photoUrl) {
  const s = await ensureAuth()
  const { data } = await api('/scan_sessions', {
    method: 'POST',
    body: { user_id: s.user_id, status: 'pending', photo_url: photoUrl },
    prefer: 'return=representation',
  })
  if (data?.[0]?.id) return data[0].id
  const { data: rows } = await api(`/scan_sessions?user_id=eq.${s.user_id}&order=created_at.desc&limit=1`)
  if (!rows?.[0]?.id) throw new Error('Could not create scan session')
  return rows[0].id
}

export async function insertScanImage(sessionId, storagePath) {
  const s = await ensureAuth()
  await api('/scan_images', {
    method: 'POST',
    body: { session_id: sessionId, user_id: s.user_id, side: 'front', storage_path: storagePath },
  })
}

export async function getScanSession(sessionId) {
  const { data } = await api(
    `/scan_sessions?id=eq.${sessionId}&select=id,status,identified_card_id,confidence,candidates,ocr_text,ocr_verified,photo_url`,
  )
  return data?.[0] || null
}

/** Poll every 3s until done/failed (timeout ~180s). Returns the final row. */
export async function pollScanSession(sessionId, onTick) {
  const deadline = Date.now() + 180_000
  for (;;) {
    const row = await getScanSession(sessionId)
    if (onTick) onTick(row)
    if (!row) throw new Error('Scan session not found')
    if (row.status === 'done' || row.status === 'failed') return row
    if (Date.now() > deadline) throw new Error('Scan timed out — the worker did not finish in 3 minutes')
    await new Promise((r) => setTimeout(r, 3000))
  }
}

export async function getScanHistory(limit = 25) {
  const s = await ensureAuth()
  const { data } = await api(
    `/scan_sessions?select=id,status,identified_card_id,confidence,ocr_verified,photo_url,created_at&user_id=eq.${s.user_id}&order=created_at.desc&limit=${limit}`,
  )
  return data || []
}

/** Downscale an image blob/file to a JPEG, max dimension ~1600px. */
export function downscaleImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const max = 1600
      const scale = Math.min(1, max / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode photo'))), 'image/jpeg', 0.88)
    }
    img.onerror = () => reject(new Error('Could not read that photo'))
    img.src = url
  })
}

export const fmtPrice = (n) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(n))

export const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Natural card-number sort: numeric when possible, lexical otherwise. */
export function cardNumberSort(a, b) {
  const na = Number(a), nb = Number(b)
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
  return String(a).localeCompare(String(b), undefined, { numeric: true })
}
