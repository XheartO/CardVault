import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')

test('latest-sale pill is small and never overlaps the card name', () => {
  const rule = css.match(/\.spot-price\{align-self:flex-start[^}]*\}/)?.[0] || ''
  assert.match(rule, /font-size:10\.5px/)
  assert.match(rule, /padding:2px 7px/)
  assert.doesNotMatch(rule, /margin-top:-/)
  assert.match(css, /@media \(max-width:360px\)\{\.spot-price\{font-size:10px/)
  assert.match(css, /\.spot-name,\.spot-set\{max-width:100%;min-width:0\}/)
})
