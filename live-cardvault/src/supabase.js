// Supabase data layer for IridesMint standalone.
// Member-only: an existing session is restored/refreshed, but a new
// anonymous guest account is never auto-created. Existing guest sessions
// remain available only for the secure/upgrade path. All reads via
// PostgREST with the anon key + the user's JWT. No data is invented here.

import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { parseAuthRedirect, parseNativeAuthUrl, authRedirectUrl, stripAuthParams, shouldAdoptAuthSession } from './authRedirect.js'
import { sanitizeSearchTerm, mergeSearchResults } from './features/dec18/dec18.js'
import { normalizeUserQuery, rankProfiles } from './userLookup.js'
import { canDisplayImage, effectiveRights } from './rights.js'
import { LOAD_SEED, heroOffset, pickHero, rotatedPatterns, SPORT_SLUGS } from './categoryHeroes.js'

export const BASE = import.meta.env.VITE_SUPABASE_URL
export const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY
export const IMG_BASE = `${BASE}/storage/v1/object/public/card-images`

const SESSION_KEY = 'cardvault_session'

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') } catch { return null }
}
function storeSession(s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)) }
function clearStoredSession() {
  try { localStorage.removeItem(SESSION_KEY) } catch { /* private mode */ }
  setsCache = null
}

function sessionFromAuth(auth) {
  return {
    access_token: auth.access_token,
    refresh_token: auth.refresh_token,
    user_id: auth.user.id,
    expires_at: Date.now() + (auth.expires_in || 3600) * 1000,
  }
}

// Every network call gets a hard timeout (Dec 29, 2026 hotfix):
// a saturated database must surface an error/retry, never an
// infinite loading spinner.
export async function fetchWithTimeout(url, opts = {}, timeoutMs = 20000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal })
  } catch (e) {
    if (e?.name === 'AbortError') {
      const err = new Error('Request timed out — IridesMint is busy, try again in a moment.')
      err.code = 'timeout'
      throw err
    }
    throw e
  } finally {
    clearTimeout(timer)
  }
}

async function authFetch(path, body) {
  const res = await fetchWithTimeout(`${BASE}${path}`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, 15000)
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const message = data?.msg || data?.message || data?.error_description || data?.error || `Auth request failed (${res.status})`
    const err = new Error(message)
    err.status = res.status
    err.code = data?.error_code || data?.code || data?.error || null
    throw err
  }
  return data
}

function memberRequiredError() {
  const err = new Error('Sign in required to enter IridesMint.')
  err.code = 'member_required'
  err.status = 401
  return err
}

/** Restore an existing session only. Member-only IridesMint never creates
 * a fresh anonymous account as a side effect of opening the app or making
 * a data request. An existing guest session is preserved so it can be
 * secured/upgraded without losing its profile or collection. */
let authInFlight = null
export function restoreSession() {
  if (!authInFlight) authInFlight = resolveSession().finally(() => { authInFlight = null })
  return authInFlight
}

export async function ensureAuth() {
  const session = await restoreSession()
  if (!session) throw memberRequiredError()
  return session
}

async function resolveSession() {
  let s = loadSession()
  if (!s?.access_token || !s?.user_id) return null
  if (s.expires_at > Date.now() + 60_000) return s
  if (!s.refresh_token) {
    clearStoredSession()
    return null
  }
  try {
    const auth = await authFetch('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token })
    s = sessionFromAuth(auth)
    storeSession(s)
    return s
  } catch (e) {
    // Definitive rejection means the stored session is dead. Network,
    // rate-limit, and server errors keep it so a later retry can recover
    // the same account instead of hiding the user's collection.
    if ([400, 401, 403].includes(e.status)) {
      clearStoredSession()
      return null
    }
    throw e
  }
}

export function hasStoredSession() { return !!loadSession()?.access_token }
export function currentUserId() { return loadSession()?.user_id || null }

/** Generic PostgREST call. opts: { method, body, prefer, count } */
export async function api(path, opts = {}) {
  const s = await ensureAuth()
  const headers = { apikey: ANON, Authorization: `Bearer ${s.access_token}` }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.prefer) headers.Prefer = opts.prefer
  const method = opts.method || 'GET'
  let res
  try {
    res = await fetchWithTimeout(`${BASE}/rest/v1${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }, opts.timeoutMs || 20000)
  } catch (e) {
    // One retry for idempotent reads on timeout/network blip.
    if (method !== 'GET') throw e
    res = await fetchWithTimeout(`${BASE}/rest/v1${path}`, { method, headers }, opts.timeoutMs || 20000)
  }
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!res.ok) throw new Error(`Supabase ${res.status} on ${path.split('?')[0]}: ${text.slice(0, 200)}`)
  const count = res.headers.get('content-range')?.split('/')[1]
  return { data, count: count ? Number(count) : null }
}

// ---- Catalog ----

let setsCache = null
export function getSets() {
  // One shared request: Home, Explore, category browse and featured lookup
  // all need the set list, and each used to fetch it separately on load.
  if (!setsCache) {
    setsCache = api('/sets?select=*&order=season_start_year.asc.nullsfirst&order=name.asc')
      .then(({ data }) => data || [])
      .catch((e) => { setsCache = null; throw e })
  }
  return setsCache
}

/** Total catalog size in one count query (never count per set on load:
 * hundreds of exact-count requests flood the browser and starve the
 * queries that actually populate Home). */
export async function countAllCards() {
  const { count } = await api('/cards?select=id&limit=1', { prefer: 'count=exact' })
  return count ?? 0
}

/** Catalog categories (sports + trading card games), straight from the table. */
export async function getCategories() {
  const { data } = await api('/categories?select=id,slug,name,sport,league&order=name.asc')
  return data || []
}

/** Live card count for one category. cards.category is a text slug. */
export async function countCardsInCategory(slug) {
  const { count } = await api(`/cards?select=id&category=eq.${encodeURIComponent(slug)}&limit=1`, { prefer: 'count=exact' })
  return count ?? 0
}

/** A handful of real cards from one category; rookies first where the category has them. */
export async function getCategoryCards(slug, limit = 6) {
  const q = encodeURIComponent(slug)
  const { data: rookies } = await api(`/cards?select=*&category=eq.${q}&is_rookie=eq.true&limit=${limit}`)
  let rows = rookies || []
  if (rows.length < limit) {
    const { data } = await api(`/cards?select=*&category=eq.${q}&limit=${limit}`)
    const seen = new Set(rows.map((c) => c.id))
    rows = rows.concat((data || []).filter((c) => !seen.has(c.id))).slice(0, limit)
  }
  return rows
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

/** Cards of one category (or all when slug is null). rookie: only rookies.
 * order: 'new' = most recently added first, 'number' = by set then number. */
export async function getCardsByCategory(slug, { rookie = false, order = 'new', limit = 24, offset = 0 } = {}) {
  const f = [slug ? `category=eq.${encodeURIComponent(slug)}` : '', rookie ? 'is_rookie=eq.true' : ''].filter(Boolean).join('&')
  const ord = order === 'new' ? 'created_at.desc,id.asc' : 'set_id.asc,card_number.asc'
  const { data } = await api(`/cards?select=*&${f ? f + '&' : ''}order=${ord}&limit=${limit}&offset=${offset}`)
  return data || []
}

// ---- Rights gating (0046): T0/T1 public, T0-T3 beta, T4 hidden ----
// Kill switches are Founder-controlled per category/source/tier and
// cached briefly; a failed fetch fails closed to tier/scope rules
// only (never opens T4/public scope).
let killSwitchCache = null
let killSwitchAt = 0
export async function getRightsKillSwitches() {
  if (killSwitchCache && Date.now() - killSwitchAt < 60_000) return killSwitchCache
  try {
    const { data } = await api('/rights_kill_switches?select=scope_type,scope_value,hidden&hidden=eq.true')
    killSwitchCache = data || []
  } catch { killSwitchCache = killSwitchCache || [] }
  killSwitchAt = Date.now()
  return killSwitchCache
}

const RIGHTS_COLS = 'rights_tier,display_scope,source_name,attribution_text,rights_reviewed_at,source,side'
function gatedRow(row, surface, killSwitches, category) {
  if (!row) return null
  const image = effectiveRights(
    { ...row, category: category || row.category || row.cards?.category })
  return canDisplayImage(image, surface, killSwitches) ? { ...row, ...image } : null
}

/** Front photos for many cards in one request: { cardId: url }.
 * Rights-gated (0046): T4/quarantine and kill-switched slices are
 * omitted so callers render their placeholder tile. */
export async function getFrontImages(ids, surface = 'beta') {
  if (!ids.length) return {}
  const [{ data }, killSwitches] = await Promise.all([
    api(`/card_images?select=card_id,storage_path,${RIGHTS_COLS},cards(category)&side=eq.front&card_id=in.(${ids.join(',')})&limit=${ids.length * 2}`),
    getRightsKillSwitches(),
  ])
  const pathsByCard = {}
  for (const r of data || []) {
    if (!pathsByCard[r.card_id] && gatedRow(r, surface, killSwitches)) {
      pathsByCard[r.card_id] = r.storage_path
    }
  }
  let signed = {}
  try { signed = await getSignedImageUrls(Object.values(pathsByCard)) }
  catch { return {} }
  return Object.fromEntries(Object.entries(pathsByCard)
    .map(([cardId, path]) => [cardId, signed[path] || null])
    .filter(([, url]) => !!url))
}

/** First rights-cleared front image among a list of card ids. */
export async function getFirstImageForCardIds(ids, surface = 'beta') {
  if (!ids.length) return null
  const [{ data }, killSwitches] = await Promise.all([
    api(`/card_images?select=storage_path,card_id,${RIGHTS_COLS},cards(category)&card_id=in.(${ids.join(',')})&side=eq.front&limit=${ids.length}`),
    getRightsKillSwitches(),
  ])
  return (data || []).find((r) => gatedRow(r, surface, killSwitches)) || null
}

export async function getCardById(cardId) {
  const { data } = await api(`/cards?select=*&id=eq.${cardId}&limit=1`)
  return data?.[0] || null
}

export async function getSetById(setId) {
  const { data } = await api(`/sets?select=*&id=eq.${setId}&limit=1`)
  return data?.[0] || null
}

export async function getCardImage(cardId, surface = 'beta', category = null) {
  const [{ data }, killSwitches] = await Promise.all([
    api(`/card_images?select=storage_path,side,source,${RIGHTS_COLS},cards(category)&card_id=eq.${cardId}&side=eq.front&limit=1`),
    getRightsKillSwitches(),
  ])
  const row = data?.[0] || null
  if (!row) return null
  // Keep rights metadata reachable for attribution/share decisions
  // even when the art itself is gated on this surface.
  const cleared = gatedRow(row, surface, killSwitches, category)
  if (cleared) return cleared
  const eff = effectiveRights(
    { ...row, category: category || row.cards?.category })
  return { ...row, ...eff, storage_path: null, rights_gated: true }
}

/** Back of the card, display only. Backs carry no embedding and are never used
 * for matching. Returns null when no back has been added yet or the
 * back is rights-gated (T4/kill-switch) on this surface. */
export async function getCardBackImage(cardId, surface = 'beta', category = null) {
  const [{ data }, killSwitches] = await Promise.all([
    api(`/card_images?select=storage_path,source,${RIGHTS_COLS},cards(category)&card_id=eq.${cardId}&side=eq.back&limit=1`),
    getRightsKillSwitches(),
  ])
  return gatedRow(data?.[0] || null, surface, killSwitches, category)
}

/** Rotating category-tile heroes (Dec 30): one rights-cleared front
 * per category, sampled at a per-load offset so refresh rotates the
 * art. Cached for the page load; categories with no cleared hero
 * (e.g. One Piece SAMPLE fronts are T4) are omitted -> CSS fallback. */
let categoryHeroCache = null
export function getCategoryHeroImages(slugs) {
  if (categoryHeroCache) return categoryHeroCache
  categoryHeroCache = (async () => {
    const killSwitches = await getRightsKillSwitches()
    const out = {}
    await Promise.all((slugs || []).map(async (slug) => {
      try {
        // Iconic heroes first (Jordan/LeBron/Curry/Kobe rookies,
        // Blue-Eyes/Dark Magician...), rotated by load seed.
        const pats = rotatedPatterns(LOAD_SEED, slug)
        if (pats.length) {
          const or = pats.map((p) => `name.ilike.*${p}*`).join(',')
          const rookie = SPORT_SLUGS.includes(slug) ? '&is_rookie=eq.true' : ''
          const { data: cards } = await api(
            `/cards?select=id,name,category&category=eq.${encodeURIComponent(slug)}${rookie}&or=(${encodeURIComponent(or)})&limit=60`)
          const ids = (cards || []).map((c) => c.id)
          if (ids.length) {
            const { data } = await api(
              `/card_images?select=card_id,storage_path,${RIGHTS_COLS},cards(category)&side=eq.front&card_id=in.(${ids.join(',')})&limit=${ids.length * 2}`)
            for (const pat of pats) {
              const own = (data || []).filter((r) =>
                (cards || []).find((c) => c.id === r.card_id)?.name?.toLowerCase().includes(pat.toLowerCase()))
              const hero = pickHero(own, LOAD_SEED, slug, killSwitches)
              if (hero) {
                out[slug] = { storage_path: hero.storage_path, name: (cards || []).find((c) => c.id === hero.card_id)?.name || pat }
                break
              }
            }
            if (out[slug]) return
          }
        }
        for (const offset of [heroOffset(LOAD_SEED, slug), 0]) {
          const { data: cards } = await api(
            `/cards?select=id,name,category&category=eq.${encodeURIComponent(slug)}&order=id.asc&limit=24&offset=${offset}`)
          const ids = (cards || []).map((c) => c.id)
          if (!ids.length) continue
          const { data } = await api(
            `/card_images?select=card_id,storage_path,${RIGHTS_COLS},cards(category)&side=eq.front&card_id=in.(${ids.join(',')})&limit=${ids.length * 2}`)
          const hero = pickHero(data, LOAD_SEED, slug, killSwitches)
          if (hero) {
            out[slug] = {
              storage_path: hero.storage_path,
              name: (cards || []).find((c) => c.id === hero.card_id)?.name || null,
            }
            break
          }
        }
      } catch { /* tile keeps its CSS background */ }
    }))
    let signed = {}
    try {
      signed = await getSignedImageUrls(
        Object.values(out).map((hero) => hero.storage_path),
      )
    } catch { return {} }
    return Object.fromEntries(Object.entries(out)
      .map(([slug, hero]) => [slug, { url: signed[hero.storage_path] || null, name: hero.name }])
      .filter(([, hero]) => !!hero.url))
  })()
  return categoryHeroCache
}

// Legacy public URL helper. Keep only for external/legacy references;
// app image consumers should use getSignedImageUrl(s) for card-images objects.
export function imageUrl(storagePath) {
  if (!storagePath) return null
  if (storagePath.startsWith('http://') || storagePath.startsWith('https://')) return storagePath
  return `${IMG_BASE}/${storagePath}`
}

const signedImageUrlCache = new Map()
const SIGNED_IMAGE_TTL_SECONDS = 3600
const SIGNED_IMAGE_CACHE_MS = 50 * 60 * 1000

/** Sign a batch of card-images paths for the current member.
 * Cache is scoped by user id and refreshes before the one-hour URL expiry.
 * External legacy URLs pass through unchanged. */
export async function getSignedImageUrls(storagePaths = []) {
  const paths = [...new Set((storagePaths || []).filter((p) => typeof p === 'string' && p))]
  const result = {}
  const pending = []
  const external = paths.filter((p) => p.startsWith('http://') || p.startsWith('https://'))
  for (const path of external) result[path] = path
  const internal = paths.filter((p) => !p.startsWith('http://') && !p.startsWith('https://'))
  if (!internal.length) return result

  const session = await ensureAuth()
  const now = Date.now()
  for (const path of internal) {
    const cached = signedImageUrlCache.get(`${session.user_id}:${path}`)
    if (cached && cached.expiresAt > now) result[path] = cached.url
    else pending.push(path)
  }
  if (!pending.length) return result

  const response = await fetchWithTimeout(`${BASE}/storage/v1/object/sign/card-images`, {
    method: 'POST',
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: SIGNED_IMAGE_TTL_SECONDS, paths: pending }),
  }, 20000)
  const payloadText = await response.text()
  let payload = null
  try { payload = payloadText ? JSON.parse(payloadText) : null } catch { payload = null }
  if (!response.ok) {
    throw new Error(`Image signing failed (${response.status}): ${String(payloadText).slice(0, 180)}`)
  }
  for (const item of payload || []) {
    if (!item?.path || !item?.signedURL || item.error) continue
    const url = encodeURI(`${BASE}/storage/v1${item.signedURL}`)
    result[item.path] = url
    signedImageUrlCache.set(`${session.user_id}:${item.path}`, {
      url,
      expiresAt: now + SIGNED_IMAGE_CACHE_MS,
    })
  }
  return result
}

export async function getSignedImageUrl(storagePath) {
  if (!storagePath) return null
  const signed = await getSignedImageUrls([storagePath])
  return signed[storagePath] || null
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
/** All catalog cards with this printed number (a few hundred at most). */
export async function getCardsByNumber(number) {
  const { data } = await api(`/cards?select=*&card_number=eq.${encodeURIComponent(number)}&limit=1000`)
  return data || []
}

export async function identifyCard({ setId, cardNumber, player }) {
  const body = {}
  if (setId) body.p_set_id = setId
  if (cardNumber) body.p_card_number = String(cardNumber)
  if (player) body.p_player = player
  const { data } = await api('/rpc/identify_card', { method: 'POST', body })
  return data || []
}

/** Home catalog search by card/player name, card number, or set
 * (set name / manufacturer / season). Returns full card rows with
 * set_name attached, deduped and ranked; real catalog rows only. */
export async function searchCards(query, limit = 24) {
  const q = sanitizeSearchTerm(query)
  if (q.length < 2) return []
  const like = encodeURIComponent(`*${q}*`)
  let failures = 0
  const byName = api(`/cards?select=*&or=(subject_name.ilike.${like},name.ilike.${like},card_number.eq.${encodeURIComponent(q)})&limit=${limit}`)
    .then(({ data }) => data || []).catch(() => { failures += 1; return [] })
  const bySet = (async () => {
    const all = await getSets().catch(() => { failures += 1; return [] })
    const t = q.toLowerCase()
    const hit = all.filter((s) => [s.name, s.manufacturer, s.season].filter(Boolean).join(' ').toLowerCase().includes(t)).slice(0, 8)
    if (!hit.length) return []
    const { data } = await api(`/cards?select=*&set_id=in.(${hit.map((s) => s.id).join(',')})&limit=${limit}`).catch(() => { failures += 1; return { data: [] } })
    return data || []
  })()
  const [nameRows, setRows, allSets] = await Promise.all([byName, bySet, getSets().catch(() => [])])
  // A dead network must read as an error, never as "no matches".
  if (!nameRows.length && !setRows.length && failures >= 2) throw new Error('catalog search unavailable')
  const setNames = Object.fromEntries((allSets || []).map((s) => [s.id, displaySetName(s)]))
  return mergeSearchResults([nameRows, setRows], q, limit)
    .map((c) => ({ ...c, set_name: c.set_name || setNames[c.set_id] || '' }))
}

/** Find one card by set lookup (manufacturer + season year) and card number. */
export async function findCard(manufacturer, seasonYear, cardNumber, setName) {
  const sets = await getSets()
  const set = sets.find((x) => x.manufacturer === manufacturer && x.season_start_year === seasonYear
    && (!setName || x.name === setName))
  if (!set) return null
  const rows = await identifyCard({ setId: set.id, cardNumber })
  return rows[0] || null
}

// ---- Prices (never invented: only rows from price_observations) ----

export async function getLatestPrice(cardId, { gradeCompany = null, grade = null, variantId = null } = {}) {
  // Default is raw-only: a PSA 10 sale must never pose as a raw/latest
  // price. Graded callers must name the exact company + grade. Filter
  // client-side because legacy raw rows may carry '' instead of NULL.
  const { data } = await api(
    `/price_observations?select=sale_price,currency,grade_company,grade,variant_id,source,sale_type,observed_at&card_id=eq.${cardId}&order=observed_at.desc&limit=50`,
  )
  const normCompany = (v) => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  const normGrade = (v) => {
    const m = String(v ?? '').trim().match(/^(\d+(?:\.\d+)?)\b/)
    return m ? String(Number(m[1])) : String(v ?? '').trim()
  }
  return (data || []).find((row) => {
    // Exact variant only: a variant-less (base) row must never price a
    // parallel, and a future-dated row must never win "latest".
    if (variantId && row.variant_id !== variantId) return false
    if (row.observed_at && Date.parse(row.observed_at) > Date.now() + 86400000) return false
    if (gradeCompany && grade) {
      return normCompany(row.grade_company) === normCompany(gradeCompany)
        && normGrade(row.grade) === normGrade(grade)
    }
    return !row.grade_company && !row.grade
  }) || null
}

export async function getSales(cardId, limit = 25) {
  const { data } = await api(
    `/price_observations?select=sale_price,currency,grade_company,grade,source,observed_at&card_id=eq.${cardId}&order=observed_at.desc&limit=${limit}`,
  )
  return data || []
}

export async function getLatestPrices(cardIds, opts = {}) {
  const out = {}
  await Promise.all(cardIds.map(async (id) => { out[id] = await getLatestPrice(id, opts) }))
  return out
}

/** Daily price_history points (migration 0015, public read) for many cards,
 * newest first. Empty when history has not accumulated yet — callers must
 * treat that as "no change basis", never as $0 movement. */
export async function getPriceHistoryForCards(cardIds, limit = 2000) {
  const ids = [...new Set((cardIds || []).filter((id) => id != null))]
  if (!ids.length) return []
  const { data } = await api(
    `/price_history?select=card_id,price,captured_on,condition_kind&card_id=in.(${ids.join(',')})&condition_kind=eq.raw&order=captured_on.desc&limit=${limit}`,
  )
  return data || []
}

const PRICE_OBS_COLS = 'id,card_id,variant_id,source,sale_price,currency,grade_company,grade,observed_at,sale_type,condition,is_verified'
const VARIANT_COLS = 'id,card_id,variant_name,rarity,language,finish,serial_number,parallel_color,print_run,is_default,image_distinct'
const PRICE_HISTORY_COLS = 'card_id,variant_id,condition_kind,grade_company,grade,price,currency,source,sample_count,captured_on'

/** Everything the scan price-estimate panel needs for one card:
 * variants, recent observations (raw + graded), and daily history. */
export async function getPriceEstimateData(cardId) {
  const [variants, observations, history] = await Promise.all([
    api(`/card_variants?select=${VARIANT_COLS}&card_id=eq.${cardId}&order=is_default.desc,variant_name.asc`)
      .then(({ data }) => data || []).catch(() => []),
    api(`/price_observations?select=${PRICE_OBS_COLS}&card_id=eq.${cardId}&order=observed_at.desc&limit=250`)
      .then(({ data }) => data || []),
    api(`/price_history?select=${PRICE_HISTORY_COLS}&card_id=eq.${cardId}&order=captured_on.desc&limit=250`)
      .then(({ data }) => data || []).catch(() => []),
  ])
  return { variants, observations, history }
}

/** Batch price-estimate inputs for Did-you-mean / manual / bulk rows.
 * One query per table for the whole set, grouped by card_id. */
export async function getPriceEstimateDataForCards(cardIds) {
  const ids = [...new Set((cardIds || []).filter(Boolean))]
  const out = Object.fromEntries(ids.map((id) => [id, { variants: [], observations: [], history: [] }]))
  if (!ids.length) return out
  const inList = ids.join(',')
  const [variants, observations, history] = await Promise.all([
    api(`/card_variants?select=${VARIANT_COLS}&card_id=in.(${inList})&order=is_default.desc,variant_name.asc&limit=500`)
      .then(({ data }) => data || []).catch(() => []),
    api(`/price_observations?select=${PRICE_OBS_COLS}&card_id=in.(${inList})&order=observed_at.desc&limit=1000`)
      .then(({ data }) => data || []).catch(() => []),
    api(`/price_history?select=${PRICE_HISTORY_COLS}&card_id=in.(${inList})&order=captured_on.desc&limit=1000`)
      .then(({ data }) => data || []).catch(() => []),
  ])
  for (const row of variants) out[row.card_id]?.variants.push(row)
  for (const row of observations) out[row.card_id]?.observations.push(row)
  for (const row of history) out[row.card_id]?.history.push(row)
  return out
}

/** Async scan-triggered price lookup (migration 0022). Enqueues a
 * background refresh for the exact card/variant; identification and the
 * stored estimate render immediately, the panel polls the job and
 * refetches observations when it completes. */
export async function requestPriceLookup(cardId, variantId = null, scanSessionId = null) {
  const { data } = await api('/rpc/request_price_lookup', {
    method: 'POST',
    body: { p_card_id: cardId, p_variant_id: variantId, p_scan_session_id: scanSessionId },
  })
  return data
}

export async function getPriceLookup(jobId) {
  const { data } = await api('/rpc/get_price_lookup', {
    method: 'POST',
    body: { p_job_id: jobId },
  })
  return data
}

/** CardSight lookup runs server-side in the cardsight-price-lookup Edge
 * Function — the API key is a function secret, never in the client.
 * Returns the completed job, or null when the function/secret is not
 * configured yet so the caller can fall back honestly. */
export async function runCardSightPriceLookup(jobId) {
  const s = await ensureAuth()
  const res = await fetch(`${BASE}/functions/v1/cardsight-price-lookup`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`,
      'Content-Type': 'application/json' },
    body: JSON.stringify({ job_id: jobId }),
  })
  const data = await res.json().catch(() => null)
  if (res.status === 503 || res.status === 404) return null
  if (!res.ok) throw new Error(data?.error || `CardSight lookup failed (${res.status})`)
  return data
}

/** PokéWallet Digimon/FaB lookup runs server-side in the
 * pokewallet-price-lookup Edge Function — free-tier key is a function
 * secret, never in the client. Returns the completed job, or null
 * when the function/secret is not configured yet so the caller can
 * fall back honestly (stored observations / Price pending). */
export async function runPokeWalletPriceLookup(jobId) {
  const s = await ensureAuth()
  const res = await fetch(`${BASE}/functions/v1/pokewallet-price-lookup`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`,
      'Content-Type': 'application/json' },
    body: JSON.stringify({ job_id: jobId }),
  })
  const data = await res.json().catch(() => null)
  if (res.status === 503 || res.status === 404) return null
  if (!res.ok) throw new Error(data?.error || `PokéWallet lookup failed (${res.status})`)
  return data
}

/** Founder-only CardSight usage (migration 0030). Throws for non-founders. */
export async function getCardSightUsage() {
  const { data } = await api('/rpc/get_cardsight_usage', { method: 'POST', body: {} })
  return data
}

// ---- Collection ----

export async function getCollection() {
  const s = await ensureAuth()
  const all = []
  const page = 1000 // PostgREST returns at most this many rows per request
  for (let offset = 0; ; offset += page) {
    const { data } = await api(
      `/collection_items?select=*,cards(*)&user_id=eq.${s.user_id}&order=created_at.desc,id.desc&limit=${page}&offset=${offset}`,
    )
    all.push(...(data || []))
    if (!data || data.length < page) return all
  }
}

// Condition values: the DB check constraint only allows lowercase slugs
// (mint, near_mint, excellent, very_good, good, fair, poor, damaged).
// The save form shows human labels, so normalize before sending and
// prettify when displaying a stored value.
const CONDITION_LABELS = {
  mint: 'Mint',
  near_mint: 'Near Mint',
  excellent: 'Excellent',
  very_good: 'Very Good',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  damaged: 'Damaged',
}
export function normalizeCondition(value) {
  if (!value) return null
  const slug = String(value).trim().toLowerCase().replace(/[\s-]+/g, '_')
  return CONDITION_LABELS[slug] ? slug : null
}
export function displayCondition(value) {
  if (!value) return ''
  return CONDITION_LABELS[String(value).trim().toLowerCase()] || String(value)
}

export const CONDITION_OPTIONS = Object.entries(CONDITION_LABELS)

// Older saves folded the holder into notes as "Holder: X — notes".
export function splitLegacyHolder(item) {
  const notes = item?.notes || ''
  if (item?.holder) return { holder: item.holder, notes }
  const m = notes.match(/^Holder: (.*?)(?: — ([\s\S]*))?$/)
  return m ? { holder: m[1], notes: m[2] || '' } : { holder: '', notes }
}

/** Validate form values and map them to collection_items columns. Throws a
 * readable message instead of silently dropping what the user typed. */
export function itemFields({ holder, gradeCompany, grade, cert, condition, purchasePrice, notes, quantity }) {
  const text = (v) => String(v ?? '').trim() || null
  const qty = Number(String(quantity ?? 1).trim())
  if (!Number.isInteger(qty) || qty < 1 || qty > 100000) throw new Error('Quantity must be a whole number, 1 or more.')
  const priceText = String(purchasePrice ?? '').replace(/[$,\s]/g, '')
  const price = priceText === '' ? null : Number(priceText)
  if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error('Purchase price must be a number, like 12.50.')
  if (text(gradeCompany) && !text(grade)) throw new Error('Enter the grade, or choose Ungraded.')
  if (!text(gradeCompany) && text(grade)) throw new Error('Choose the grade company for that grade.')
  if (text(gradeCompany) && !text(cert)) throw new Error('Graded cards need a certification number.')
  return {
    holder: text(holder),
    quantity: qty,
    grade_company: text(gradeCompany),
    grade: text(grade),
    certification_number: text(cert),
    condition: normalizeCondition(condition),
    purchase_price: price,
    notes: text(notes),
  }
}

// Anti-fraud (Travis Dec 22): collection adds are scan-only. There is no
// catalog/manual add path — the server RPC verifies the caller owns a
// completed scan session and that the card is that scan's identified /
// top-3 / OCR-matched card, one copy per scan. Browsing a card in the
// catalog can never inflate a collection.
export async function saveToCollection({ cardId, scanSessionId, frontScanSessionId, backScanSessionId, ...form }) {
  if (!scanSessionId) throw new Error('Scan this card to add it to your collection.')
  const fields = itemFields({ ...form, quantity: 1 })
  await ensureAuth()
  const { data } = await api('/rpc/add_scanned_card_to_collection', {
    method: 'POST',
    body: {
      p_scan_session_id: scanSessionId,
      p_card_id: cardId,
      p_holder: fields.holder,
      p_grade_company: fields.grade_company,
      p_grade: fields.grade,
      p_certification_number: fields.certification_number,
      p_condition: fields.condition,
      p_purchase_price: fields.purchase_price,
      p_notes: fields.notes,
      // 0048: link the user's front/back scan photos to the item and
      // record saved_to_collection feedback + exemplars server-side.
      p_front_scan_session_id: frontScanSessionId || null,
      p_back_scan_session_id: backScanSessionId || null,
    },
  })
  return Array.isArray(data) ? (data[0] || null) : (data || null)
}

export async function updateCollectionItem(itemId, form) {
  const body = itemFields(form)
  const s = await ensureAuth()
  const { data } = await api(`/collection_items?id=eq.${itemId}&user_id=eq.${s.user_id}`, {
    method: 'PATCH',
    body,
    prefer: 'return=representation',
  })
  // Row-level security makes a refused update look like success with 0 rows.
  if (!data?.[0]) throw new Error('That card is no longer in your collection.')
  return data[0]
}

/** Delete items one at a time so one blocked card doesn't stop the rest.
 * Returns { deleted: [ids], failed: [{ id, message }] }. */
export async function deleteCollectionItems(ids) {
  const s = await ensureAuth()
  const deleted = []
  const failed = []
  for (const id of ids) {
    try {
      const { data } = await api(`/collection_items?id=eq.${id}&user_id=eq.${s.user_id}`, {
        method: 'DELETE',
        prefer: 'return=representation',
      })
      if (data?.length) deleted.push(id)
      else failed.push({ id, message: 'That card is no longer in your collection.' })
    } catch (e) {
      failed.push({
        id,
        message: /23503|foreign key/i.test(e.message)
          ? 'This card is attached to a listing, so it can\u2019t be removed.'
          : e.message,
      })
    }
  }
  return { deleted, failed }
}

/** Scan photo links are signed for one hour. Re-sign the stored ones so
 * photos still show later. Returns { storedUrl: freshUrl }. */
export async function signScanPhotos(urls) {
  const marker = '/object/sign/card-scans/'
  const byPath = {}
  for (const u of urls) {
    if (!u || !u.includes(marker)) continue
    const path = decodeURIComponent(u.split(marker)[1].split('?')[0])
    ;(byPath[path] ||= []).push(u)
  }
  const paths = Object.keys(byPath)
  if (!paths.length) return {}
  const s = await ensureAuth()
  const res = await fetch(`${BASE}/storage/v1/object/sign/card-scans`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 3600, paths }),
  })
  if (!res.ok) return {}
  const out = {}
  for (const row of await res.json()) {
    if (!row.signedURL) continue
    for (const u of byPath[row.path] || []) out[u] = `${BASE}/storage/v1${row.signedURL}`
  }
  return out
}

/** Sign stored card-scans paths (collection user photos, 0048) for one
 * hour. Returns { path: freshUrl }; paths that fail to sign are omitted
 * so callers fall back to the catalog image. Owner-only: the bucket is
 * private and storage RLS only allows signing your own folder. */
export async function signScanPhotoPaths(paths) {
  const unique = [...new Set((paths || []).filter(Boolean))]
  if (!unique.length) return {}
  const s = await ensureAuth()
  const res = await fetch(`${BASE}/storage/v1/object/sign/card-scans`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 3600, paths: unique }),
  })
  if (!res.ok) return {}
  const out = {}
  for (const row of await res.json()) {
    if (row.signedURL) out[row.path] = `${BASE}/storage/v1${row.signedURL}`
  }
  return out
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

/** setId (optional) is the set the user picked: the worker then searches only
 * that set. Empty/absent = any set (the default). If the database does not
 * have the set_id column yet, the scan is created unscoped instead of failing. */
export async function createScanSession(photoUrl, setId) {
  const s = await ensureAuth()
  const body = { user_id: s.user_id, status: 'pending', photo_url: photoUrl }
  const insert = (b) => api('/scan_sessions', { method: 'POST', body: b, prefer: 'return=representation' })
  let data
  try {
    ({ data } = await insert(setId ? { ...body, set_id: setId } : body))
  } catch (e) {
    if (!setId || !/set_id|PGRST204|42703/.test(String(e.message))) throw e
    ;({ data } = await insert(body))
  }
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

// ---- Profiles (Phase 1: public profiles + public collections) ----

export const AVATAR_BASE = `${BASE}/storage/v1/object/public/avatars`
export const DEFAULT_AVATARS = [
  '/avatars/avatar-1.png',
  '/avatars/avatar-2.png',
  '/avatars/avatar-3.png',
  '/avatars/avatar-4.png',
  '/avatars/avatar-5.png',
  '/avatars/avatar-6.png',
]

const PROFILE_COLS = 'id,username,display_name,avatar_url,cover_url,created_at,collection_public,is_founder,founder_since,is_og,og_since,is_beta_tester,beta_joined_at'

/** The signed-in user's own profile row (created by trigger on signup). */
export async function getMyProfile() {
  const s = await ensureAuth()
  const { data } = await api(`/profiles?select=${PROFILE_COLS}&id=eq.${s.user_id}&limit=1`)
  return data?.[0] || null
}

export async function getProfileByUsername(username) {
  const name = String(username || '').trim().toLowerCase()
  if (!name) return null
  const { data } = await api(`/profiles?select=${PROFILE_COLS}&username=eq.${encodeURIComponent(name)}&limit=1`)
  return data?.[0] || null
}

/** Public collection via the SECURITY DEFINER RPC. Returns only the safe
 * columns the RPC exposes — never purchase_price or notes. Empty array
 * when the profile is private or the username does not exist. */
export async function getPublicCollection(username) {
  const name = String(username || '').trim().toLowerCase()
  if (!name) return []
  const { data } = await api('/rpc/get_public_collection', { method: 'POST', body: { p_username: name } })
  return data || []
}

/** Buyer/seller 5-star aggregates (migration 0024). */
export async function getUserRatings(userId) {
  const { data } = await api('/rpc/get_user_ratings', {
    method: 'POST', body: { p_user_id: userId },
  })
  return data
}

/** Review the counterparty of a completed transaction (1-5 stars).
 * Server enforces participant-only, completed-only, one per deal. */
export async function submitUserReview(transactionId, rating, comment = null) {
  const { data } = await api('/rpc/submit_user_review', {
    method: 'POST',
    body: { p_transaction_id: transactionId, p_rating: rating, p_comment: comment },
  })
  return data
}

/** Follow counts/state for an account (migration 0025). */
export async function getFollowState(userId) {
  const { data } = await api('/rpc/get_follow_state', {
    method: 'POST', body: { p_user_id: userId },
  })
  return data
}

export async function followUser(userId) {
  const { data } = await api('/rpc/follow_user', {
    method: 'POST', body: { p_user_id: userId },
  })
  return data
}

export async function unfollowUser(userId) {
  const { data } = await api('/rpc/unfollow_user', {
    method: 'POST', body: { p_user_id: userId },
  })
  return data
}

/** Followers/following list (claimed accounts, safe columns only). */
export async function getFollowList(userId, kind, limit = 50) {
  const { data } = await api('/rpc/get_follow_list', {
    method: 'POST', body: { p_user_id: userId, p_kind: kind, p_limit: limit },
  })
  return data?.people || []
}

async function withFollowCounts(rows) {
  const list = (rows || []).filter((p) => p?.username)
  return Promise.all(list.map(async (p) => {
    try {
      const s = await getFollowState(p.id)
      return { ...p, followers_count: s?.followers_count ?? 0, following_count: s?.following_count ?? 0 }
    } catch {
      return { ...p, followers_count: 0, following_count: 0 }
    }
  }))
}

/** Username / display-name search (ilike). Claimed profiles only
 * (username set); safe public columns only — never email/private data.
 * Wildcards are stripped so a query can't enumerate the directory. */
export async function searchProfiles(q) {
  const query = normalizeUserQuery(q)
  if (query.length < 2) return []
  const pat = encodeURIComponent(`%${query}%`)
  const { data } = await api(
    `/profiles?select=${PROFILE_COLS}&username=not.is.null&or=(username.ilike.${pat},display_name.ilike.${pat})&order=username.asc&limit=20`,
  )
  return withFollowCounts(rankProfiles(data || [], query))
}

/** Browsable directory: claimed collector profiles, oldest first.
 * Collection privacy stays on the profile itself; unclaimed/anonymous
 * profiles are never listed. */
export async function listPublicCollectors(limit = 50) {
  const { data } = await api(
    `/profiles?select=${PROFILE_COLS}&username=not.is.null&order=created_at.asc&limit=${limit}`,
  )
  return withFollowCounts(data || [])
}

export function validUsername(name) {
  return /^[a-z0-9_]{3,20}$/.test(String(name || '').trim().toLowerCase())
}

/** Invite-only beta status (migration 0026). Returns null when the RPC
 * is not deployed yet, so the gate never blocks on a missing capability. */
export async function getBetaAdmissionStatus() {
  try {
    const { data } = await api('/rpc/beta_admission_status', { method: 'POST', body: {} })
    return data || null
  } catch {
    return null
  }
}

/** Redeem a beta invite code for the signed-in secured account. */
export async function redeemBetaInvite(code) {
  const { data } = await api('/rpc/redeem_beta_invite', {
    method: 'POST', body: { p_code: String(code || '').trim() },
  })
  return data
}

/** Claim a username. Upsert on id (the row may not exist yet if the
 * trigger missed). Returns { ok: true, profile } or { ok: false, error }.
 * The UNIQUE constraint is the race guard: two simultaneous claims for
 * the same name fail cleanly for the loser with a 409. */
export async function claimUsername(username) {
  const name = String(username || '').trim().toLowerCase()
  if (!validUsername(name)) return { ok: false, error: 'Use 3–20 lowercase letters, numbers or underscores.' }
  const s = await ensureAuth()
  try {
    const { data } = await api(`/profiles?select=${PROFILE_COLS}`, {
      method: 'POST',
      body: { id: s.user_id, username: name },
      prefer: 'resolution=merge-duplicates,return=representation',
    })
    return { ok: true, profile: data?.[0] || null }
  } catch (e) {
    if (/409|duplicate|unique/i.test(e.message)) return { ok: false, error: 'That username is already taken — try another.' }
    if (/invite_required/.test(e.message)) return { ok: false, error: 'IridesMint is invite-only right now. Enter your invite code first.' }
    if (/beta_full/.test(e.message)) return { ok: false, error: 'The Season Zero beta is full right now.' }
    return { ok: false, error: e.message }
  }
}

/** Update own profile fields (display_name, avatar_url, collection_public,
 * username). Upsert so a missing row is created instead of failing. */
export async function updateProfile(patch) {
  const s = await ensureAuth()
  const body = { id: s.user_id, ...patch }
  if (body.username !== undefined) body.username = String(body.username).trim().toLowerCase()
  // Explicit select: return=representation defaults to RETURNING *, which
  // 42501s because authenticated has no SELECT on beta_admitted_at /
  // moderation columns. Return only the granted profile columns.
  const { data } = await api(`/profiles?select=${PROFILE_COLS}`, {
    method: 'POST',
    body,
    prefer: 'resolution=merge-duplicates,return=representation',
  })
  return data?.[0] || null
}

/** Upload an avatar photo to the public avatars bucket under the user's
 * own id folder. Returns the public URL. */
export async function uploadAvatar(file) {
  const s = await ensureAuth()
  const blob = await downscaleImage(file)
  const path = `${s.user_id}/avatar-${Date.now()}.jpg`
  const up = await fetch(`${BASE}/storage/v1/object/avatars/${path}`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'image/jpeg' },
    body: blob,
  })
  if (!up.ok) throw new Error(`Avatar upload failed (${up.status})`)
  return `${AVATAR_BASE}/${path}`
}

/** Upload a profile cover photo to the public avatars bucket under the
 * user's own id folder. Returns the public URL. */
export async function uploadCover(file) {
  const s = await ensureAuth()
  const blob = await downscaleImage(file)
  const path = `${s.user_id}/cover-${Date.now()}.jpg`
  const up = await fetch(`${BASE}/storage/v1/object/avatars/${path}`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'image/jpeg' },
    body: blob,
  })
  if (!up.ok) throw new Error(`Cover upload failed (${up.status})`)
  return `${AVATAR_BASE}/${path}`
}

// ---- Account securing (link the anonymous identity so it survives) ----

/** Current GoTrue user: is_anonymous flag + identities tell the UI whether
 * this account is secured yet. */
export async function getCurrentUser() {
  const s = await ensureAuth()
  const res = await fetchWithTimeout(`${BASE}/auth/v1/user`, {
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` },
  }, 15000)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`Auth ${res.status}`)
  return data
}

let settingsCache = null
export async function getAuthSettings() {
  if (settingsCache) return settingsCache
  const res = await fetchWithTimeout(`${BASE}/auth/v1/settings`, { headers: { apikey: ANON } }, 10000)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`Auth settings ${res.status}`)
  settingsCache = data
  return data
}

export function isNativeApp() {
  try { return Capacitor.isNativePlatform() } catch { return false }
}

// OAuth round trip. The app remembers that it started a link, so tokens that
// show up in a URL/deep link are only adopted when this device asked for them
// (a crafted link cannot sign someone into another account). The pending
// marker lives in localStorage with a 30-minute expiry because a native
// auth round trip can outlive the webview/sessionStorage.
const LINK_PENDING_KEY = 'cardvault_google_link_pending'
const LINK_ERROR_KEY = 'cardvault_google_link_error'
const PKCE_VERIFIER_KEY = 'cardvault_pkce_code_verifier'
const sstore = {
  get: (k) => { try { return sessionStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { sessionStorage.setItem(k, v) } catch { /* private mode */ } },
  del: (k) => { try { sessionStorage.removeItem(k) } catch { /* private mode */ } },
}
function markAuthPending() {
  try { localStorage.setItem(LINK_PENDING_KEY, JSON.stringify({ at: Date.now() })) } catch { sstore.set(LINK_PENDING_KEY, '1') }
}
function takeAuthPending() {
  let pending = sstore.get(LINK_PENDING_KEY) === '1'
  sstore.del(LINK_PENDING_KEY)
  try {
    const raw = localStorage.getItem(LINK_PENDING_KEY)
    localStorage.removeItem(LINK_PENDING_KEY)
    if (raw) {
      const at = JSON.parse(raw)?.at
      pending = pending || (Number.isFinite(at) && Date.now() - at < 30 * 60 * 1000)
    }
  } catch { /* keep sessionStorage result */ }
  return pending
}
function notifyAuthReturn(detail) {
  try { window.dispatchEvent(new CustomEvent('iridesmint:auth-return', { detail })) } catch { /* non-browser */ }
}
async function exchangeAuthCallback(r) {
  if (r.session) return r.session
  if (r.code) {
    let verifier = null
    try { verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY) || localStorage.getItem(PKCE_VERIFIER_KEY) } catch { /* ignore */ }
    if (!verifier) throw new Error('Sign-in returned a code this device cannot exchange. Please try again.')
    const auth = await authFetch('/auth/v1/token?grant_type=pkce', { auth_code: r.code, code_verifier: verifier })
    try { sessionStorage.removeItem(PKCE_VERIFIER_KEY); localStorage.removeItem(PKCE_VERIFIER_KEY) } catch { /* ignore */ }
    return { access_token: auth.access_token, refresh_token: auth.refresh_token, user_id: auth.user.id, expires_in: auth.expires_in || 3600 }
  }
  if (r.tokenHash) {
    const auth = await authFetch('/auth/v1/verify', { type: r.verifyType || 'email', token_hash: r.tokenHash })
    return { access_token: auth.access_token, refresh_token: auth.refresh_token, user_id: auth.user.id, expires_in: auth.expires_in || 3600 }
  }
  return null
}
async function adoptAuthCallback(r) {
  const pending = takeAuthPending()
  if (r.error) {
    if (pending) sstore.set(LINK_ERROR_KEY, r.error)
    notifyAuthReturn({ ok: false, error: pending ? r.error : '' })
    return false
  }
  try {
    const session = await exchangeAuthCallback(r)
    if (!session) throw new Error('Sign-in returned without a session. Please try again.')
    if (!shouldAdoptAuthSession({ pending, storedAccessToken: loadSession()?.access_token })) {
      notifyAuthReturn({ ok: false, error: '' })
      return false
    }
    storeSession(sessionFromAuth({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      user: { id: session.user_id },
    }))
    notifyAuthReturn({ ok: true, userId: session.user_id, authType: r.authType || r.verifyType || null })
    return true
  } catch (e) {
    const msg = e?.message || 'Sign-in failed. Please try again.'
    if (pending) sstore.set(LINK_ERROR_KEY, msg)
    notifyAuthReturn({ ok: false, error: pending ? msg : '' })
    return false
  }
}
async function handleNativeAuthUrl(url) {
  const r = parseNativeAuthUrl(url)
  if (!r.present) return false
  try { await Browser.close() } catch { /* browser may already be closed */ }
  return adoptAuthCallback(r)
}
let nativeAuthListenerStarted = false
function initNativeAuthListener() {
  if (nativeAuthListenerStarted || !isNativeApp()) return
  nativeAuthListenerStarted = true
  CapacitorApp.addListener('appUrlOpen', ({ url }) => { handleNativeAuthUrl(url) }).catch(() => {})
  CapacitorApp.getLaunchUrl().then((res) => { if (res?.url) handleNativeAuthUrl(res.url) }).catch(() => {})
}
/** Open an OAuth URL in the system browser on native; return it for normal
 * web navigation otherwise. Returns null when native browser took over. */
export async function openAuthUrl(url) {
  if (!url) return null
  if (isNativeApp()) {
    await Browser.open({ url, presentationStyle: 'fullscreen' })
    return null
  }
  return url
}

/** Email securing: PUT /auth/v1/user { email } sends a confirmation link
 * to the new address. The identity is linked when the user clicks it;
 * the user_id (and profile/collection) is preserved. */
export async function secureWithEmail(email) {
  const s = await ensureAuth()
  // redirect_to: the confirmation click must come back to THIS app
  // (Preview during beta), not the project's default Site URL.
  const redirectTo = authRedirectUrl({ isNative: isNativeApp(), origin: window.location.origin, pathname: window.location.pathname })
  const res = await fetch(`${BASE}/auth/v1/user?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email).trim() }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.msg || data?.message || `Email link failed (${res.status})`)
  markAuthPending()
  return data
}


/** Runs once at load, before anything calls ensureAuth, so the returned
 * session is in place before a new anonymous account could be created. */
function consumeAuthRedirect() {
  if (typeof window === 'undefined') return
  const r = parseAuthRedirect(window.location.hash, window.location.search)
  if (!r.present) return
  adoptAuthCallback(r)
  window.history.replaceState(null, '', window.location.pathname + stripAuthParams(window.location.search))
}
consumeAuthRedirect()
initNativeAuthListener()

/** Message from a failed Google link that just returned to the app, once. */
export function takeAuthRedirectError() {
  const m = sstore.get(LINK_ERROR_KEY)
  sstore.del(LINK_ERROR_KEY)
  return m || ''
}

/** Google securing: link the Google identity to this anonymous user.
 * GET /auth/v1/user/identities/authorize (the same call supabase-js makes for
 * linkIdentity; POST /user/identities does not exist and 404s) returns the
 * Google URL as JSON. Needs "Allow manual linking" on in the project's auth
 * settings. Throws 'google-not-enabled' when the provider is off. Returns the
 * URL the app must redirect to. */
export async function linkWithGoogle() {
  const settings = await getAuthSettings()
  if (!settings?.external?.google) throw new Error('google-not-enabled')
  const s = await ensureAuth()
  const redirectTo = authRedirectUrl({ isNative: isNativeApp(), origin: window.location.origin, pathname: window.location.pathname })
  const res = await fetch(
    `${BASE}/auth/v1/user/identities/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}&skip_http_redirect=true`,
    { headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` } },
  )
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = data?.msg || data?.message
    if (/manual linking/i.test(msg || '')) throw new Error('Linking Google to an existing account is switched off in the project’s auth settings (Allow manual linking).')
    throw new Error(msg || `Google link failed (${res.status})`)
  }
  if (!data?.url) throw new Error('Google link failed: no sign-in address returned')
  markAuthPending()
  return openAuthUrl(data.url)
}

/** Returning sign-in by email magic link. create_user:false so a typo'd
 * address never creates a second empty account; GoTrue answers
 * otp_disabled when no account exists for that email, which we surface
 * plainly. The link returns to this app with a session in the URL,
 * adopted by consumeAuthRedirect (guest sessions are replaced). */
export async function signInWithEmailLink(email) {
  const redirectTo = authRedirectUrl({ isNative: isNativeApp(), origin: window.location.origin, pathname: window.location.pathname })
  const res = await fetch(`${BASE}/auth/v1/otp`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: String(email).trim(),
      create_user: false,
      options: { email_redirect_to: redirectTo },
    }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (data?.error_code === 'otp_disabled' || /signups not allowed/i.test(data?.msg || '')) {
      throw new Error('No IridesMint account uses that email yet. Create an account instead.')
    }
    throw new Error(data?.msg || data?.message || `Sign-in link failed (${res.status})`)
  }
  markAuthPending()
  return data
}

/** Returning sign-in with Google (not linking): the standard authorize
 * redirect. Returns the URL the app must navigate to. Throws
 * 'google-not-enabled' when the provider is off. */
export async function signInWithGoogle() {
  const settings = await getAuthSettings()
  if (!settings?.external?.google) throw new Error('google-not-enabled')
  const redirectTo = authRedirectUrl({ isNative: isNativeApp(), origin: window.location.origin, pathname: window.location.pathname })
  markAuthPending()
  return openAuthUrl(`${BASE}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`)
}

function currentAuthRedirect() {
  return authRedirectUrl({
    isNative: isNativeApp(),
    origin: typeof window !== 'undefined' ? window.location.origin : '',
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
  })
}

function adoptPasswordAuth(auth) {
  if (!auth?.access_token || !auth?.refresh_token || !auth?.user?.id) return null
  const session = sessionFromAuth(auth)
  storeSession(session)
  return session
}

/** Create a secured email/password account. When email confirmation is
 * enabled GoTrue returns a user without a session; the caller must show
 * the check-your-email state instead of entering the app. */
export async function signUpWithEmailPassword(email, password) {
  const redirectTo = currentAuthRedirect()
  markAuthPending()
  const auth = await authFetch(`/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`, {
    email: String(email).trim(),
    password: String(password),
  })
  const session = adoptPasswordAuth(auth)
  return {
    session,
    user: auth?.user || null,
    needsEmailConfirmation: !session,
  }
}

/** Returning member sign-in with email + password. */
export async function signInWithEmailPassword(email, password) {
  const auth = await authFetch('/auth/v1/token?grant_type=password', {
    email: String(email).trim(),
    password: String(password),
  })
  const session = adoptPasswordAuth(auth)
  if (!session) throw new Error('Sign-in returned without a session. Please try again.')
  return { session, user: auth.user }
}

/** Resend the signup confirmation email. */
export async function resendConfirmationEmail(email) {
  markAuthPending()
  return authFetch('/auth/v1/resend', {
    type: 'signup',
    email: String(email).trim(),
    options: { email_redirect_to: currentAuthRedirect() },
  })
}

/** Send a password-recovery email. The callback returns with
 * type=recovery; the gate then asks for a new password. */
export async function requestPasswordReset(email) {
  markAuthPending()
  return authFetch('/auth/v1/recover', {
    email: String(email).trim(),
    options: { redirect_to: currentAuthRedirect() },
  })
}

/** Set/change the signed-in user's password (recovery + account setup). */
export async function updatePassword(password) {
  const s = await ensureAuth()
  const res = await fetch(`${BASE}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: String(password) }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const err = new Error(data?.msg || data?.message || `Password update failed (${res.status})`)
    err.status = res.status
    err.code = data?.error_code || data?.code || null
    throw err
  }
  return data
}

/** Secure an existing anonymous guest with email + password while
 * preserving its user_id, profile, badges, and collection. GoTrue sends
 * an email confirmation; the account becomes secured after the click. */
export async function secureGuestWithEmailPassword(email, password) {
  const s = await ensureAuth()
  const redirectTo = currentAuthRedirect()
  const res = await fetch(`${BASE}/auth/v1/user?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: 'PUT',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email).trim(), password: String(password) }),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const err = new Error(data?.msg || data?.message || `Account securing failed (${res.status})`)
    err.status = res.status
    err.code = data?.error_code || data?.code || null
    throw err
  }
  markAuthPending()
  return data
}

/** Sign out locally and revoke the refresh token server-side when
 * possible. Local state is cleared even if the network call fails. */
export async function signOut() {
  const s = loadSession()
  try {
    if (s?.access_token) {
      await fetch(`${BASE}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` },
      })
    }
  } catch { /* local sign-out still proceeds */ }
  clearStoredSession()
}

// ---- Messages (rules are enforced in the database, see
// migrations/2026-12-05-messaging.sql) ----

const MSG_COLS = 'id,sender_id,recipient_id,body,created_at,read_at'

/** Readable text from a failed request (our trigger messages are plain). */
export function messageError(e) {
  const m = String(e?.message || '').match(/"message":"((?:[^"\\]|\\.)*)"/)
  return m && /username|can't message|too fast/i.test(m[1]) ? m[1] : 'Something went wrong. Check your connection and try again.'
}

/** Newest 500 messages I sent or received, for the inbox. */
export async function getRecentMessages() {
  const { data } = await api(`/messages?select=${MSG_COLS}&order=created_at.desc&limit=500`)
  return data || []
}

/** The latest 200 messages with one person, oldest first. */
export async function getThread(otherId) {
  const s = await ensureAuth()
  const me = s.user_id
  const { data } = await api(
    `/messages?select=${MSG_COLS}&or=(and(sender_id.eq.${me},recipient_id.eq.${otherId}),and(sender_id.eq.${otherId},recipient_id.eq.${me}))&order=created_at.desc&limit=200`,
  )
  return (data || []).reverse()
}

export async function sendMessage(recipientId, body) {
  const s = await ensureAuth()
  await api('/messages', { method: 'POST', body: { sender_id: s.user_id, recipient_id: recipientId, body: body.trim() } })
}

export async function markThreadRead(otherId) {
  const s = await ensureAuth()
  await api(`/messages?sender_id=eq.${otherId}&recipient_id=eq.${s.user_id}&read_at=is.null`, {
    method: 'PATCH', body: { read_at: new Date().toISOString() },
  })
}

export async function getUnreadCount() {
  const s = await ensureAuth()
  const { count } = await api(`/messages?select=id&recipient_id=eq.${s.user_id}&read_at=is.null&limit=1`, { prefer: 'count=exact' })
  return count || 0
}

export async function getProfilesByIds(ids) {
  if (!ids.length) return []
  const { data } = await api(`/profiles?select=${PROFILE_COLS}&id=in.(${ids.join(',')})`)
  return data || []
}

export async function isBlocked(otherId) {
  const { data } = await api(`/user_blocks?select=blocked_id&blocked_id=eq.${otherId}`)
  return !!data?.length
}

export async function setBlocked(otherId, blocked) {
  const s = await ensureAuth()
  if (blocked) await api('/user_blocks', { method: 'POST', body: { blocker_id: s.user_id, blocked_id: otherId } })
  else await api(`/user_blocks?blocker_id=eq.${s.user_id}&blocked_id=eq.${otherId}`, { method: 'DELETE' })
}

export async function reportMessage(messageId) {
  const s = await ensureAuth()
  try {
    await api('/message_reports', { method: 'POST', body: { message_id: messageId, reporter_id: s.user_id } })
  } catch (e) {
    if (!/23505|duplicate/i.test(e.message)) throw e // already reported is fine
  }
}

// ---- Marketplace (migration 0028; invite-beta, no payment processing) ----

const rpc = async (fn, body = {}) => (await api(`/rpc/${fn}`, { method: 'POST', body })).data

export const getMarketplaceListings = (opts = {}) => rpc('get_marketplace_listings', {
  p_search: opts.search || null,
  p_category: opts.category || null,
  p_seller_id: opts.sellerId || null,
  p_card_id: opts.cardId || null,
  p_sort: opts.sort || 'newest',
  p_limit: opts.limit || 48,
  p_offset: opts.offset || 0,
}).then((r) => r?.listings || [])

export const getMyMarketplace = () => rpc('get_my_marketplace')
export const createMarketplaceListing = (body) => rpc('create_marketplace_listing', body)
export const updateMarketplaceListing = (listingId, patch) => rpc('update_marketplace_listing', {
  p_listing_id: listingId,
  p_price: patch.price ?? null,
  p_shipping_price: patch.shippingPrice ?? null,
  p_shipping_method: patch.shippingMethod ?? null,
  p_accepts_offers: patch.acceptsOffers ?? null,
  p_description: patch.description ?? null,
})
export const endMarketplaceListing = (listingId) =>
  rpc('end_marketplace_listing', { p_listing_id: listingId })
export const buyMarketplaceListing = (listingId) =>
  rpc('buy_marketplace_listing', { p_listing_id: listingId })
export const makeMarketplaceOffer = (listingId, amount, message) =>
  rpc('make_marketplace_offer', { p_listing_id: listingId, p_amount: amount, p_message: message || null })
export const respondMarketplaceOffer = (offerId, action, counterAmount) =>
  rpc('respond_marketplace_offer', {
    p_offer_id: offerId, p_action: action, p_counter_amount: counterAmount ?? null,
  })
export const advanceMarketplaceTransaction = (transactionId, action, opts = {}) =>
  rpc('advance_marketplace_transaction', {
    p_transaction_id: transactionId, p_action: action,
    p_carrier: opts.carrier || null, p_tracking_number: opts.trackingNumber || null,
    p_reason: opts.reason || null,
  })
export const reportMarketplaceListing = (listingId, reason) =>
  rpc('report_marketplace_listing', { p_listing_id: listingId, p_reason: reason })
export const markMarketplaceNotificationsRead = () =>
  rpc('mark_marketplace_notifications_read')

export async function getCardVariants(cardId) {
  const { data } = await api(
    `/card_variants?select=${VARIANT_COLS}&card_id=eq.${cardId}&order=is_default.desc,variant_name.asc`,
  )
  return data || []
}

/** Upload seller listing photos into their own listing-photos folder.
 * Downscaled JPEGs; returns storage paths for create_marketplace_listing. */
export async function uploadListingPhotos(files) {
  const s = await ensureAuth()
  const paths = []
  for (const file of files.slice(0, 8)) {
    const blob = await downscaleImage(file).catch(() => file)
    const path = `${s.user_id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`
    const up = await fetch(`${BASE}/storage/v1/object/listing-photos/${path}`, {
      method: 'POST',
      headers: {
        apikey: ANON, Authorization: `Bearer ${s.access_token}`,
        'Content-Type': 'image/jpeg', 'x-upsert': 'false',
      },
      body: blob,
    })
    if (!up.ok) throw new Error(`Photo upload failed (${up.status})`)
    paths.push(path)
  }
  return paths
}

export const listingPhotoUrl = (path) =>
  path ? `${BASE}/storage/v1/object/public/listing-photos/${path}` : null

// ---- Progression (server-authoritative; see migrations/2026-12-11-progression.sql) ----
// The client never sends XP amounts or days. progress_sync() looks at verified
// server-side rows and the server clock, and is safe to call any number of times.

const rpcJson = async (fn, body = {}) => (await api(`/rpc/${fn}`, { method: 'POST', body })).data

const localZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null } catch { return null } }

/** Check in for today, award anything newly earned, return the full summary.
 * Sends the device's IANA time zone (e.g. America/Phoenix) so "today" and the
 * daily caps follow the user's local day; the server validates it and limits
 * how often it can change. */
export const progressSync = () => rpcJson('progress_sync', { p_timezone: localZone() })
/** Tell the server the unlock notification has been shown. */
export const ackAchievements = () => rpcJson('ack_achievements')
/** Read-only summary (no awarding). */
export const getMyProgress = () => rpcJson('get_my_progress')
/** Equip flair: 'rank:<n>', 'ach:<code>', or null to clear. */
export const setFlair = (code) => rpcJson('set_flair', { p_code: code })
/** Rank, flair and unlocked badges for another collector's profile. */
export const getPublicProgress = (userId) => rpcJson('get_public_progress', { p_user_id: userId })

// ---- Season Zero exclusive packs (0019; server-rolled, earned only) ----
// ---- Subscription waitlist (0033; server-recorded interest, no payment) ----
export const joinSubscriptionWaitlist = (plan, cycle) =>
  rpcJson('join_subscription_waitlist', { p_plan: plan, p_billing_cycle: cycle })
export const getMySubscriptionWaitlist = () => rpcJson('get_my_subscription_waitlist')

// ---- Premium entitlement + Founder admin (0038; server-enforced) ----
export const getMyEntitlement = () => rpcJson('get_my_entitlement')

// ---- Billing scaffold (0039; DISABLED until Travis enables Stripe) ----
export const getMyBilling = () => rpcJson('get_my_billing')
async function billingFunction(name, body) {
  const s = await ensureAuth()
  const res = await fetch(`${BASE}/functions/v1/${name}`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`,
      'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error || `Billing unavailable (${res.status})`)
  return data
}
// Only reachable when server billing is enabled; both fail closed (503)
// in the edge functions while disabled. Redirect target is Stripe-hosted.
export const startBillingCheckout = (plan, cycle) =>
  billingFunction('billing-checkout', { plan, cycle })
export const openBillingPortal = () => billingFunction('billing-portal', {})
// ---- Risk signals Phase 0 shadow mode (0042; log-only, no enforcement) ----
export const recordRiskSignals = ({ installId, fingerprint, context } = {}) =>
  rpcJson('record_risk_signals', {
    p_install_id: installId || null,
    p_fingerprint: fingerprint || null,
    p_context: context || 'session',
  })
export const founderRiskShadowOverview = (limit = 50) =>
  rpcJson('founder_risk_shadow_overview', { p_limit: limit })

export const founderAdminOverview = () => rpcJson('founder_admin_overview')
// Rights tiers + kill-switch (0046; Founder-only server-side)
export const founderRightsOverview = () => rpcJson('founder_rights_overview')
export const founderRightsSetKillSwitch = (scopeType, scopeValue, hidden, reason) =>
  rpcJson('founder_rights_set_kill_switch', {
    p_scope_type: scopeType, p_scope_value: scopeValue,
    p_hidden: hidden, p_reason: reason,
  })
export const founderScannerLearningStats = () => rpcJson('founder_scanner_learning_stats')
export const founderExemplarList = (status = 'pending_review', limit = 20) =>
  rpcJson('founder_exemplar_list', { p_status: status, p_limit: limit })
export const founderScanCalibrationRefresh = () => rpcJson('founder_scan_calibration_refresh')
export const founderExemplarSetStatus = (id, active) =>
  rpcJson('founder_exemplar_set_status', { p_id: id, p_active: active })
export const founderAdminSearchUsers = (query = '') =>
  rpcJson('founder_admin_search_users', { p_query: query })
// Recent sign-ups (0053; Founder-only server-side, read-only)
export const founderAdminRecentSignups = (limit = 50) =>
  rpcJson('founder_admin_recent_signups', { p_limit: limit })
export const founderAdminSetSignupAdmission = (userId, admitted, reason) =>
  rpcJson('founder_admin_set_signup_admission', {
    p_user_id: userId, p_admitted: admitted, p_reason: reason,
  })
export const founderAdminSetBadge = (username, badge, enabled, reason) =>
  rpcJson('founder_admin_set_badge', {
    p_username: username, p_badge: badge, p_enabled: enabled, p_reason: reason,
  })
export const founderAdminSetBetaAdmission = (username, admitted, reason) =>
  rpcJson('founder_admin_set_beta_admission', {
    p_username: username, p_admitted: admitted, p_reason: reason,
  })
export const founderAdminSetPremium = (username, tier, reason) =>
  rpcJson('founder_admin_set_premium', {
    p_username: username, p_tier: tier, p_reason: reason,
  })
export const founderAdminSetModeration = (username, status, reason) =>
  rpcJson('founder_admin_set_moderation', {
    p_username: username, p_status: status, p_reason: reason,
  })
export const founderAdminSetLimits = (betaMemberLimit, inviteOnly, reason) =>
  rpcJson('founder_admin_set_limits', {
    p_beta_member_limit: betaMemberLimit,
    p_invite_only: inviteOnly,
    p_reason: reason,
  })
export const founderAdminModerateListing = (listingId, action, reason) =>
  rpcJson('founder_admin_moderate_listing', {
    p_listing_id: listingId, p_action: action, p_reason: reason,
  })
export const founderAdminResolveReport = (reportId, status, endListing, reason) =>
  rpcJson('founder_admin_resolve_report', {
    p_report_id: reportId, p_status: status,
    p_end_listing: endListing, p_reason: reason,
  })

// Founder card photos (0055; Founder-only server-side). Upload goes to
// founder-uploads/<own uid>/ in card-images (storage policy enforces
// Founder + own folder); the RPC then adds/replaces the catalog row
// as T3/beta unverified and audit-logs it.
export const founderAdminCardPhotos = (cardId) =>
  rpcJson('founder_admin_card_photos', { p_card_id: cardId })
export const founderAdminSetCardPhoto = (
  cardId, variantId, side, storagePath, replaceImageId, reason) =>
  rpcJson('founder_admin_set_card_photo', {
    p_card_id: cardId, p_variant_id: variantId || null, p_side: side,
    p_storage_path: storagePath, p_replace_image_id: replaceImageId || null,
    p_reason: reason,
  })
export const founderAdminRemoveCardPhoto = (imageId, reason) =>
  rpcJson('founder_admin_remove_card_photo', {
    p_image_id: imageId, p_reason: reason,
  })

export async function uploadFounderCardPhoto(file) {
  const s = await ensureAuth()
  const blob = await downscaleImage(file)
  const path = `founder-uploads/${s.user_id}/${Date.now()}-${
    Math.random().toString(36).slice(2, 10)}.jpg`
  const up = await fetchWithTimeout(`${BASE}/storage/v1/object/card-images/${path}`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}`,
      'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
    body: blob,
  }, 60000)
  if (!up.ok) throw new Error(`Photo upload failed (${up.status})`)
  return path
}

/** Best-effort cleanup of a founder-uploads object only. Catalog
 * source objects are never deleted from the app. */
export async function deleteFounderCardPhotoObject(storagePath) {
  if (!/^founder-uploads\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+\.jpg$/i
    .test(String(storagePath || ''))) return false
  const s = await ensureAuth()
  const res = await fetchWithTimeout(
    `${BASE}/storage/v1/object/card-images/${storagePath}`, {
      method: 'DELETE',
      headers: { apikey: ANON, Authorization: `Bearer ${s.access_token}` },
    }, 30000)
  return res.ok
}

// ---- Beta Explorer Challenge (0049; server-verified, anti-farm distinct) ----
export const getBetaExplorerMission = () => rpcJson('get_beta_explorer_mission')
export const startBetaExplorerMission = () => rpcJson('start_beta_explorer_mission')
export const syncBetaExplorerMission = () => rpcJson('sync_beta_explorer_mission')
export const getSeasonZeroPacks = () => rpcJson('get_season_zero_packs')
export const openSeasonZeroPack = (sourceKey) => rpcJson('open_season_zero_pack', { p_source_key: sourceKey })
