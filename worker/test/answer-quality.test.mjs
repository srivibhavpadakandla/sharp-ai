/** Faults seen in live answers on 2026-12-12. Each input is what the model sent. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAnswerSplitter, streamGemini, wantsSnippet} from '../src/gemini.js';
import {cleanSavedAnswer, endsMidSentence} from '../src/lib/markers.js';
import {createCitationRepair, createCitationTidy} from '../src/lib/cite-repair.js';
import {isResultsQuestion} from '../src/lib/results.js';
import {currentSeason} from '../src/lib/ftcscout.js';
import {isCodeRequest, validateCode} from '../src/codegen.js';
import {verifyCitations} from '../src/citecheck.js';
import {buildFtsQuery} from '../src/lib/query.js';

const SIZES = [1, 3, 7, 40, 1000];
const inPieces = (text, size, push) => {
  for (let i = 0; i < text.length; i += size) push(text.slice(i, i + size));
};
function split(text, size) {
  const s = createAnswerSplitter();
  let grounded = '', beyond = '';
  const add = (r) => {grounded += r.grounded; beyond += r.beyond;};
  inPieces(text, size, (piece) => add(s.push(piece)));
  add(s.end());
  return {grounded: grounded.trim(), beyond: beyond.trim()};
}

test('a misspelled BEYOND marker still separates advice from documentation', () => {
  for (const marker of ['===B==', '===BEEOND===', '===BETOND===', '===BEYOND===', '=== BEYOND ===', '===EYOND===']) {
    for (const size of SIZES) {
      const r = split(`===GROUNDED===\nCheck the fuse. It is 20 amps [7].\n\n${marker}\nCharge the battery first.`, size);
      assert.equal(r.grounded, 'Check the fuse. It is 20 amps [7].', `${marker} size ${size}`);
      assert.equal(r.beyond, 'Charge the battery first.', `${marker} size ${size}`);
    }
  }
});

test('a misspelled GROUNDED marker is removed', () => {
  for (const marker of ['===GROUNDED+==', '===GROUDED===', '===ROUNDED===']) {
    for (const size of SIZES) assert.equal(split(`${marker}\nReverse it in code. It works.`, size).grounded, 'Reverse it in code. It works.', `${marker} size ${size}`);
  }
});

test('stray symbols alone on the first line are dropped', () => {
  for (const noise of ['^', "'", '"']) {
    for (const size of SIZES) {
      const r = split(`===GROUNDED===${noise}\nThis is null. Assign it.\n===BEYOND===${noise}\nCheck the config.`, size);
      assert.deepEqual(r, {grounded: 'This is null. Assign it.', beyond: 'Check the config.'}, `${noise} size ${size}`);
    }
  }
});

test('code, comparisons and fences are not mistaken for markers or noise', () => {
  const body = '```java\nif (a == B) {\n  x = y == null;\n}\n```\nThat compares. Done.';
  for (const size of SIZES) assert.deepEqual(split(`===GROUNDED===\n${body}`, size), {grounded: body, beyond: ''}, `size ${size}`);
});

test('a saved answer shows only its documented half', () => {
  assert.equal(cleanSavedAnswer('===GROUNDED+==\nUse R503 [1].\n\n===B==\nAdvice.'), 'Use R503 [1].');
  assert.equal(cleanSavedAnswer('Plain answer [1].'), 'Plain answer [1].');
});

const cites = [
  {n: 1, sourceName: 'FTC Docs', headingPath: 'USB Port Selection Best Practices'},
  {n: 2, sourceName: 'FTC Cookbook', headingPath: 'Why to only use USB 3.0'},
  {n: 3, sourceName: 'FTC Docs', headingPath: 'ESD > What Steps (if any) help?'},
];
const repair = (text, size) => {
  const r = createCitationRepair(cites);
  let out = '';
  inPieces(text, size, (piece) => {out += r.push(piece);});
  return out + r.end();
};

test('section titles in parentheses become citation numbers', () => {
  for (const size of SIZES) {
    assert.equal(repair('Use USB 3.0 (FTC Docs — USB Port Selection Best Practices, FTC Cookbook — Why to only use USB 3.0). Next.', size), 'Use USB 3.0 [1, 2]. Next.');
    assert.equal(repair('Insulate it (FTC Docs — ESD > What Steps (if any) help?).', size), 'Insulate it [3].');
  }
});

test('ordinary parentheses are left exactly as written', () => {
  for (const text of ['Call `setPower(0.5)` (FTC Docs explains why) and (see [1]).', 'Open (unclosed FTC Docs', 'f(g(x)) (FTC Docs — Unknown page)']) {
    for (const size of SIZES) assert.equal(repair(text, size), text);
  }
});

test('asking for a TeleOp, autonomous or subsystem is a request for code', () => {
  for (const q of ['Write me a TeleOp for a mecanum drive with field centric control', 'make an autonomous that parks', 'create a lift subsystem', 'give me java for two servos']) assert.ok(isCodeRequest(q), q);
  for (const q of ['What points do you get in autonomous?', 'How long is the TeleOp period?', 'How many motors can I use?']) assert.ok(!isCodeRequest(q), q);
});

test('library calls shown in a retrieved section are not called invented', () => {
  const code = '```java\nfollower.followPath(path);\nfollower.teleportHome();\n```';
  assert.deepEqual(validateCode(code, 'follower.followPath(path) starts it').unknownMethods, ['teleportHome']);
});

test('citation check ignores link-only sources and reads code in sections', () => {
  const claim = 'Set the target with `setTargetPosition()` before choosing `RUN_TO_POSITION`, then call `setPower()` on the motor [1, 2].';
  const check = verifyCitations(claim, [{n: 1, chunkId: 'a'}, {n: 2, chunkId: 'b', mode: 'link'}],
    new Map([['a', '```java\nmotor.setTargetPosition(300);\nmotor.setMode(RunMode.RUN_TO_POSITION);\nmotor.setPower(1);\n```'], ['b', 'Encoders']]));
  assert.equal(check.checked, 1);
  assert.ok(check.ok, JSON.stringify(check));
});

test('citation check still flags a section about something else', () => {
  const check = verifyCitations('Set the target position before choosing the run mode, then give the motor power [1].', [{n: 1, chunkId: 'a'}], new Map([['a', 'Judges interview each team about outreach and their engineering notebook.']]));
  assert.equal(check.ok, false);
});

test('the season follows the calendar', () => {
  assert.equal(currentSeason(new Date('2026-12-12')), 2026);
  assert.equal(currentSeason(new Date('2027-05-01')), 2026);
  assert.equal(currentSeason(new Date('2027-09-10')), 2027);
});

test('scoring questions also search for the points table', () => {
  assert.match(buildFtsQuery('What points do you get in autonomous this season?'), /"values"/);
  assert.doesNotMatch(buildFtsQuery('what is a servo'), /"values"/);
});

const tidy = (text, size) => {
  const t = createCitationTidy();
  let out = '';
  inPieces(text, size, (piece) => {out += t.push(piece);});
  return out + t.end();
};

test('a citation list that only repeats the paragraph is dropped', () => {
  for (const size of SIZES) {
    assert.equal(tidy('Set it first [8]. Then power it [9]. [8, 9]\n\nNext [3].', size), 'Set it first [8]. Then power it [9].\n\nNext [3].');
    assert.equal(tidy('One [1].\n\n[1]', size).trim(), 'One [1].');
  }
});

test('a citation list with anything new is kept', () => {
  for (const size of SIZES) for (const text of ['Set it first [8]. Then power it. [8, 9]', 'Only here. [4]', 'A\n\n[2]']) assert.equal(tidy(text, size), text);
});

test('a citation never stays glued to a closing code fence', () => {
  const code = '```java\nint x = values[1];\nint[] a = b\n [1]\n```';
  for (const size of SIZES) assert.equal(tidy(`${code} [13]\n\nDone [2].`, size), `${code}\n\n[13]\n\nDone [2].`);
});

test('code is offered for software how-tos and not for rules or wiring', () => {
  const chunks = Array(3).fill({text: '```java\nmotor.setPower(1);\n```', excerptMode: 'full'});
  assert.ok(wantsSnippet('How do I read the IMU heading?', chunks));
  assert.ok(!wantsSnippet('How do I wire a motor?', chunks));
  assert.ok(!wantsSnippet('How do I read the IMU heading?', [{text: 'Prose only.'}]));
});

async function requests(env, reply) {
  const original = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    sent.push({model: String(url).match(/models\/([^:]+)/)[1], search: Boolean(body.tools), system: body.systemInstruction.parts[0].text});
    return reply(sent.at(-1));
  };
  try {for await (const _ of streamGemini({GEMINI_API_KEY: 'test', GEMINI_MODEL: 'main', GEMINI_DEEP_MODEL: 'main', GEMINI_FAST_MODEL: 'lite', ...env}, {question: 'q', chunks: []})) { /* drain */ }} finally {globalThis.fetch = original;}
  return sent;
}
const answered = () => new Response('data: {"candidates":[{"content":{"parts":[{"text":"An answer."}]}}]}\n\n');

test('search is off unless asked for, and the prompt does not claim it', async () => {
  const [off] = await requests({}, answered);
  assert.equal(off.search, false);
  assert.match(off.system, /cannot search the web/);
  assert.doesNotMatch(off.system, /@@WEB@@|Google Search/);
  const [on] = await requests({WEB_SEARCH: 'on'}, answered);
  assert.equal(on.search, true);
  assert.match(on.system, /You also have Google Search/);
});

test('a refused search request retries the same model without search', async () => {
  const sent = await requests({WEB_SEARCH: 'on'}, ({search}) => search ? new Response('quota', {status: 429}) : answered());
  assert.deepEqual(sent.map(({model, search}) => [model, search]), [['main', true], ['main', false]]);
});

test('a server error moves on to the lite model', async () => {
  const sent = await requests({}, ({model}) => model === 'lite' ? answered() : new Response('broken', {status: 500}));
  assert.deepEqual(sent.map(({model}) => model), ['main', 'lite']);
});

test('titles joined with commas and semicolons also become numbers', () => {
  for (const size of SIZES) assert.equal(repair('Hold it (FTC Docs, USB Port Selection Best Practices; FTC Cookbook, Why to only use USB 3.0).', size), 'Hold it [1, 2].');
});

test('winners are never left to the model, and awards still are', () => {
  for (const q of ['Who won the 2024 FTC world championship?', 'which team won worlds in 2023', 'winners of the FTC state championship']) assert.ok(isResultsQuestion(q), q);
  for (const q of ['who wins the Inspire Award in FTC', 'who won the world cup', 'how do I win a match in FTC', 'who is team 11212']) assert.ok(!isResultsQuestion(q), q);
});

test('an answer that stops on a bare word is recognised', () => {
  assert.ok(endsMidSentence('Teams commonly print mounting brackets for motors, servos, electrical'));
  for (const text of ['Use a worm gear to hold the arm in place [3]', 'It is done here and it works as expected.', '- a list item that has no full stop at the end of it', '```java\nint a = 1;\n```', 'Short']) assert.ok(!endsMidSentence(text), text);
});
