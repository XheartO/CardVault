import { useEffect, useRef, useState } from 'react'
import { countUpValue, formatCount } from './liveCounts'

// Animated real count: ticks up (or down) to the new DB value with a subtle
// iridescent pulse on increase. Honors prefers-reduced-motion.
export function LiveCount({ value, className = '', countFromZero = false }) {
  const [display, setDisplay] = useState(() => (countFromZero && Number.isFinite(value) ? 0 : value))
  const [pulse, setPulse] = useState(false)
  const prev = useRef(countFromZero ? 0 : value)
  const raf = useRef(null)

  useEffect(() => {
    if (!Number.isFinite(value)) return undefined
    const from = Number.isFinite(prev.current) ? prev.current : value
    prev.current = value
    if (from === value) { setDisplay(value); return undefined }
    const reduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) { setDisplay(value); return undefined }
    if (value > from) {
      setPulse(true)
      setTimeout(() => setPulse(false), 1200)
    }
    const start = performance.now()
    const dur = 900
    const tick = (now) => {
      const t = (now - start) / dur
      setDisplay(countUpValue(from, value, t))
      if (t < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => { if (raf.current) cancelAnimationFrame(raf.current) }
  }, [value])

  return (
    <span className={`live-count${pulse ? ' live-pulse' : ''}${className ? ` ${className}` : ''}`} aria-label={Number.isFinite(value) ? formatCount(value) : undefined}>
      {formatCount(display)}
    </span>
  )
}

/** Pulsing LIVE dot — only rendered while polling is actually active. */
export function LiveDot({ live }) {
  if (!live) return null
  return (
    <span className="live-dot-wrap" role="status" aria-label="Counts updating live">
      <span className="live-dot" aria-hidden="true" /> LIVE
    </span>
  )
}
