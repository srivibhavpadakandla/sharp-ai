// NextFTC and SolversLib are indexed now, so questions about them must reach
// retrieval instead of the fixed "not indexed" refusal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
const re = new RegExp(src.match(/const UNINDEXED_LIBRARY = \/(.+)\/i;/)[1], 'i');

test('NextFTC and SolversLib questions are not refused as unindexed', () => {
  for (const q of ['How do I set up a NextFTC OpMode?', 'next ftc commands', 'SolversLib command scheduler', 'solvers lib PIDF']) {
    assert.equal(re.test(q), false, q);
  }
});

test('still-unindexed tools keep the deterministic refusal', () => {
  assert.equal(re.test('how do I use MeepMeep'), true);
  assert.equal(re.test('rr dashboard setup'), true);
});
