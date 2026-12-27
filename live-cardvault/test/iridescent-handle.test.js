import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  IRIDESCENT_HANDLES, cleanUsername, isIridescentHandle, splitIridescentMentions,
} from '../src/iridescentHandle.js'

test('allowlist is exactly Travis two handles and nothing else', () => {
  assert.deepEqual([...IRIDESCENT_HANDLES], ['starboytravi', 'xhearto'])
})

test('only @starboytravi and @xhearto are iridescent', () => {
  assert.equal(isIridescentHandle('starboytravi'), true)
  assert.equal(isIridescentHandle('@starboytravi'), true)
  assert.equal(isIridescentHandle('xhearto'), true)
  assert.equal(isIridescentHandle('@XheartO'), true)
  assert.equal(isIridescentHandle('  @StarBoyTravi '), true)
  // Nobody else — not founders/OG/beta generically, not lookalikes.
  for (const other of ['sassyazgal', 'trevor', 'founder', 'starboytravi2', 'xheart', 'xheartoo', 'collector', '', null, undefined]) {
    assert.equal(isIridescentHandle(other), false, String(other))
  }
})

test('cleanUsername strips @ and whitespace only', () => {
  assert.equal(cleanUsername('@xhearto'), 'xhearto')
  assert.equal(cleanUsername(' starboytravi '), 'starboytravi')
  assert.equal(cleanUsername(null), '')
})

test('mentions split wraps only the two handles, preserving casing', () => {
  const parts = splitIridescentMentions('Offer from @XheartO and @sassyazgal, cc @starboytravi!')
  assert.deepEqual(parts.filter((p) => p.iridescent).map((p) => p.text), ['@XheartO', '@starboytravi'])
  assert.equal(parts.map((p) => p.text).join(''), 'Offer from @XheartO and @sassyazgal, cc @starboytravi!')
  assert.deepEqual(splitIridescentMentions('no handles here'), [{ text: 'no handles here', iridescent: false }])
})

test('HandleText component gates the effect on the allowlist', () => {
  const src = readFileSync(new URL('../src/HandleText.jsx', import.meta.url), 'utf8')
  assert.match(src, /isIridescentHandle\(clean\)/)
  assert.match(src, /iridescent-handle/)
  assert.doesNotMatch(src, /is_founder|is_og|is_beta/)
})

test('CSS has animated gradient, reduced-motion and forced-colors fallbacks', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.iridescent-handle\s*\{[^}]*background-clip:\s*text/)
  assert.match(css, /@keyframes iridescent-handle-shift/)
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.iridescent-handle\s*\{\s*animation:\s*none/)
  assert.match(css, /forced-colors: active/)
})
