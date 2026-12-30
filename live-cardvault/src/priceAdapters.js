// Structured no-key price adapters (Dec 21, 2026; server-only writes
// Dec 24, 2026). Exact external-ID matching only — no Google/eBay
// scraping. The browser NEVER submits prices anymore (migration 0037:
// a signed-in client could forge observations everyone sees). The
// price-lookup worker fetches these sources server-side and writes via
// the worker-only complete_price_lookup RPC; these parsers remain for
// tests and for hasStructuredPriceSource routing.

function num(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? n : null
}
const today = () => new Date().toISOString().slice(0, 10)
const finishOf = (variant) => String(variant?.finish || variant?.variant_name || '').trim().toLowerCase()
const obs = (source, salePrice, currency, recordId, extra = {}) => ({
  source, sale_price: salePrice, currency, source_record_id: recordId,
  sale_type: 'estimate', condition: 'raw', ...extra,
})

export function parseTcgdex(payload, card, variant) {
  const ext = card?.metadata?.tcgdex_card_id
  if (!ext || String(payload?.id) !== String(ext)) return { observations: [], outcome: 'id_mismatch' }
  const keyMap = { '': 'holofoil', holo: 'holofoil', normal: 'normal', reverse: 'reverse-holofoil', firsted: '1st-edition' }
  const finish = finishOf(variant)
  if (!(finish in keyMap)) return { observations: [], outcome: `variant_not_priced:${finish || 'unknown'}` }
  const key = keyMap[finish]
  const pricing = payload.pricing || {}
  const out = []
  const tcg = pricing.tcgplayer || {}
  const price = num(tcg[key]?.marketPrice)
  if (price) out.push(obs('tcgdex:tcgplayer', price, 'USD', `tcgdex:${ext}:${key}:${today()}`, { observed_at: tcg.updated || undefined }))
  const cm = pricing.cardmarket || {}
  if (key === 'normal' || key === 'holofoil') {
    const cmPrice = num(cm[key === 'holofoil' ? 'trend-holo' : 'trend']) || num(cm.trend)
    if (cmPrice) out.push(obs('tcgdex:cardmarket', cmPrice, 'EUR', `tcgdex-cm:${ext}:${key}:${today()}`, { observed_at: cm.updated || undefined }))
  }
  return { observations: out, outcome: out.length ? 'ok' : 'no_price_at_source' }
}

export function parseScryfall(payload, card, variant) {
  const ext = card?.metadata?.scryfall_id
  if (!ext || String(payload?.id) !== String(ext)) return { observations: [], outcome: 'id_mismatch' }
  const fieldMap = { '': 'usd', nonfoil: 'usd', foil: 'usd_foil', etched: 'usd_etched' }
  const finish = finishOf(variant)
  if (!(finish in fieldMap)) return { observations: [], outcome: `variant_not_priced:${finish || 'unknown'}` }
  const prices = payload.prices || {}
  const out = []
  const price = num(prices[fieldMap[finish]])
  if (price) out.push(obs('scryfall', price, 'USD', `scryfall:${ext}:${fieldMap[finish]}:${today()}`, { source_url: payload.scryfall_uri || undefined }))
  const eurField = { usd: 'eur', usd_foil: 'eur_foil', usd_etched: 'eur_etched' }[fieldMap[finish]]
  const eur = num(prices[eurField])
  if (eur) out.push(obs('scryfall', eur, 'EUR', `scryfall:${ext}:${eurField}:${today()}`, { source_url: payload.scryfall_uri || undefined }))
  return { observations: out, outcome: out.length ? 'ok' : 'no_price_at_source' }
}

export function parseYgoprodeck(payload, card, variant) {
  const ext = card?.metadata?.ygoprodeck_id
  const row = (payload?.data || []).find((r) => String(r.id) === String(ext))
  if (!ext || !row) return { observations: [], outcome: 'id_mismatch' }
  const setCode = String(card.metadata.set_code || '').toUpperCase()
  const out = []
  const printings = (row.card_sets || []).filter(
    (p) => setCode && String(p.set_code || '').toUpperCase() === setCode)
  // One set code can cover several rarities at very different prices.
  const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const wanted = norm(variant?.rarity)
  const matches = wanted ? printings.filter((p) => norm(p.set_rarity) === wanted) : printings
  if (printings.length && matches.length !== 1) return { observations: [], outcome: 'variant_not_priced:ambiguous_rarity' }
  const printing = matches[0]
  const price = num(printing?.set_price)
  if (price) out.push(obs('ygoprodeck', price, 'USD', `ygoprodeck:${ext}:${setCode}:${today()}`, { source_url: row.ygoprodeck_url || undefined }))
  return { observations: out, outcome: out.length ? 'ok' : 'no_price_at_source' }
}

export function parseLorcast(payload, card, variant) {
  const ext = card?.metadata?.lorcast_id
  if (!ext || String(payload?.id) !== String(ext)) return { observations: [], outcome: 'id_mismatch' }
  const fieldMap = { '': 'usd', normal: 'usd', foil: 'usd_foil' }
  const finish = finishOf(variant)
  if (!(finish in fieldMap)) return { observations: [], outcome: `variant_not_priced:${finish || 'unknown'}` }
  const price = num(payload.prices?.[fieldMap[finish]])
  if (!price) return { observations: [], outcome: 'no_price_at_source' }
  return { observations: [obs('lorcast:tcgplayer', price, 'USD', `lorcast:${ext}:${fieldMap[finish]}:${today()}`)], outcome: 'ok' }
}

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

/** Fetch a live structured price for the exact card/variant.
 * Returns { observations, attempts, status } — status done/no_source/failed. */
export async function fetchLivePrice(card, variant, fetchImpl = getJson) {
  const category = String(card?.category || '').toLowerCase()
  const meta = card?.metadata || {}
  try {
    if (category === 'pokemon' && meta.tcgdex_card_id) {
      const payload = await fetchImpl(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(meta.tcgdex_card_id)}`)
      const r = parseTcgdex(payload, card, variant)
      return { ...r, attempts: [{ source: 'tcgdex', outcome: r.outcome }],
        status: r.observations.length ? 'done' : 'no_source' }
    }
    if (category === 'magic' && meta.scryfall_id) {
      const payload = await fetchImpl(`https://api.scryfall.com/cards/${encodeURIComponent(meta.scryfall_id)}`)
      const r = parseScryfall(payload, card, variant)
      return { ...r, attempts: [{ source: 'scryfall', outcome: r.outcome }],
        status: r.observations.length ? 'done' : 'no_source' }
    }
    if (category === 'yugioh' && meta.ygoprodeck_id) {
      const payload = await fetchImpl(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${encodeURIComponent(meta.ygoprodeck_id)}`)
      const r = parseYgoprodeck(payload, card, variant)
      return { ...r, attempts: [{ source: 'ygoprodeck', outcome: r.outcome }],
        status: r.observations.length ? 'done' : 'no_source' }
    }
    if (category === 'lorcana' && meta.lorcast_id) {
      const payload = await fetchImpl(`https://api.lorcast.com/v0/cards/${encodeURIComponent(meta.lorcast_id)}`)
      const r = parseLorcast(payload, card, variant)
      return { ...r, attempts: [{ source: 'lorcast', outcome: r.outcome }],
        status: r.observations.length ? 'done' : 'no_source' }
    }
  } catch (e) {
    return { observations: [], status: 'failed',
      attempts: [{ source: category || 'unknown', outcome: `fetch_error:${e.message}` }] }
  }
  return { observations: [], status: 'no_source',
    attempts: [{ source: 'none', outcome: 'no_structured_source', category,
      detail: 'No no-key structured source; CardSight server lookup attempted next.' }] }
}

/** Digimon / Flesh and Blood exact-finish prices come from the
 * PokéWallet free tier, server-side only (key is an Edge Function
 * secret; gated disabled until Travis adds it — docs/POKEWALLET.md).
 * Routing only: the browser never calls PokéWallet itself. */
export { isPokeWalletCategory } from '../supabase/functions/pokewallet-price-lookup/pokewallet.js'

/** True when the server price worker has an exact-ID structured source
 * for this card; otherwise the CardSight Edge Function handles the job. */
export function hasStructuredPriceSource(card) {
  const category = String(card?.category || '').toLowerCase()
  const meta = card?.metadata || {}
  return Boolean(
    (category === 'pokemon' && meta.tcgdex_card_id) ||
    (category === 'magic' && meta.scryfall_id) ||
    (category === 'yugioh' && meta.ygoprodeck_id) ||
    (category === 'lorcana' && meta.lorcast_id))
}
