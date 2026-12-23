import { useEffect, useState } from 'react'
import { getCardSightUsage } from '../../supabase'
import { quotaState, monthlyCap } from '../../../supabase/functions/cardsight-price-lookup/quota.js'

/** Founder-only: CardSight calls used this month vs the free tier. */
export default function CardSightMeter() {
  const [usage, setUsage] = useState(null)
  useEffect(() => {
    let live = true
    getCardSightUsage().then((u) => { if (live && u && typeof u.calls === 'number') setUsage(u) }).catch(() => {})
    return () => { live = false }
  }, [])
  if (!usage) return null // not a founder, or 0030 not applied yet: show nothing
  const q = quotaState({ calls: usage.calls, cap: monthlyCap(null) })
  return (
    <section className={`cs-meter cs-${q.level}`} aria-label="CardSight usage this month">
      <div className="cs-meter-head"><b>CardSight calls</b><span>{q.calls} / {q.cap}</span></div>
      <div className="cs-meter-bar" role="progressbar" aria-valuemin="0" aria-valuemax={q.cap} aria-valuenow={q.calls}>
        <span style={{ width: `${q.pct}%` }} />
        <i style={{ left: `${(q.pauseAt / q.cap) * 100}%` }} aria-hidden="true" />
      </div>
      <p className="muted small">
        {q.paused
          ? `Paused at ${q.pauseAt} — cards without a free source show “Price pending” until next month.`
          : `${q.remainingBeforePause} calls left before lookups pause at ${q.pauseAt} (90%). Resets monthly (UTC).`}
      </p>
    </section>
  )
}
