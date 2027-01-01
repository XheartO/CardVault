// PWA install plumbing: service-worker registration + install-prompt
// state helpers. Pure helpers are exported for tests; browser globals are
// only touched inside functions.

export const INSTALL_DISMISS_KEY = 'iridesmint-install-dismissed-at'
export const INSTALL_DISMISS_MS = 14 * 24 * 60 * 60 * 1000 // re-ask after 14 days

export function isStandalone(win = globalThis) {
  return Boolean(
    win.matchMedia?.('(display-mode: standalone)')?.matches
    || win.navigator?.standalone === true, // iOS Safari home-screen app
  )
}

export function isNativeShell(win = globalThis) {
  return Boolean(win.Capacitor?.isNativePlatform?.())
}

export function isIOS(win = globalThis) {
  const ua = win.navigator?.userAgent || ''
  // iPadOS 13+ reports as Macintosh with touch points.
  return /iphone|ipad|ipod/i.test(ua)
    || (/macintosh/i.test(ua) && (win.navigator?.maxTouchPoints || 0) > 1)
}

export function installDismissed(storage, now = Date.now()) {
  try {
    const at = Number(storage?.getItem(INSTALL_DISMISS_KEY))
    return Number.isFinite(at) && at > 0 && now - at < INSTALL_DISMISS_MS
  } catch {
    return false
  }
}

export function dismissInstall(storage, now = Date.now()) {
  try { storage?.setItem(INSTALL_DISMISS_KEY, String(now)) } catch { /* private mode */ }
}

// Show the install card only in a plain browser tab: never inside the
// installed PWA, never inside the Capacitor native shell, never right
// after a dismissal.
export function shouldOfferInstall({ win = globalThis, storage, now = Date.now() } = {}) {
  if (isStandalone(win) || isNativeShell(win)) return false
  return !installDismissed(storage, now)
}

export function registerServiceWorker() {
  if (!import.meta.env?.PROD) return
  if (!('serviceWorker' in navigator)) return
  if (!/^https:$/.test(window.location.protocol) && window.location.hostname !== 'localhost') return
  if (isNativeShell(window)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Offline shell is a progressive enhancement; never break the app.
    })
  })
}
