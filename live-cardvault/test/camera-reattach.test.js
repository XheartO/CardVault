import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const scan = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')

// Dec 29 bug: save-return/rescan/retry call startCamera() in the same tick
// as setPhase('camera') while the <video> is still unmounted. If
// getUserMedia resolved before the viewfinder rendered, the stream was
// stored but never attached -> black camera, no error.
test('stream re-attaches when viewfinder remounts', () => {
  assert.match(scan, /function attachStream\(\)/)
  assert.match(scan, /if \(video\.srcObject !== stream\) video\.srcObject = stream/)
  assert.match(scan, /video\.play\?\.\(\)\.catch/)
  // attach attempted right after getUserMedia resolves...
  assert.match(scan, /streamRef\.current = stream[\s\S]{0,400}attachStream\(\)/)
  // ...and again on every render where the viewfinder is shown
  assert.match(scan, /if \(phase === 'camera' && scanMode === 'single' && !camError\) attachStream\(\)/)
})

test('stale camera requests cannot clobber a newer stream', () => {
  assert.match(scan, /const gen = \+\+camGenRef\.current/)
  assert.match(scan, /if \(gen !== camGenRef\.current\) \{ stream\.getTracks\(\)\.forEach\(\(t\) => t\.stop\(\)\); return \}/)
  assert.match(scan, /camGenRef\.current \+= 1; streamRef\.current\?\.getTracks\(\)\.forEach/)
})
