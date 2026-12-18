import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Regression: Dec 18, 2026 Preview rendered blank because App.jsx used
// <CategoryChips> (and <SetHeatMap>) without importing them. A missing
// import is a runtime ReferenceError that blanks the whole app, and the
// bundler does not catch it. Every capitalized JSX tag must be imported
// or defined in the same file.
function jsxFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return jsxFiles(p)
    return name.endsWith('.jsx') ? [p] : []
  })
}

test('every capitalized JSX component is imported or defined in its file', () => {
  const problems = []
  for (const file of jsxFiles(new URL('../src', import.meta.url).pathname)) {
    const src = readFileSync(file, 'utf8')
    const defined = new Set()
    for (const m of src.matchAll(/import\s+(?:([A-Za-z_$][\w$]*)\s*,\s*)?(?:\{([^}]+)\}|([A-Za-z_$][\w$]*))\s+from/g)) {
      if (m[1]) defined.add(m[1])
      if (m[3]) defined.add(m[3])
      if (m[2]) for (const part of m[2].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop()?.trim()
        if (name) defined.add(name)
      }
    }
    for (const m of src.matchAll(/(?:function|class|const|let|var)\s+([A-Z][\w$]*)/g)) defined.add(m[1])
    for (const m of src.matchAll(/<([A-Z][\w$]*)(?=[\s/>])/g)) {
      if (!defined.has(m[1])) problems.push(`${file.split('/src/')[1]}: <${m[1]}> not imported/defined`)
    }
  }
  assert.deepEqual(problems, [])
})
