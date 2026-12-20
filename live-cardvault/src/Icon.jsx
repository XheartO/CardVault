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
  gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" /></>,
  userPlus: <><circle cx="10" cy="8" r="3.5" /><path d="M3.5 20c.8-3.5 3.4-5.5 6.5-5.5 1.4 0 2.7.4 3.8 1.2M18 14v6M15 17h6" /></>,
  money: <><circle cx="12" cy="12" r="9" /><path d="M12 6.5v11M15.2 8.2c-.7-.8-1.8-1.2-3.2-1.2-1.9 0-3.2 1-3.2 2.4 0 3.4 6.6 1.7 6.6 4.4 0 1.5-1.5 2.5-3.4 2.5-1.5 0-2.7-.6-3.4-1.5" /></>,
  tag: <><path d="M4 4h7l9 9-7 7-9-9z" /><circle cx="8.5" cy="8.5" r="1.4" /></>,
  bag: <><path d="M5 8h14l-1 12H6z" /><path d="M9 10V6a3 3 0 016 0v4" /></>,
  cart: <><path d="M3 4h2l2.4 11h10.8L20 8H7" /><circle cx="9" cy="20" r="1" /><circle cx="17" cy="20" r="1" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.8 3.3-6 6.5-6s5.7 2.2 6.5 6M16 5.2a3.5 3.5 0 010 6.1M18.5 14.6c1.7.8 2.7 2.5 3 5.4" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 119.5 4 6.8 6.8 0 0020 14.5z" />,
  box: <><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></>,
  card: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h4" /></>,
  sparkles: <><path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" /></>,
  gift: <><rect x="4" y="10" width="16" height="10" /><path d="M12 10v10M3 6h18v4H3zM12 6c-4 0-4.5-4-2.5-4S12 6 12 6zm0 0c4 0 4.5-4 2.5-4S12 6 12 6z" /></>,
  export: <><path d="M12 15V4M8 8l4-4 4 4" /><path d="M5 13v7h14v-7" /></>,
  crown: <path d="M4 18h16M5 18l-1.5-9L9 13l3-7 3 7 5.5-4L19 18z" />,
  photo: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M4 17l5-5 4 4 3-3 4 4" /><circle cx="15.5" cy="9.5" r="1" /></>,
}

export default function Icon({ name, size = 22 }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  )
}
