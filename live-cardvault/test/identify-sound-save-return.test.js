import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  IDENTIFY_TIERS, tierForValue, scanSoundEnabled, setScanSoundEnabled, playIdentifySound,
} from '../src/identifySound.js'

const scan = readFileSync(new URL('../src/ScanView.jsx', import.meta.url), 'utf8')
const detail = readFileSync(new URL('../src/CardDetail.jsx', import.meta.url), 'utf8')
const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')

test('tiers by estimated value, price pending = base', () => {
  assert.equal(tierForValue(null).id, 'base')
  assert.equal(tierForValue(undefined).id, 'base')
  assert.equal(tierForValue(0).id, 'base')
  assert.equal(tierForValue(9.99).id, 'base')
  assert.equal(tierForValue(10).id, 'bright')
  assert.equal(tierForValue(99.99).id, 'bright')
  assert.equal(tierForValue(100).id, 'sparkle')
  assert.equal(tierForValue(999.99).id, 'sparkle')
  assert.equal(tierForValue(1000).id, 'jackpot')
  assert.equal(tierForValue(25000).id, 'jackpot')
  assert.equal(IDENTIFY_TIERS.length, 4)
  // richer tiers have more notes
  assert.ok(IDENTIFY_TIERS[3].notes.length > IDENTIFY_TIERS[0].notes.length)
})

test('toggle defaults on, persists off', () => {
  const store = new Map()
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  assert.equal(scanSoundEnabled(storage), true)
  setScanSoundEnabled(false, storage)
  assert.equal(scanSoundEnabled(storage), false)
  setScanSoundEnabled(true, storage)
  assert.equal(scanSoundEnabled(storage), true)
})

test('muted toggle plays nothing; enabled synthesizes tier notes', () => {
  const store = new Map([['iridesmint_scan_sound', 'off']])
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
  assert.equal(playIdentifySound(5000, { storage, AudioContextCtor: class {} }), null)

  let oscillators = 0
  class FakeCtx {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {} }
    createOscillator() { oscillators += 1; return { type: '', frequency: {}, connect: (n) => n, start() {}, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (n) => n } }
  }
  store.set('iridesmint_scan_sound', 'on')
  const tier = playIdentifySound(150, { storage, AudioContextCtor: FakeCtx })
  assert.equal(tier.id, 'sparkle')
  assert.equal(oscillators, tier.notes.length)
})

test('save returns to scanner; edits/removes/errors do not', () => {
  assert.match(detail, /if \(!editing && onScanSaved\) onScanSaved\(card, \{ gradeCompany:/)
  assert.match(scan, /function handleScanSaved\(card, saved = \{\}\)/)
  assert.match(scan, /Saved \$\{name\} to your collection/)
  assert.match(scan, /setPhase\('camera'\)[\s\S]*resetSides\(\); setStatus\(''\)\s*\n\s*startCamera\(\)/)
  assert.equal((scan.match(/onScanSaved=\{handleScanSaved\}/g) || []).length, 2) // picked + viewing
})

test('sound on auto-identify and pick, toggle in scanner + settings', () => {
  assert.match(scan, /playIdentifyOnce\(c\)/) // picked candidate
  assert.match(scan, /Auto-identified result: chime once/)
  assert.match(scan, /Identify sound on/)
  assert.match(app, /Identify sound/)
  assert.match(app, /setScanSoundEnabled\(false\)/)
})

import { savedCardValue } from '../src/priceEstimate.js'
const bulk = readFileSync(new URL('../src/features/dec18/BulkScan.jsx', import.meta.url), 'utf8')

test('save chime values exact grade, never raw/adjacent', () => {
  const data = { observations: [
    { price: 50, currency: 'USD', condition_kind: 'raw' },
    { price: 5000, currency: 'USD', condition_kind: 'graded', grade_company: 'PSA', grade: '10' },
    { price: 800, currency: 'USD', condition_kind: 'graded', grade_company: 'PSA', grade: '9' },
  ], variants: [], history: [] }
  assert.equal(savedCardValue(data, {}), 50)
  assert.equal(savedCardValue(data, { gradeCompany: 'PSA', grade: '10' }), 5000)
  assert.equal(savedCardValue(data, { gradeCompany: 'PSA', grade: '8' }), null)
  assert.equal(savedCardValue(null, { gradeCompany: 'PSA', grade: '10' }), null)
})

test('save chime wired single + bulk, same toggle', () => {
  assert.match(scan, /playIdentifySound\(savedCardValue\(data, saved\)\)/)
  assert.match(bulk, /playIdentifySound\(Math\.max/)
})

import { unlockIdentifySound, _resetIdentifySoundForTests } from '../src/identifySound.js'

test('suspended context: notes schedule only after resume (autoplay policy)', async () => {
  _resetIdentifySoundForTests()
  let oscillators = 0
  class SuspendedCtx {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {} }
    resume() { this.state = 'running'; return Promise.resolve() }
    createOscillator() { oscillators += 1; return { type: '', frequency: {}, connect: (n) => n, start() {}, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (n) => n } }
  }
  const tier = playIdentifySound(null, { AudioContextCtor: SuspendedCtx })
  assert.equal(tier.id, 'base')
  assert.equal(oscillators, 0) // not stranded on frozen clock
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(oscillators, tier.notes.length)
  _resetIdentifySoundForTests()
})

test('unlock wired inside tap gestures before awaits', () => {
  assert.match(detail, /async function doSave\(\) \{\s*\n\s*unlockIdentifySound\(\)/)
  assert.match(scan, /async function onCapture\(\) \{\s*\n\s*unlockIdentifySound\(\)/)
  assert.match(bulk, /async function saveAll\(\) \{\s*\n\s*unlockIdentifySound\(\)/)
  assert.equal(typeof unlockIdentifySound, 'function')
})
