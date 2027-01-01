# IridesMint PWA (installable, no app-store account)

The web build is an installable Progressive Web App: same codebase as
Capacitor, but users add it to their home screen straight from the
browser — no Apple/Google developer account, no store review, no fees.

## How a user installs it

- **Android / Chrome:** open the site, tap **Install** on the
  "Install IridesMint" card (or browser menu → Install app).
- **iPhone / Safari:** open the site, tap **Share → Add to Home Screen**.
  The card in-app shows these steps; iOS has no install-prompt API.

Installed, it launches full-screen (standalone) with the iridescent leaf
icon and splash. Dismissing the card snoozes it for 14 days; it never
shows inside the installed app or the Capacitor native shell.

## Pieces

- `public/manifest.webmanifest` — name, standalone display, theme,
  192/512 + maskable icons.
- `public/sw.js` — service worker. Navigations network-first (fresh
  bundle always wins; cache is offline fallback only), same-origin
  static assets stale-while-revalidate, cross-origin API/storage
  untouched. Registered in production builds only (`src/pwa.js`).
- `src/InstallPrompt.jsx` — `beforeinstallprompt` capture + iOS steps.
- Icons/splashes: binary files cannot travel through the text-only
  GitHub snapshot push, so they ride base64 in
  `scripts/pwa-assets-data.js` and `scripts/generate-pwa-assets.mjs`
  (npm `prebuild`) decodes them into `public/icons/` + `public/splash/`
  before Vite copies `public/` to `dist/`. Source art:
  `resources/icon.png` / `resources/splash.png`.
- `index.html` — manifest/apple-touch links, iOS startup images, and a
  boot splash React replaces on first render.

## Caveats

- Installability needs HTTPS (Vercel Preview/Production both qualify).
  On Preview, the installed app points at the Preview origin.
- Camera/scan uses `getUserMedia` — works in installed PWAs on
  Android Chrome and iOS 14.3+ Safari home-screen apps; verify on a
  real phone before calling it proven.
- Offline = app shell only. Catalog/pricing/scans still need network;
  no API responses are cached.
