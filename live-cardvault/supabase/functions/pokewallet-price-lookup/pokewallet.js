// PokéWallet exact-finish prices for Digimon + Flesh and Blood
// (Dec 30, 2026). Free tier ONLY, single-card endpoint ONLY:
//   GET https://api.pokewallet.io/{dgm|fab}/cards/:id
// (plus one /search call to resolve an ID when the catalog card has no
// pokewallet_id in metadata — search results are never priced directly).
// Set-wide prices / analytics are Ultra-plan endpoints and are never
// called. Free tier: 100 req/hour, 1,000/day, shared across games.
//
// Honesty rules, same as every other price source here:
//   * Exact card match (name + card number + set) or honest no_source.
//     Ambiguous exact matches are refused, never "first result wins".
//   * Exact finish only. A Rainbow Foil never borrows the Normal (or
//     plain Foil) price; a finish PokéWallet does not price separately
//     stays Price pending.
//   * Market snapshots, not completed sales: sale_type='estimate',
//     labelled asking/market in the UI. Nothing is invented.
//   * The API key lives only in the POKEWALLET_API_KEY Edge Function
//     secret. No key => gated disabled (not_configured), no calls.
//
// This module is pure/shared: the Edge Function (index.ts) runs it
// server-side; the browser only uses the category routing helper via
// src/priceAdapters.js. The browser never sees the key and never
// submits observations (migration 0037).

export const POKEWALLET_BASE = 'https://api.pokewallet.io'
export const POKEWALLET_FREE_HOURLY = 100
export const POKEWALLET_FREE_DAILY = 1000
// Stay under the free hourly cap even if several isolates run at once.
export const POKEWALLET_HOURLY_BUDGET = 90
export const POKEWALLET_CACHE_TTL_MS = 12 * 60 * 60 * 1000 // matches 12h job cache
export const POKEWALLET_NEGATIVE_TTL_MS = 60 * 60 * 1000
export const POKEWALLET_MIN_INTERVAL_MS = 1000 // pace: <=1 req/sec per isolate

const GAME_BY_CATEGORY = {
  digimon: 'dgm',
  'flesh-and-blood': 'fab',
  flesh_and_blood: 'fab',
  fab: 'fab',
}

/** PokéWallet game code for a catalog category, or null when this
 * source does not cover the category (Digimon / FaB only for now). */
export function pokeWalletGame(category) {
  return GAME_BY_CATEGORY[String(category || '').trim().toLowerCase()] || null
}

export function isPokeWalletCategory(category) {
  return pokeWalletGame(category) != null
}

const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const compact = (v) => norm(v).replace(/ /g, '')

/** Card number identity: "BT2-097 C" (PokéWallet appends rarity) and
 * catalog "BT2-097" are the same number; "WTR001" stays "wtr001".
 * Only a trailing single-letter rarity token is dropped, and only
 * when the rest still contains a digit. */
export function normalizeCardNumber(value) {
  const tokens = norm(value).split(' ').filter(Boolean)
  if (tokens.length > 1 && /^[a-z]$/.test(tokens[tokens.length - 1])
    && /\d/.test(tokens.slice(0, -1).join(''))) tokens.pop()
  return tokens.join('')
}

function setMatches(card, info) {
  const meta = card?.metadata || {}
  const wantedCode = compact(meta.set_code || card?.set_code || '')
  const gotCode = compact(info?.set_code || '')
  if (wantedCode && gotCode) return wantedCode === gotCode
  const wantedName = norm(card?.set_name || meta.set_name || '')
  const gotName = norm(info?.set_name || '')
  if (wantedName && gotName) return wantedName === gotName
  // No set evidence on either side: name+number alone is not exact
  // enough across reprints, so refuse rather than guess.
  return false
}

/** Exact identity check between a catalog card and a PokéWallet
 * card_info block. Sealed products never match a single card. */
export function pokeWalletCardMatches(card, payload) {
  const info = payload?.card_info
  if (!info || !payload?.id) return false
  if (info.product_type && info.product_type !== 'card') return false
  const name = norm(card?.subject_name || card?.name)
  if (!name || norm(info.name) !== name) return false
  const number = normalizeCardNumber(card?.card_number)
  if (!number || normalizeCardNumber(info.card_number) !== number) return false
  return setMatches(card, info)
}

/** Pick the one exact match from search results. Returns
 * { match } | { outcome: 'no_exact_match' | 'ambiguous_exact_match' }. */
export function pickExactPokeWalletMatch(card, results) {
  const exact = (results || []).filter((r) => pokeWalletCardMatches(card, r))
  if (!exact.length) return { match: null, outcome: 'no_exact_match' }
  const ids = [...new Set(exact.map((r) => String(r.id)))]
  if (ids.length > 1) return { match: null, outcome: 'ambiguous_exact_match' }
  return { match: exact[0], outcome: 'ok' }
}

/** The finish we must price, in PokéWallet's vocabulary. Only safe
 * aliases: a default/unnamed variant is "Normal"; nonfoil is Normal.
 * Everything else must match a sub_type_name exactly (normalized),
 * e.g. "Rainbow Foil" only ever matches "Rainbow Foil". */
export function wantedFinish(variant) {
  const raw = norm(variant?.finish || variant?.variant_name || '')
  if (!raw || raw === 'base' || raw === 'default') {
    // An unnamed non-default variant has no known finish: pending,
    // never silently priced as Normal.
    return !variant || variant.is_default ? 'normal' : null
  }
  if (raw === 'nonfoil' || raw === 'non foil') return 'normal'
  return raw
}

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? n : null
}

const today = (now) => new Date(now).toISOString().slice(0, 10)

/** Parse a single-card payload into price observations for the exact
 * selected finish. TCGplayer USD market_price per sub_type_name;
 * Cardmarket EUR trend only for its exact normal/foil variant_type
 * (a Rainbow Foil gets no Cardmarket row — Cardmarket's "foil" is a
 * different finish and is never borrowed). */
export function parsePokeWalletCard(payload, card, variant, now = Date.now()) {
  if (!pokeWalletCardMatches(card, payload)) {
    return { observations: [], outcome: 'id_mismatch' }
  }
  const finish = wantedFinish(variant)
  if (!finish) return { observations: [], outcome: 'variant_not_priced:unknown_finish' }
  const id = String(payload.id)
  const out = []

  const tcgRows = payload.tcgplayer?.prices || []
  const tcg = tcgRows.find((r) => norm(r?.sub_type_name) === finish)
  const usd = num(tcg?.market_price)
  if (usd) {
    out.push({
      source: 'pokewallet:tcgplayer', sale_price: usd, currency: 'USD',
      source_record_id: `pokewallet:${id}:tcgplayer:${compact(finish)}:${today(now)}`,
      source_url: payload.tcgplayer?.url || undefined,
      sale_type: 'estimate', condition: 'raw',
      observed_at: tcg.updated_at || undefined,
    })
  }

  if (finish === 'normal' || finish === 'foil') {
    const cmRows = payload.cardmarket?.prices || []
    const cm = cmRows.find((r) => norm(r?.variant_type) === finish)
    const eur = num(cm?.trend)
    if (eur) {
      out.push({
        source: 'pokewallet:cardmarket', sale_price: eur, currency: 'EUR',
        source_record_id: `pokewallet:${id}:cardmarket:${finish}:${today(now)}`,
        source_url: payload.cardmarket?.product_url || undefined,
        sale_type: 'estimate', condition: 'raw',
        observed_at: cm.updated_at || undefined,
      })
    }
  }

  if (out.length) return { observations: out, outcome: 'ok', pokewalletId: id, finish }
  const pricedFinishes = tcgRows.map((r) => norm(r?.sub_type_name)).filter(Boolean)
  return {
    observations: [],
    outcome: pricedFinishes.length && !pricedFinishes.includes(finish)
      ? `variant_not_priced:${compact(finish)}`
      : 'no_price_at_source',
    pokewalletId: id, finish,
  }
}

/** In-isolate cache + pacing + hourly budget. The durable cache is
 * price_observations + the 12h job dedupe; this only stops one warm
 * isolate from re-spending free-tier quota on repeat scans. */
export class PokeWalletGate {
  constructor({ now = () => Date.now(), hourlyBudget = POKEWALLET_HOURLY_BUDGET,
    minIntervalMs = POKEWALLET_MIN_INTERVAL_MS } = {}) {
    this.now = now
    this.hourlyBudget = hourlyBudget
    this.minIntervalMs = minIntervalMs
    this.cache = new Map()
    this.calls = [] // timestamps, trailing hour
    this.lastCallAt = 0
    this.blockedUntil = 0 // set from a 429 Retry-After
  }

  cacheGet(key) {
    const hit = this.cache.get(key)
    if (!hit) return null
    if (this.now() - hit.at > hit.ttl) { this.cache.delete(key); return null }
    return hit.value
  }

  cacheSet(key, value, ttl = POKEWALLET_CACHE_TTL_MS) {
    this.cache.set(key, { value, at: this.now(), ttl })
  }

  /** Milliseconds to wait before the next call, or -1 when the hourly
   * budget / a 429 block says do not call at all (honest pending). */
  waitMs() {
    const now = this.now()
    if (now < this.blockedUntil) return -1
    this.calls = this.calls.filter((t) => now - t < 60 * 60 * 1000)
    if (this.calls.length >= this.hourlyBudget) return -1
    return Math.max(0, this.lastCallAt + this.minIntervalMs - now)
  }

  recordCall() {
    const now = this.now()
    this.calls.push(now)
    this.lastCallAt = now
  }

  recordRateLimited(retryAfterSeconds) {
    const secs = Number(retryAfterSeconds)
    this.blockedUntil = this.now() + (Number.isFinite(secs) && secs > 0 ? secs * 1000 : 60 * 60 * 1000)
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One exact-finish price lookup for one card. At most 2 API calls
 * (search-to-resolve + single card), usually 1 when metadata already
 * carries pokewallet_id. No key => { status:'not_configured' } and
 * zero network calls. Never throws for source-side problems. */
export async function fetchPokeWalletPrice(card, variant, {
  apiKey = '', fetchImpl = fetch, gate = new PokeWalletGate(), now = Date.now(),
} = {}) {
  const game = pokeWalletGame(card?.category)
  if (!game) return { observations: [], status: 'no_source', attempts: [{ source: 'pokewallet', outcome: 'category_not_covered' }] }
  if (!apiKey) return { observations: [], status: 'not_configured', attempts: [{ source: 'pokewallet', outcome: 'not_configured' }] }

  const finish = wantedFinish(variant)
  const cacheKey = `${game}:${card?.id || compact(card?.name)}:${finish || 'unknown'}`
  const cached = gate.cacheGet(cacheKey)
  if (cached) return { ...cached, cached: true }

  const attempts = []
  let calls = 0
  const call = async (path) => {
    const wait = gate.waitMs()
    if (wait < 0) { const e = new Error('rate_limited_local'); e.code = 'rate_limited'; throw e }
    if (wait > 0) await sleep(wait)
    gate.recordCall()
    calls += 1
    const res = await fetchImpl(`${POKEWALLET_BASE}${path}`, {
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
    })
    if (res.status === 429) {
      gate.recordRateLimited(res.headers?.get?.('Retry-After'))
      const e = new Error('rate_limited'); e.code = 'rate_limited'; throw e
    }
    if (!res.ok) throw new Error(`pokewallet_http_${res.status}`)
    return res.json()
  }

  const finishWith = (result) => {
    const ttl = result.status === 'done' ? POKEWALLET_CACHE_TTL_MS : POKEWALLET_NEGATIVE_TTL_MS
    if (result.status !== 'failed') gate.cacheSet(cacheKey, result, ttl)
    return result
  }

  try {
    let id = String(card?.metadata?.pokewallet_id || '').trim()
    if (!id) {
      const q = [card?.subject_name || card?.name, card?.card_number].filter(Boolean).join(' ')
      const search = await call(`/${game}/search?q=${encodeURIComponent(q)}&limit=20`)
      const picked = pickExactPokeWalletMatch(card, search?.results)
      attempts.push({ source: 'pokewallet', outcome: `search:${picked.outcome}` })
      if (!picked.match) {
        return finishWith({ observations: [], status: 'no_source', attempts, calls })
      }
      id = String(picked.match.id)
    }
    // Single-card endpoint only — prices are read from here, never
    // from search rows or any set/batch endpoint.
    const payload = await call(`/${game}/cards/${encodeURIComponent(id)}`)
    const parsed = parsePokeWalletCard(payload, card, variant, now)
    attempts.push({ source: 'pokewallet', outcome: parsed.outcome, pokewallet_id: parsed.pokewalletId || id, calls })
    return finishWith({
      observations: parsed.observations,
      status: parsed.observations.length ? 'done' : 'no_source',
      attempts, calls,
    })
  } catch (e) {
    const outcome = e?.code === 'rate_limited' ? 'rate_limited' : `fetch_error:${e?.message || 'unknown'}`
    attempts.push({ source: 'pokewallet', outcome, calls })
    // Rate-limited / failed stays honest Price pending upstream; no
    // retry storm against a free tier.
    return { observations: [], status: 'failed', attempts, calls }
  }
}
