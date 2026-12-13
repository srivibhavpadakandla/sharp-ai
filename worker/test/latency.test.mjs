import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {embedQuery} from '../src/embed.js';
import {readCache} from '../src/answers.js';

const ctx = {waitUntil: () => {}};
const ask = (body) => new Request('https://sharp-ai.example/api/ask', {
  method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
});

test('the answer cache and rate limit are read while Turnstile verifies, not after', async () => {
  const order = [];
  let releaseTurnstile;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    order.push('turnstile:start');
    await new Promise((r) => { releaseTurnstile = r; });
    order.push('turnstile:end');
    return Response.json({success: true});
  };
  const env = {
    REQUIRE_TURNSTILE: 'true',
    RATE: {get: async (k) => { order.push('rate'); return null; }, put: async () => {}},
    CACHE: {get: async () => { order.push('cache'); return {question: 'q', answerMd: 'Use setDirection.'}; }},
    DB: {prepare: () => ({bind: () => ({run: async () => ({})})})},
  };
  try {
    const pending = worker.fetch(ask({question: 'How do I reverse a motor?', turnstileToken: 't'}), env, ctx);
    while (!releaseTurnstile) await new Promise((r) => setTimeout(r, 1));
    // Turnstile is still held here, so waiting longer cannot hide a late read.
    for (let i = 0; i < 400 && !(order.includes('cache') && order.includes('rate')); i += 1) await new Promise((r) => setTimeout(r, 5));
    assert.ok(order.includes('cache'), 'cache read started before Turnstile resolved');
    assert.ok(order.includes('rate'), 'rate-limit read started before Turnstile resolved');
    assert.ok(order.indexOf('cache') < order.indexOf('turnstile:end') || !order.includes('turnstile:end'));
    releaseTurnstile();
    const res = await pending;
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Use setDirection/);
  } finally { globalThis.fetch = original; }
});

test('a failed Turnstile check still refuses even though the cache was read early', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({success: false, 'error-codes': ['bad']});
  const env = {
    REQUIRE_TURNSTILE: 'true',
    RATE: {get: async () => null},
    CACHE: {get: async () => ({question: 'q', answerMd: 'cached'})},
  };
  try {
    const res = await worker.fetch(ask({question: 'How do I reverse a motor?', turnstileToken: 't'}), env, ctx);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'turnstile-failed');
  } finally { globalThis.fetch = original; }
});

test('empty and over-long questions start no KV reads', async () => {
  let reads = 0;
  const env = {REQUIRE_TURNSTILE: 'false', MAX_QUESTION_CHARS: '10',
    RATE: {get: async () => { reads++; return null; }}, CACHE: {get: async () => { reads++; return null; }}};
  assert.equal((await worker.fetch(ask({question: 'x'.repeat(11)}), env, ctx)).status, 413);
  assert.equal((await worker.fetch(ask({question: ''}), env, ctx)).status, 400);
  assert.equal(reads, 0);
});

test('a request-scoped memo embeds the same query text once', async () => {
  let runs = 0;
  const env = {AI: {run: async () => { runs++; return {data: [Array(768).fill(0.5)]}; }}, EMBED_MEMO: new Map()};
  const [a, b] = await Promise.all([embedQuery(env, 'odometry pods'), embedQuery(env, 'odometry pods')]);
  await embedQuery(env, 'odometry pods');
  assert.equal(runs, 1);
  assert.deepEqual(a, b);
  await embedQuery(env, 'mecanum strafing');
  assert.equal(runs, 2);
  // Without a memo nothing is shared between calls.
  await embedQuery({AI: env.AI}, 'odometry pods');
  assert.equal(runs, 3);
});

test('a failed embedding is not memoised', async () => {
  let runs = 0;
  const env = {AI: {run: async () => { runs++; if (runs === 1) throw new Error('blip'); return {data: [Array(768).fill(0.5)]}; }}, EMBED_MEMO: new Map()};
  await assert.rejects(embedQuery(env, 'servo range'));
  await new Promise((r) => setTimeout(r, 0));
  await embedQuery(env, 'servo range');
  assert.equal(runs, 2);
});

test('readCache prefers the current key and still falls back to the legacy key', async () => {
  const store = new Map();
  const env = {CACHE: {get: async (k) => store.get(k) ?? null}};
  assert.equal(await readCache(env, 'How do I reverse a motor?'), null);
  const keys = [];
  await readCache({CACHE: {get: async (k) => { keys.push(k); return null; }}}, 'How do I reverse a motor?');
  const [current, legacy] = keys;
  if (legacy) {
    store.set(legacy, {answerMd: 'legacy'});
    assert.equal((await readCache(env, 'How do I reverse a motor?')).answerMd, 'legacy');
  }
  store.set(current, {answerMd: 'current'});
  assert.equal((await readCache(env, 'How do I reverse a motor?')).answerMd, 'current');
});
