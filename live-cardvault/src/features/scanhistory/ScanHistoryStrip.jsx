import { useEffect, useState } from 'react'
import { getScanHistory, clearScanHistory, timeAgo } from './history.js'

/** Last 5 scans on this device so a card can be re-opened without searching. */
export default function ScanHistoryStrip({ userId, refreshKey = 0, onOpen }) {
  const [items, setItems] = useState(() => getScanHistory(userId))
  useEffect(() => { setItems(getScanHistory(userId)) }, [userId, refreshKey])
  if (!items.length) return null
  return (
    <section className="scan-history" aria-label="Recent scans">
      <div className="scan-history-head">
        <h2>Recent scans</h2>
        <button type="button" className="link-btn" onClick={() => { clearScanHistory(userId); setItems([]) }}>Clear</button>
      </div>
      <div className="scan-history-row">
        {items.map((it) => (
          <button key={it.cardId} type="button" className="scan-history-chip" onClick={() => onOpen(it.cardId)}
            aria-label={`Open ${it.name}${it.number ? ` number ${it.number}` : ''}`}>
            <b>{it.number ? `#${it.number} ` : ''}{it.name}</b>
            <span>{[it.setName, timeAgo(it.at)].filter(Boolean).join(' · ')}</span>
          </button>
        ))}
      </div>
      <p className="muted small">Saved on this device only.</p>
    </section>
  )
}
