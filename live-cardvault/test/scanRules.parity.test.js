// Client side of the shared OCR-number cases (worker side: worker/test_ocr_rules.py).
// 'core' cases must pass today. 'f4' cases are the Dec 9 patch 0001 parser
// rules: they run as todo until that patch is in the tree, then flip them to
// real tests by removing the todo flag below.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ocrNumber } from '../src/scanRules.js'

const { cases } = JSON.parse(readFileSync(new URL('./fixtures/ocr-number-cases.json', import.meta.url)))
const F4_LANDED = true // Dec 9 parser rules are in this tree (1b49493)

for (const c of cases) {
  const todo = c.tier === 'f4' && !F4_LANDED
  test(`ocrNumber(${JSON.stringify(c.text)}) -> ${c.number}`, { todo }, () => {
    assert.equal(ocrNumber(c.text), c.number)
  })
}
