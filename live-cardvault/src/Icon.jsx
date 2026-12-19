// One line-icon set, drawn for CardVault, so every control matches.
const PATHS = {
  home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  scan: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><rect x="8.5" y="7" width="7" height="10" rx="1" /></>,
  cards: <><rect x="8" y="3.5" width="12" height="16" rx="2" /><path d="M5 7v12a2 2 0 002 2h8" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6" /></>,
  chat: <path d="M4 5h16v11H11l-5 4v-4H4z" />,
  bell: <><path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15z" /><path d="M10 21h4" /></>,
  grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5" />,
  single: <rect x="6" y="3" width="12" height="18" rx="2" />,
  binder: <path d="M3 4h4v7H3zM10 4h4v7h-4zM17 4h4v7h-4zM3 14h4v7H3zM10 14h4v7h-4zM17 14h4v7h-4z" />,
  back: <path d="M15 5l-7 7 7 7" />,
  share: <><path d="M12 15V4M8 8l4-4 4 4" /><path d="M6 12H5v8h14v-8h-1" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />,
  bolt: <path d="M13 2L4 14h6l-1 8 9-12h-6z" />,
  refresh: <><path d="M20 12a8 8 0 11-2.3-5.6" /><path d="M20 3v5h-5" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.5" /></>,
  photo: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M4 17l5-5 4 4 3-3 4 4" /><circle cx="15.5" cy="9.5" r="1" /></>,
}

export default function Icon({ name, size = 22 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  )
}
