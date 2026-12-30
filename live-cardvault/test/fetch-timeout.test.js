import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/supabase.js', import.meta.url), 'utf8')

test('network calls have hard timeouts (no infinite spinner)', () => {
  assert.match(src, /export async function fetchWithTimeout/)
  assert.match(src, /AbortController/)
  assert.match(src, /err\.code = 'timeout'/)
  // auth + REST paths go through the timeout wrapper
  assert.match(src, /fetchWithTimeout\(`\$\{BASE\}\$\{path\}`/)
  assert.match(src, /fetchWithTimeout\(`\$\{BASE\}\/rest\/v1\$\{path\}`/)
  assert.match(src, /fetchWithTimeout\(`\$\{BASE\}\/auth\/v1\/user`/)
  // idempotent GET retry once
  assert.match(src, /method !== 'GET'/)
})
