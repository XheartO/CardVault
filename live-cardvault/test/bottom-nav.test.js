import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
const nav = app.slice(app.indexOf('<nav className="bottom-nav"'))

test('bottom nav order: Home Explore Marketplace Scan Collection Messages Profile', () => {
  const labels = [...nav.matchAll(/<span>(Home|Explore|Marketplace|Scan|Collection|Messages|Profile)<\/span>/g)].map((m) => m[1])
  assert.deepEqual(labels, ['Home', 'Explore', 'Marketplace', 'Scan', 'Collection', 'Messages', 'Profile'])
})

test('marketplace and messages tabs route to existing views', () => {
  assert.match(nav, /onClick=\{\(\) => openMarketplace\('browse'\)\}/)
  assert.match(nav, /onClick=\{\(\) => goTab\('messages'\)\}/)
  assert.match(app, /tab === 'marketplace' && \(/)
  assert.match(app, /tab === 'messages' && \(/)
})

test('active states and unread badge on messages tab', () => {
  assert.match(nav, /tab === 'marketplace' \? 'active'/)
  assert.match(nav, /tab === 'messages' \? 'active '/)
  assert.match(nav, /unread > 0 && <span className="badge nav-badge">\{unread > 99 \? '99\+' : unread\}/)
  assert.match(nav, /aria-label=\{unread \? `Messages, \$\{unread\} unread` : 'Messages'\}/)
})

test('seven-tab nav stays compact on mobile', () => {
  assert.match(css, /\.bottom-nav button\{position:relative;min-width:0/)
  assert.match(css, /\.bottom-nav button span\{font-size:10px[^}]*white-space:nowrap/)
  assert.match(css, /\.bottom-nav \.scan-fab\{flex:0 0 60px/)
  assert.match(css, /\.bottom-nav \.nav-badge\{position:absolute/)
})

test('inner tabs shift outward for space around center Scan', () => {
  assert.match(css, /\.bottom-nav button:nth-child\(2\),\.bottom-nav button:nth-child\(3\)\{transform:translateX\(-5px\)\}/)
  assert.match(css, /\.bottom-nav button:nth-child\(5\),\.bottom-nav button:nth-child\(6\)\{transform:translateX\(5px\)\}/)
})
