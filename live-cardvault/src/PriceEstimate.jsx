import { useEffect, useMemo, useRef, useState } from 'react'
import { getPriceEstimateData, fmtDate, requestPriceLookup, submitPriceLookup, runCardSightPriceLookup } from './supabase'
import {
  compactPriceEstimate, formatMoney, freshnessLabel, summarizePriceEstimate, variantLabel,
} from './priceEstimate.js'
import {
  shouldRequestPriceLookup, priceLookupStatusLabel, isPriceLookupTerminal,
} from './priceLookup.js'
import { fetchLivePrice } from './priceAdapters.js'

function Sparkline({ points, currency }) {
  if (!points || points.length < 2) return null
  const prices = points.map((p) => p.price)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const span = max - min || 1
  const coords = points.map((p, i) => {
    const x = points.length === 1 ? 50 : (i / (points.length - 1)) * 100
    const y = 28 - ((p.price - min) / span) * 24
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
  const first = points[0]
  const last = points[points.length - 1]
  return (
    <figure className="price-sparkline" aria-label={`Price history from ${formatMoney(first.price, currency)} on ${fmtDate(first.date)} to ${formatMoney(last.price, currency)} on ${fmtDate(last.date)}`}>
      <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <figcaption>
        <span>{fmtDate(first.date)} · {formatMoney(first.price, currency)}</span>
        <span>{fmtDate(last.date)} · {formatMoney(last.price, currency)}</span>
      </figcaption>
    </figure>
  )
}

function SummaryMeta({ summary }) {
  if (!summary) return null
  return (
    <p className="price-estimate-meta">
      {summary.confidence} confidence · {summary.sampleSize} observation{summary.sampleSize === 1 ? '' : 's'}
      {' · '}{freshnessLabel(summary)}
      {summary.unverified ? ' · unverified source data' : ' · verified'}
      {summary.stale ? ' · stale' : ''}
      <br />
      Source: {summary.sources.join(', ')}
    </p>
  )
}

/** Prominent price estimate for an identified scan / card detail.
 * `data` can be supplied by a batch caller; otherwise it is fetched. */
export default function PriceEstimate({ card, data: suppliedData = null, compact = false, fetchIfMissing = true, triggerLookup = false, scanSessionId = null }) {
  const [data, setData] = useState(suppliedData)
  const [error, setError] = useState('')
  const [selectedVariantId, setSelectedVariantId] = useState(null)
  const [lookupJob, setLookupJob] = useState(null)
  const lookupKeyRef = useRef('')

  useEffect(() => {
    setSelectedVariantId(null)
    setLookupJob(null)
    lookupKeyRef.current = ''
    if (suppliedData || !fetchIfMissing) {
      setData(suppliedData)
      setError('')
      return undefined
    }
    let live = true
    setData(null)
    setError('')
    getPriceEstimateData(card.id)
      .then((rows) => { if (live) setData(rows) })
      .catch(() => { if (live) setError('Price data could not load. Check your connection and reopen this card.') })
    return () => { live = false }
  }, [card?.id, suppliedData, fetchIfMissing])

  const summary = useMemo(() => (data ? summarizePriceEstimate({
    observations: data.observations,
    variants: data.variants,
    history: data.history,
    selectedVariantId,
  }) : null), [data, selectedVariantId])

  // Async price refresh: enqueue once per card/variant when the stored
  // estimate is missing or stale, poll the job, then refetch observations.
  // The identification + stored estimate already rendered — this only
  // fills in fresher pricing behind them.
  useEffect(() => {
    if (!triggerLookup || compact || !card?.id || !summary) return undefined
    if (!shouldRequestPriceLookup(summary)) return undefined
    const variantId = summary.selectedVariantId || null
    const key = `${card.id}:${variantId || 'default'}`
    if (lookupKeyRef.current === key) return undefined
    lookupKeyRef.current = key
    let live = true
    // Enqueue (deduped/cached server-side), fetch the structured source
    // from this browser, submit for server-side validation, then refetch
    // observations. Identification already rendered; this fills in price.
    ;(async () => {
      try {
        const job = await requestPriceLookup(card.id, variantId, scanSessionId)
        if (!live || !job) return
        setLookupJob(job)
        if (isPriceLookupTerminal(job)) {
          if (job.status === 'done' && !job.cached) {
            const rows = await getPriceEstimateData(card.id).catch(() => null)
            if (live && rows) setData(rows)
          }
          return
        }
        setLookupJob({ ...job, status: 'running' })
        const livePrice = await fetchLivePrice(card, summary.selectedVariant)
        if (!live) return
        // No no-key structured source (sports etc.): CardSight runs
        // server-side via Edge Function; the key never reaches here.
        let done = null
        if (livePrice.status === 'no_source') {
          done = await runCardSightPriceLookup(job.job_id).catch(() => null)
          if (!live) return
        }
        if (!done) {
          done = await submitPriceLookup(
            job.job_id, livePrice.status, livePrice.observations, livePrice.attempts)
        }
        if (!live) return
        setLookupJob(done)
        if (done?.status === 'done') {
          const rows = await getPriceEstimateData(card.id).catch(() => null)
          if (live && rows) setData(rows)
        }
      } catch {
        if (live) setLookupJob({ status: 'failed' })
      }
    })()
    return () => { live = false }
  }, [triggerLookup, compact, card?.id, summary, scanSessionId])

  if (!card) return null
  if (!data && !error) {
    if (compact) {
      return <span className="price-estimate-compact pending"><b>Checking price…</b><span>Loading observations</span></span>
    }
    return (
      <section className="price-estimate price-estimate-loading" aria-label="Price estimate" aria-busy="true">
        <p className="price-estimate-kicker">Estimated value</p>
        <p className="price-estimate-headline">Checking prices…</p>
      </section>
    )
  }
  if (error) {
    return (
      <section className="price-estimate price-estimate-pending" aria-label="Price estimate">
        <p className="price-estimate-kicker">Estimated value</p>
        <p className="price-estimate-headline">Price pending</p>
        <p className="price-estimate-meta">{error}</p>
      </section>
    )
  }

  const headline = summary.headline
  const compactSummary = compactPriceEstimate(summary)

  if (compact) {
    return (
      <span className={`price-estimate-compact${compactSummary.priced ? '' : ' pending'}`}>
        <b>{compactSummary.priced ? formatMoney(compactSummary.estimate, compactSummary.currency) : 'Price pending'}</b>
        <span>{compactSummary.priced ? `${compactSummary.label} · ${compactSummary.detail}` : compactSummary.detail}</span>
      </span>
    )
  }

  return (
    <section className={`price-estimate${headline ? '' : ' price-estimate-pending'}`} aria-label="Price estimate">
      <div className="price-estimate-top">
        <div>
          <p className="price-estimate-kicker">
            {headline?.kind === 'graded' ? 'Graded price reference' : 'Estimated raw value'}
          </p>
          <p className="price-estimate-headline">
            {headline ? formatMoney(headline.estimate, headline.currency) : 'Price pending'}
          </p>
        </div>
        {summary.selectedVariant && (
          <span className="price-variant-pill">{variantLabel(summary.selectedVariant)}{summary.selectedVariant.is_default ? ' · default' : ''}</span>
        )}
      </div>

      {lookupJob && priceLookupStatusLabel(lookupJob) && (
        <p className="price-estimate-meta price-lookup-status" role="status">
          {priceLookupStatusLabel(lookupJob)}
        </p>
      )}

      {headline ? (
        <>
          <p className="price-estimate-range">
            {headline.rangeKind === 'middle range' ? 'Typical range' : 'Observed range'}:{' '}
            <b>{formatMoney(headline.low, headline.currency)}–{formatMoney(headline.high, headline.currency)}</b>
            {headline.latest && (
              <> · Latest {formatMoney(headline.latest.sale_price ?? headline.latest.price, headline.currency)}
                {headline.latest.observed_at ? ` on ${fmtDate(headline.latest.observed_at)}` : ''}
              </>
            )}
          </p>
          <SummaryMeta summary={headline} />
          {headline.kind === 'graded' && (
            <p className="price-estimate-note">No raw estimate yet — this is a graded reference, not the value of an ungraded copy.</p>
          )}
        </>
      ) : (
        <>
          <p className="price-estimate-range"><b>No recent sales yet.</b> {summary.pendingReason}</p>
          <p className="price-estimate-meta">A live price check runs automatically after a scan. Sports and other categories without a structured source stay pending until CardSight is connected — IridesMint will not invent a value.</p>
        </>
      )}

      {summary.variantOptions.length > 1 && (
        <div className="price-variant-picker">
          <label htmlFor={`price-variant-${card.id}`}>Variant / finish</label>
          <select
            id={`price-variant-${card.id}`}
            value={summary.selectedVariantId || ''}
            onChange={(e) => setSelectedVariantId(e.target.value)}
          >
            {summary.variantOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}{option.isDefault ? ' (default)' : ''} — {option.priced ? `${formatMoney(option.estimate, option.currency)} ${option.kind}` : 'price pending'}
              </option>
            ))}
          </select>
          <p className="price-estimate-note">Changing variant changes the estimate. A parallel never borrows the default variant’s price.</p>
        </div>
      )}

      {(summary.raw || summary.graded.length > 0) && (
        <div className="price-raw-graded">
          <div>
            <span>Raw</span>
            <b>{summary.raw ? formatMoney(summary.raw.estimate, summary.raw.currency) : 'Price pending'}</b>
            {summary.raw && <small>{summary.raw.sampleSize} obs · {summary.raw.confidence}</small>}
          </div>
          <div>
            <span>Graded</span>
            <b>{summary.graded[0] ? formatMoney(summary.graded[0].estimate, summary.graded[0].currency) : 'No graded data'}</b>
            {summary.graded[0] && <small>{summary.graded[0].label} · {summary.graded[0].sampleSize} obs</small>}
          </div>
        </div>
      )}

      {summary.graded.length > 1 && (
        <details className="price-graded-details">
          <summary>Graded references by grade</summary>
          <ul>
            {summary.graded.slice(0, 8).map((row) => (
              <li key={row.label}>
                <span>{row.label}</span>
                <b>{formatMoney(row.estimate, row.currency)}</b>
                <small>{row.sampleSize} obs · {freshnessLabel(row)}</small>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Sparkline points={summary.history} currency={headline?.currency || 'USD'} />
      {summary.history.length === 1 && (
        <p className="price-estimate-note">Price history has one daily point so far; a trend line appears after more snapshots.</p>
      )}
      {summary.history.length === 0 && headline && (
        <p className="price-estimate-note">No daily price-history points for this variant yet.</p>
      )}
    </section>
  )
}
