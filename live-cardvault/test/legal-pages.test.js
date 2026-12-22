import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const legal = readFileSync(new URL('../src/LegalPages.jsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const gate = readFileSync(new URL('../src/MemberGate.jsx', import.meta.url), 'utf8')
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

test('public legal routes exist before member gate', () => {
  for (const route of ['/privacy', '/terms', '/support', '/delete-account', '/copyright']) assert.match(legal, new RegExp(route.replace('/', '\\/')))
  assert.match(app, /legalRouteFromPath\(window\.location\.pathname\)/)
  assert.ok(app.indexOf('legalRouteFromPath') < app.indexOf('Member-only gate'))
  assert.ok(vercel.rewrites?.some((r) => r.destination === '/index.html'))
})

test('beta and deletion honesty', () => {
  assert.match(legal, /catalog, prices, and features are still growing/)
  assert.match(legal, /purged after 90 days/)
  assert.match(legal, /Deletion is permanent/)
  assert.match(gate, /Season Zero beta — catalog and prices are still growing/)
  assert.match(app, /Delete Account/)
})
