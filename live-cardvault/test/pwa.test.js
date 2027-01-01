import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import {
  INSTALL_DISMISS_MS, dismissInstall, installDismissed, isIOS, shouldOfferInstall,
} from '../src/pwa.js'
import { PWA_ASSETS } from '../scripts/pwa-assets-data.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('manifest makes IridesMint installable standalone', () => {
  const m = JSON.parse(read('public/manifest.webmanifest'))
  assert.equal(m.short_name, 'IridesMint')
  assert.equal(m.display, 'standalone')
  assert.equal(m.start_url, '/?source=pwa')
  assert.equal(m.scope, '/')
  assert.equal(m.background_color, '#050507')
  const sizes = m.icons.map((i) => `${i.sizes}:${i.purpose}`)
  assert.ok(sizes.includes('192x192:any'))
  assert.ok(sizes.includes('512x512:any'))
  assert.ok(sizes.includes('512x512:maskable'))
  for (const icon of m.icons) assert.ok(PWA_ASSETS[icon.src.slice(1)], icon.src)
})

test('index.html links manifest, apple icon/splash, boot splash', () => {
  const html = read('index.html')
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/)
  assert.match(html, /apple-touch-icon/)
  assert.match(html, /apple-mobile-web-app-capable/)
  assert.match(html, /apple-touch-startup-image/)
  assert.match(html, /Point, shoot, slabracadabra\./)
  assert.match(html, /\/icons\/icon-512\.png/)
})

test('pwa assets decode to real png/jpeg bytes at declared sizes', () => {
  const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)]
  assert.deepEqual(pngSize(Buffer.from(PWA_ASSETS['icons/icon-192.png'], 'base64')), [192, 192])
  assert.deepEqual(pngSize(Buffer.from(PWA_ASSETS['icons/icon-512.png'], 'base64')), [512, 512])
  assert.deepEqual(pngSize(Buffer.from(PWA_ASSETS['icons/icon-maskable-512.png'], 'base64')), [512, 512])
  assert.deepEqual(pngSize(Buffer.from(PWA_ASSETS['icons/apple-touch-icon.png'], 'base64')), [180, 180])
  const splash = Buffer.from(PWA_ASSETS['splash/apple-splash-1170x2532.jpg'], 'base64')
  assert.equal(splash[0], 0xff); assert.equal(splash[1], 0xd8) // JPEG SOI
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.scripts.prebuild, /generate-pwa-assets/)
  assert.ok(existsSync(new URL('../scripts/generate-pwa-assets.mjs', import.meta.url)))
})

test('service worker: network-first nav, cross-origin untouched', () => {
  const sw = read('public/sw.js')
  assert.match(sw, /request\.mode === 'navigate'/)
  assert.match(sw, /url\.origin !== self\.location\.origin/)
  assert.match(sw, /cache\.addAll\(SHELL\)/)
  assert.match(sw, /skipWaiting/)
  const main = read('src/main.jsx')
  assert.match(main, /registerServiceWorker\(\)/)
  assert.match(main, /<InstallPrompt \/>/)
})

test('install prompt gating: standalone/native/dismissed hidden', () => {
  const store = new Map()
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  }
  const browser = { matchMedia: () => ({ matches: false }), navigator: { userAgent: 'Android Chrome' } }
  assert.equal(shouldOfferInstall({ win: browser, storage }), true)
  const standalone = { matchMedia: () => ({ matches: true }), navigator: {} }
  assert.equal(shouldOfferInstall({ win: standalone, storage }), false)
  const native = { ...browser, Capacitor: { isNativePlatform: () => true } }
  assert.equal(shouldOfferInstall({ win: native, storage }), false)
  dismissInstall(storage, 1000)
  assert.equal(installDismissed(storage, 1000 + INSTALL_DISMISS_MS - 1), true)
  assert.equal(installDismissed(storage, 1000 + INSTALL_DISMISS_MS + 1), false)
  assert.equal(isIOS({ navigator: { userAgent: 'iPhone Safari' } }), true)
  assert.equal(isIOS(browser), false)
  const prompt = read('src/InstallPrompt.jsx')
  assert.match(prompt, /beforeinstallprompt/)
  assert.match(prompt, /Add to Home Screen/)
  assert.match(prompt, /appinstalled/)
})
