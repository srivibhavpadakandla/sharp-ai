import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import {verifyPartner} from '../src/partner.js';

// Not real keys: made up for this file, long enough to be accepted.
const KEY = 'test-partner-key-0123456789abcdefghij';
const OTHER = 'another-partner-key-0123456789abcdefg';
const env = {
  REQUIRE_TURNSTILE: 'true', FIREBASE_PROJECT_ID: 'telemark-e9159',
  SITE_ORIGIN: 'https://sharpftc.pages.dev',
  PARTNER_KEYS: `driveforge:${KEY}, other-site:${OTHER}`,
};
const ctx = {waitUntil: () => {}};
const ask = (body, key) => new Request('https://sharp-ai.example/api/ask', {
  method: 'POST',
  headers: {'content-type': 'application/json', ...(key ? {authorization: `Bearer ${key}`} : {})},
  body: JSON.stringify(body),
});

test('a partner server with its key is answered without a CAPTCHA', async () => {
  const response = await worker.fetch(ask({question: 'hello'}, KEY), env, ctx);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const stream = await response.text();
  assert.match(stream, /event: token/);
  assert.match(stream, /event: done/);
});

test('a wrong key is refused, and a CAPTCHA token beside it does not rescue it', async () => {
  const response = await worker.fetch(ask({question: 'hello', turnstileToken: 'anything'}, `${KEY}x`), env, ctx);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'partner-auth-failed');
});

test('a key is refused when no partner keys are configured', async () => {
  const response = await worker.fetch(ask({question: 'hello'}, KEY), {...env, PARTNER_KEYS: ''}, ctx);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'partner-auth-failed');
});

test('a request with no key still needs the CAPTCHA', async () => {
  const response = await worker.fetch(ask({question: 'hello'}), env, ctx);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'turnstile-failed');
});

test('each key names its own partner, and short or malformed entries are ignored', async () => {
  const request = (key) => new Request('https://sharp-ai.example/api/ask', {headers: {authorization: `Bearer ${key}`}});
  assert.deepEqual(await verifyPartner(env, request(KEY)), {ok: true, uid: 'partner:driveforge', partner: 'driveforge'});
  assert.deepEqual(await verifyPartner(env, request(OTHER)), {ok: true, uid: 'partner:other-site', partner: 'other-site'});
  assert.equal(await verifyPartner(env, new Request('https://sharp-ai.example/api/ask')), null);
  const weak = {PARTNER_KEYS: 'driveforge:short,Bad Name:' + KEY + ',:' + KEY};
  assert.deepEqual(await verifyPartner(weak, request('short')), {ok: false, reason: 'not-configured'});
  assert.deepEqual(await verifyPartner(weak, request(KEY)), {ok: false, reason: 'not-configured'});
});

test('a partner is metered as one bucket of its own, not by the address it calls from', async () => {
  const read = [];
  const RATE = {
    get: async (key) => { read.push(key); return key.startsWith('rl:d:') ? '2' : '0'; },
    put: async () => {},
  };
  const request = ask({question: 'How do I reverse a drive motor?'}, KEY);
  request.headers.set('cf-connecting-ip', '203.0.113.9');
  const response = await worker.fetch(request, {...env, RATE, RATE_PER_DAY_PARTNER: '2'}, ctx);
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), {error: 'rate-limited', scope: 'day', limit: 2});
  assert.equal(response.headers.get('retry-after'), '3600');
  const limitKeys = read.filter((key) => key.startsWith('rl:'));
  assert.equal(limitKeys.length, 2);
  for (const key of limitKeys) assert.match(key, /^rl:[md]:u:[0-9a-f]{24}:/, 'keyed on the partner, never on an IP hash');
});

test('a partner under its allowance gets the partner limit, not the public one', async () => {
  const RATE = {get: async (key) => (key.startsWith('rl:d:') ? '30' : '0'), put: async () => {}};
  // 30 already asked today: over the public 25, under the partner 150. Retrieval
  // has no bindings here, so anything but a 429 means the limit let it through.
  const response = await worker.fetch(ask({question: 'How do I reverse a drive motor?'}, KEY), {...env, RATE, RATE_PER_DAY: '25'}, ctx);
  assert.notEqual(response.status, 429);
});
