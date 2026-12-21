import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const progress = read('../src/Progress.jsx')
const styles = read('../src/styles.css')

test('badge toast sits above bottom nav, never over header or search', () => {
  assert.match(styles, /\.unlock-toast \{[^}]*top: auto;[^}]*bottom: calc\(92px \+ env\(safe-area-inset-bottom\)\)/)
  assert.doesNotMatch(styles, /\.unlock-toast \{[^}]*top: 10px/)
  assert.match(styles, /\.unlock-toast\{width:calc\(100% - 20px\);bottom:calc\(88px \+ env\(safe-area-inset-bottom\)\)/)
})

test('badge celebration keeps accessible dismiss and reduced motion', () => {
  assert.match(progress, /className="unlock-toast" role="status" aria-live="polite"/)
  assert.match(progress, /Badge unlocked/)
  assert.match(progress, /aria-label="Dismiss badge notification">OK<\/button>/)
  assert.match(styles, /\.unlock-toast \.btn-ghost\{[^}]*width:auto[^}]*min-height:44px/)
  assert.match(styles, /\.unlock-toast>div\{flex:1 1 auto;min-width:0\}/)
  assert.match(styles, /@media \(prefers-reduced-motion:reduce\)\{\.unlock-toast\{animation:none!important\}\}/)
})
