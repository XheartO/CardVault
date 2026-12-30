import { useEffect, useMemo, useRef, useState } from 'react'
import { getPriceEstimateData, fmtDate, requestPriceLookup, getPriceLookup, runCardSightPriceLookup, runPokeWalletPriceLookup } from './supabase'
import {
  compactPriceEstimate, formatMoney, freshnessLabel, summarizePriceEstimate, variantLabel,
} from './priceEstimate.js'
import { priceBadge } from './priceBadge.js'
import {
  shouldRequestPriceLookup, priceLookupStatusLabel, isPriceLookupTerminal,
  priceLookupPollDelay, PRICE_LOOKUP_MAX_POLLS,
} from './priceLookup.js'
import { hasStructuredPriceSource, isPokeWalletCategory } from './priceAdapters.js'
import { EMPTY_STATES } from './emptyStates.js'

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

function PriceBadge({ summary }) {
  const b = priceBadge(summary)
  if (!b) return null
  return <span className={`price-badge price-badge-${b.kind}${b.stale ? ' price-badge-stale' : ''}`} title={b.title}>{b.text}</span>
}

function SummaryMeta({ summary }) {
  if (!summary) return null
  return (
    <p className="price-estimate-meta">
      <PriceBadge summary={summary} /><br />
      {summary.confidence} confidence · {summary.sampleSize} observation{summary.sampleSize === 1 ? '' : 's'}
      {' · '}{freshnessLabel(summary)}
      {summary.unverified ? ' · unverified source data' : ' · verified'}
      <br />
      Basis: {summary.basisLabel || 'recorded observations'} · Source: {summary.sources.join(', ')}
      {summary.sources.some((src) => src.includes('PokéWallet')) && <> · Data by <a href="https://pokewallet.io" target="_blank" rel="noreferrer">PokéWallet</a></>}
      {summary.latestAt ? <> · Latest {fmtDate(new Date(summary.latestAt).toISOString())}</> : null}
    </p>
  )
}

/** Prominent price estimate for an identified scan / card detail.
 * `data` can be supplied by a batch caller; otherwise it is fetched. */
export default function PriceEstimate({ card, data: suppliedData = null, compact = false, fetchIfMissing = true, triggerLookup = false, scanSessionId = null, gradeCompany = null, grade = null }) {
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
    selectedGradeCompany: gradeCompany,
    selectedGrade: grade,
  }) : null), [data, selectedVariantId, gradeCompany, grade])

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
    // Enqueue (deduped/cached server-side); the worker or CardSight Edge
    // Function fetches and writes server-side, then we refetch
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
        // Server-only price writes (migration 0037): the browser never
        // submits observations. Structured-source cards are completed
        // by the price-lookup worker — poll the job. Everything else
        // runs CardSight server-side via the Edge Function.
        let done = null
        if (hasStructuredPriceSource(card)) {
          for (let attempt = 0; attempt < PRICE_LOOKUP_MAX_POLLS && live; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, priceLookupPollDelay(attempt)))
            if (!live) return
            done = await getPriceLookup(job.job_id).catch(() => null)
            if (!done || isPriceLookupTerminal(done)) break
            setLookupJob(done)
          }
          if (!done || !isPriceLookupTerminal(done)) done = { job_id: job.job_id, status: 'failed' }
        } else if (isPokeWalletCategory(card.category)) {
          // Digimon / Flesh and Blood: PokéWallet free tier, exact
          // finish, server-side. Null = key not configured yet
          // (gated disabled) — fall back to CardSight exactly as
          // before; a completed no_source (finish not priced) is
          // honest Price pending, never a borrowed variant.
          done = await runPokeWalletPriceLookup(job.job_id).catch(() => null)
          if (!live) return
          if (!done) done = await runCardSightPriceLookup(job.job_id).catch(() => null)
        } else {
          done = await runCardSightPriceLookup(job.job_id).catch(() => null)
          if (!live) return
          if (!done) done = { job_id: job.job_id, status: 'failed' }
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
        {compactSummary.priced && <PriceBadge summary={summary.headline} />}
        <span>{compactSummary.priced ? `${compactSummary.label} · ${compactSummary.detail}` : compactSummary.detail}</span>
      </span>
    )
  }

  return (
    <section className={`price-estimate${headline ? '' : ' price-estimate-pending'}`} aria-label="Price estimate">
      <div className="price-estimate-top">
        <div>
          <p className="price-estimate-kicker">
            {headline?.kind === 'graded'
              ? `${headline.label} estimated value`
              : gradeCompany && grade
                ? `${gradeCompany} ${grade} price pending`
                : 'Estimated raw value'}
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
          {headline.kind === 'graded' && !summary.raw && !(gradeCompany && grade) && (
            <p className="price-estimate-note">No raw estimate yet — this {headline.label} reference is not the value of an ungraded copy.</p>
          )}
        </>
      ) : (
        <>
          <p className="price-estimate-range"><b>No recent sales yet.</b> {summary.pendingReason}</p>
          <p className="price-estimate-meta">A live price check runs automatically after a scan. Categories without a structured source stay pending rather than borrowing another variant’s price — IridesMint will not invent a value.</p>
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
                {option.label}{option.isDefault ? ' (default)' : ''} — {option.priced ? `${formatMoney(option.estimate, option.currency)} ${option.kind === 'graded' ? option.gradeLabel : 'raw'}` : 'price pending'}
              </option>
            ))}
          </select>
          <p className="price-estimate-note">Changing variant changes the estimate. A parallel never borrows the default variant’s price.</p>
        </div>
      )}

      <div className="price-grade-ladder" aria-label="Raw and PSA grade prices">
        <div className="price-grade-ladder-head">
          <h3>Raw to PSA 10</h3>
          <span>Exact grade only — no adjacent-grade borrowing</span>
        </div>
        <ul>
          <li className={!gradeCompany ? 'on' : ''}>
            <span>Raw</span>
            <b>{summary.raw ? formatMoney(summary.raw.estimate, summary.raw.currency) : 'Price pending'}</b>
            <small>{summary.raw
              ? `${summary.raw.sampleSize} obs · ${summary.raw.confidence} · ${freshnessLabel(summary.raw)} · ${summary.raw.sources.join(', ')}`
              : 'No exact raw observations for this variant yet'}</small>
          </li>
          {summary.psaLadder.map(({ grade: psaGrade, label, summary: gradeSummary }) => (
            <li key={label} className={summary.selectedGradeCompany === 'PSA' && summary.selectedGrade === psaGrade ? 'on' : ''}>
              <span>{label}</span>
              <b>{gradeSummary ? formatMoney(gradeSummary.estimate, gradeSummary.currency) : 'Price pending'}</b>
              <small>{gradeSummary
                ? `${gradeSummary.sampleSize} obs · ${gradeSummary.confidence} · ${freshnessLabel(gradeSummary)} · ${gradeSummary.sources.join(', ')}`
                : `No exact ${label} observations for this variant yet`}</small>
            </li>
          ))}
        </ul>
      </div>

      {summary.graded.some((row) => row.gradeCompany !== 'PSA' || !summary.psaLadder.some((rung) => rung.grade === row.grade)) && (
        <details className="price-graded-details">
          <summary>Other graded references by exact grade</summary>
          <ul>
            {summary.graded
              .filter((row) => row.gradeCompany !== 'PSA' || !summary.psaLadder.some((rung) => rung.grade === row.grade))
              .map((row) => (
                <li key={row.label}>
                  <span>{row.label}</span>
                  <b>{formatMoney(row.estimate, row.currency)}</b>
                  <small>{row.sampleSize} obs · {row.confidence} · {freshnessLabel(row)} · {row.sources.join(', ')}</small>
                </li>
              ))}
          </ul>
        </details>
      )}

      <Sparkline points={summary.history} currency={headline?.currency || 'USD'} />
      {summary.history.length === 1 && (
        <p className="price-estimate-note">Price history has one daily point so far; a trend line appears after more snapshots.</p>
      )}
      {summary.history.length === 0 && (
        <p className="price-estimate-note">{EMPTY_STATES.noPriceHistory}</p>
      )}
    </section>
  )
}
