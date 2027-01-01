// Decode the base64 PWA icons/splashes (scripts/pwa-assets-data.js) into
// public/ before every build. Binary PNG/JPG files cannot travel through
// the text-only GitHub snapshot push, so the assets ride as text and are
// materialized here; Vite then copies public/ into dist/ as usual.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PWA_ASSETS } from './pwa-assets-data.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
for (const [name, b64] of Object.entries(PWA_ASSETS)) {
  const dest = join(root, 'public', name)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, Buffer.from(b64, 'base64'))
}
console.log(`pwa assets: ${Object.keys(PWA_ASSETS).length} files -> public/`)
