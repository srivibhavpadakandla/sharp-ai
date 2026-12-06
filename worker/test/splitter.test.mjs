/**
 * The answer splitter, and the rule-8a gate inside it.
 *
 * This exists because the gate was wrong three separate ways before it was
 * right, and every one of them only showed up when the text arrived in small
 * pieces — which is the only way it ever arrives in production. Each case is
 * therefore run at several chunk sizes, including one character at a time.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnswerSplitter, createBeyondSanitizer, streamGemini } from '../src/gemini.js';

/** Feed text through the splitter in fixed-size pieces, as the model streams it. */
function split(text, chunk) {
  const s = createAnswerSplitter();
  let grounded = '';
  let beyond = '';
  for (let i = 0; i < text.length; i += chunk) {
    const r = s.push(text.slice(i, i + chunk));
    grounded += r.grounded;
    beyond += r.beyond;
  }
  const e = s.end();
  return { grounded: (grounded + e.grounded).trim(), beyond: (beyond + e.beyond).trim() };
}

const CHUNKS = [1, 3, 7, 40, 1000];
const eachChunk = (text, check) => {
  for (const c of CHUNKS) check(split(text, c), c);
};

test('drops an opener that only describes the index', () => {
  eachChunk(
    'The indexed documentation does not contain information about Dune. Frank Herbert wrote it.',
    (r, c) => assert.equal(r.grounded, 'Frank Herbert wrote it.', `chunk ${c}`),
  );
});

test('drops it when the answer lives past the BEYOND marker', () => {
  // The shape of an off-topic reply: the grounded half is the deflection and
  // nothing else, so the grounded half should end up empty.
  eachChunk(
    'The documentation does not cover geography. ===BEYOND=== Paris.',
    (r, c) => {
      assert.equal(r.grounded, '', `chunk ${c}`);
      assert.equal(r.beyond, 'Paris.', `chunk ${c}`);
    },
  );
});

test('keeps a sentence that carries a real contrast', () => {
  const t = 'The documentation does not cover brushless motors, but it does establish 12V limits. So plan for that.';
  eachChunk(t, (r, c) => assert.equal(r.grounded, t, `chunk ${c}`));
});

test('keeps a legitimate mention that is not the opener', () => {
  // Rule 5 requires saying when the manual does not state a figure. Only the
  // first sentence is eligible for removal.
  const t = 'Use a 40:1 gearbox for the lift. The documentation does not state a torque figure.';
  eachChunk(t, (r, c) => assert.equal(r.grounded, t, `chunk ${c}`));
});

test('keeps it when it is the entire answer', () => {
  const t = 'The documentation does not cover this.';
  eachChunk(t, (r, c) => assert.equal(r.grounded, t, `chunk ${c}`));
});

test('leaves an ordinary answer untouched', () => {
  const t = 'R102 limits the starting configuration to an 18 inch cube. Check it in the sizing tool.';
  eachChunk(t, (r, c) => assert.equal(r.grounded, t, `chunk ${c}`));
});

test('a decimal in the first sentence is not a sentence end', () => {
  const t = 'POLLEN are 2.8 in. balls. Size the intake for variation.';
  eachChunk(t, (r, c) => assert.equal(r.grounded, t, `chunk ${c}`));
});

test('still strips the leading GROUNDED marker', () => {
  eachChunk(
    '===GROUNDED===\nR102 is the sizing rule. It is unchanged this season.',
    (r, c) => assert.equal(r.grounded, 'R102 is the sizing rule. It is unchanged this season.', `chunk ${c}`),
  );
});

test('citations never cross into the ungrounded half', () => {
  const r = split('Grounded claim. ===BEYOND=== Unsupported [3] thought.', 5);
  assert.match(r.beyond, /Unsupported/);
});

test('answer falls back to flash-lite when the main model has no quota', async () => {
  const originalFetch = globalThis.fetch;
  const models = [];
  let actualModel = null;
  globalThis.fetch = async (url, options) => {
    models.push(new URL(url).pathname.split('/').pop());
    const request = JSON.parse(options.body);
    assert.equal(request.tools, undefined);
    if (models.length === 1) {
      return new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), { status: 429 });
    }
    return new Response('data: {"candidates":[{"content":{"parts":[{"text":"A cited answer."}]}}]}\n\n', {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  try {
    let answer = '';
    for await (const text of streamGemini({
      GEMINI_API_KEY: 'test', GEMINI_MODEL: 'main', GEMINI_FAST_MODEL: 'lite',
      DEEP_ROUTING: 'off', WEB_SEARCH: 'off',
    }, { question: 'FTC IMU yaw', chunks: [], onModel: (model) => { actualModel = model; } })) answer += text;
    assert.equal(answer, 'A cited answer.');
    assert.equal(actualModel, 'lite');
    assert.deepEqual(models, ['main:streamGenerateContent', 'lite:streamGenerateContent']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('strips the malformed grounded header observed in production at every chunk size', () => {
  eachChunk('===GROUNDED+==\nUse setDirection to reverse the motor.',
    (r, c) => assert.equal(r.grounded, 'Use setDirection to reverse the motor.', `chunk ${c}`));
});

test('uncited reasoning strips prose citations across chunks while preserving Java arrays and code blocks', () => {
  const input = 'Try this [3].\nUse motors[0] and `values[1]`.\n```java\nint[] a = new int[3];\nint x = a[0];\n```\nThen test [1, 2].';
  for (const size of CHUNKS) {
    const filter = createBeyondSanitizer();
    let output = '';
    for (let i = 0; i < input.length; i += size) output += filter.push(input.slice(i, i + size));
    output += filter.end();
    assert.equal(output, input.replace(' [3]', ' ').replace(' [1, 2]', ' '), `chunk ${size}`);
  }
});

test('observed two-equals markers never blend uncited reasoning into grounded text', () => {
  for (const grounded of ['===GROUNDED==', '===GROUNDED===', '===GROUNDED+==']) {
    for (const beyond of ['===BEYOND==', '===BEYOND===']) eachChunk(`${grounded}\nSupported fact [1].\n\n${beyond}\nUnverified suggestion.`, (r, c) => {
      assert.equal(r.grounded, 'Supported fact [1].', `chunk ${c}`);
      assert.equal(r.beyond, 'Unverified suggestion.', `chunk ${c}`);
    });
  }
});

test('markers without their closing === are still stripped', async () => {
  const { createAnswerSplitter } = await import('../src/gemini.js');
  const sp = createAnswerSplitter();
  const parts = ['===GROUNDED The scheduler is static, so reset it in init [1]. ', 'Then call run() each loop [1].\n\n===BEYOND ', 'Forgetting run() is a common bug.'];
  let g = '', b = '';
  for (const p of parts) { const r = sp.push(p); g += r.grounded; b += r.beyond; }
  const e = sp.end(); g += e.grounded; b += e.beyond;
  assert.ok(!g.includes('==='), g);
  assert.ok(!b.includes('==='), b);
  assert.match(g, /^The scheduler is static/);
  assert.match(b.trim(), /^Forgetting run\(\)/);
});
