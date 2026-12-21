// Founder insignia — one-of-one, server-granted (migration 0021).
// Distinct from Founding OG (season zero) and Beta (closed-beta tester):
// a black/gold shield with the IridesMint leaf vein and a founder star.

export function FounderMark({ size = 18 }) {
  return (
    <svg className="founder-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M16 2.5 27 6v9.2c0 6.8-4.4 11.6-11 14.3C9.4 26.8 5 22 5 15.2V6Z" fill="#09090d" stroke="#f5c542" strokeWidth="1.8" />
      <path d="M16 7.2c3.9 1.5 6.2 4.5 6.4 8.7-4.1-.2-7.2-2.2-8.8-5.8-.5-1.2.7-2.5 2.4-2.9Z" fill="#34d399" opacity=".92" />
      <path d="M11.2 22.6c2.2-5 5.6-9 10.2-12.1" fill="none" stroke="#f5c542" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m16 10.1 1.15 2.35 2.6.38-1.88 1.83.44 2.58L16 16.03l-2.31 1.21.44-2.58-1.88-1.83 2.6-.38Z" fill="#fff7d6" stroke="#f5c542" strokeWidth=".7" />
    </svg>
  )
}

export default function FounderBadge({ compact = false, className = '' }) {
  return (
    <span
      className={`founder-badge${compact ? ' founder-badge-compact' : ''}${className ? ` ${className}` : ''}`}
      title="Founder — creator of IridesMint"
      aria-label="Founder, creator of IridesMint"
    >
      <FounderMark size={compact ? 17 : 21} />
      <span className="founder-badge-text">Founder{!compact && <small>Creator of IridesMint</small>}</span>
    </span>
  )
}
