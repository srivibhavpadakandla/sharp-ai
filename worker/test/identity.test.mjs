import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const ctx = {waitUntil: () => {}};
const ask = (question) => new Request('https://sharp-ai.example/api/ask', {
  method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({question}),
});
// No AI, DB or model bindings: a question that reached retrieval would throw.
const env = {REQUIRE_TURNSTILE: 'false', RATE: {get: async () => null, put: async () => {}}};

for (const q of ['who made you', 'Who created you?', 'who are you', 'what are you?',
  'what model are you', 'are you chatgpt', 'what is sharp ai', 'who built this']) {
  test(`"${q}" gets the fixed identity reply without searching`, async () => {
    const res = await worker.fetch(ask(q), env, ctx);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.match(body, /Sharp AI/);
    assert.match(body, /not affiliated with/);
    assert.match(body, /made by \*\*Sharpe Face Robotics\*\*/);
    assert.match(body, /\]\(https:\/\/sharpftc\.pages\.dev\/what-we-use\)/, 'the sources link is absolute so answers render it');
    assert.doesNotMatch(body, /"citations":\[\{/);
  });
}

test('a robot question that mentions "you" is not treated as an identity question', async () => {
  const res = await worker.fetch(ask('who made you use mecanum wheels on this robot'), env, ctx);
  // It goes on to retrieval, which fails here for lack of bindings: anything but the canned reply.
  const body = await res.text();
  assert.doesNotMatch(body, /Sharpe Face Robotics/);
});
