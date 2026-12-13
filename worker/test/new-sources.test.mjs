// Every indexed library has to count as FTC vocabulary, or a question about it
// that retrieves weakly is treated as off topic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../src/lib/topic.js';

test('questions about indexed libraries and tools are on topic at any score', () => {
  for (const q of ['next ftc commands', 'SolversLib command scheduler', 'solvers lib PIDF', 'how do I use MeepMeep',
    'open a log in AdvantageScope', 'EOCV-Sim setup', 'PaperVision export', 'OctoQuad example']) {
    assert.equal(classify(q, 0).kind, 'ftc', q);
  }
});
