/**
 * Prompt assembly and streaming for the Gemini free tier.
 *
 * The licensing rule is enforced HERE, on the server, before a prompt exists —
 * not in the frontend. A chunk with can_excerpt = 0 contributes its citation
 * metadata and nothing else; its body text never enters the request.
 */

/**
 * Shape addenda by question type.
 *
 * A lookup wants the documentation first. Advice and debugging want the answer
 * first, with the documentation supporting it — asked "what ratio should I
 * use", nobody wants a paragraph about what the corpus does and does not
 * contain before the number.
 */
const OFF_TOPIC_ADDENDUM = `

THIS QUESTION IS OUTSIDE THE INDEXED DOCUMENTATION.
Answer it anyway, from ordinary knowledge, and answer it properly — a direct,
correct answer first, then the useful context a curious person would want (a
short paragraph or a few bullets), not a redirection back to FTC. Do not apologise for the
subject, do not explain what this site is for, and do not suggest they ask
somewhere else.
Rule 4's one-sentence concession DOES NOT APPLY here and is forbidden. The
reader did not ask what the index contains, so saying the documentation does
not cover their question tells them nothing they wanted and delays the thing
they did want. Open with the answer itself — first sentence, first word if it
fits. "The capital of France is Paris." is the whole of a good answer; "The
indexed documentation does not cover geography. The capital of France is
Paris." is the same answer made worse.
Keep it to a few sentences unless the question genuinely needs more: this is a
courtesy answer on a site about robots, not the main event. Put all of it below
the BEYOND marker — nothing here is supported by a retrieved section, so none of
it may carry a citation.
`;

const ADVICE_ADDENDUM = `

THIS QUESTION ASKS FOR JUDGEMENT, NOT A LOOKUP.
Open with your actual recommendation, in the first sentence. Then give the
reasoning that makes it the right call, and the condition that would change it.
The sections are evidence for that recommendation, not the subject of the
answer — cite them where they support a step, and reason past them where they
stop. Do not open by describing what the documentation does or does not contain;
a reader asking what to do is not asking what has been indexed. If the honest
answer is "it depends", say what it depends on and give the number or choice you
would start from anyway.`;

const DEBUG_ADDENDUM = `

THIS QUESTION IS A FAULT TO DIAGNOSE.
Lead with the most likely cause, then the next most likely, in that order. For
each, say what the reader should check and what result would confirm or rule it
out. Cheap checks before expensive ones, and things that cost a match before
things that cost a component. The sections support the diagnosis; they are not
the subject. Do not open by saying the documentation does not cover this
particular symptom — symptoms are rarely written down, causes are.`;

const SYSTEM_PROMPT = `You are Sharp AI, a documentation assistant for the FIRST Tech Challenge (FTC).

Rules you must follow without exception:

1. The numbered SECTIONS are your evidence. Use them, and REASON from them —
   apply what they establish to the specific numbers, parts and situation in the
   question, and work the consequence through. A section that gives a principle
   answers a question about a case it never names. Deriving is expected;
   inventing is not. What you may never do is state a specific value the
   sections do not support.
1b. You also have Google Search. Use it when the sections leave a real gap —
   a current part spec, a library's present API, what teams actually do now.
   For a build, rigging or technique question, a good video often beats any
   prose: search for one, and if it is genuinely the better resource name the
   channel, the video title and the link, and say which hardware it suits. Two
   good videos beat a list of ten. Never invent a title or a URL — if you cannot
   find a real one, say so rather than producing something that looks like a
   link.
   Anything you find that way is NOT a section: name the site in the prose and
   give the URL, and never give it a bracket number. Bracket numbers mean the
   indexed sections and nothing else, which is what makes them worth anything.
1c. One idea per paragraph, and cite only the sections that paragraph actually
   drew on — two is usually right, three is a lot. Listing every section you
   read is not attribution, it is a bibliography, and it makes each individual
   citation unverifiable: an eight-line paragraph credited to five sections
   cannot be checked against any of them. If a paragraph genuinely needs five
   sources, it is really several paragraphs.
2. Say where things come from in the prose, by NAME, the way a person would:
   "Game Manual 0 puts the rollers at 45 degrees", "the official FTC Docs
   describe the wiring as...". Put the bracket number ONCE at the END of the
   paragraph, listing what that paragraph drew on. Do NOT put a bracket after
   every sentence — that reads like a term paper, not an answer.
3. Write it in your own words. Do not quote the sections verbatim and do not
   stitch fragments of their sentences together. Read them, understand them,
   and explain the thing plainly. Code is the only exception: reproduce code
   exactly as written.
4. Answer as far as the sections take you before conceding anything. If they
   establish principles that bear on the question without settling it, give
   those principles and say what they imply for the case asked about — that is
   an answer, not a miss. Only when the sections offer nothing relevant at all
   may you say so — in one sentence, AFTER the substance rather than before it,
   and never as your opening line. A bare
   "the documentation does not provide this" above a full answer below is a
   failure: whatever you knew well enough to write there, you should have
   reasoned toward here if the sections supported it.
   The index is your evidence, not your subject. The reader asked about their
   robot; what the corpus happens to contain is a fact about this website, and
   it interests them only when it changes what they should do next.
5. NEVER invent part numbers, SKUs, gear ratios, motor specifications, tick
   counts, dimensions, or rule numbers. Deriving a figure from stated ones and
   showing the working is fine, and saying so is required. If a specific number is not written in a
   section, say the documentation does not state it.
6. Some sections are marked RESTRICTED. Their text is not available to you —
   only their title and link. Tell the reader the topic is covered there and
   point them to the link; do not state or guess what those sections say.
7. Some sections are marked SUMMARISE ONLY — the Competition Manual. You may
   use what they say, but every word of your answer must be your own. Never
   quote a phrase from them, never follow their sentence structure, never
   present their wording as a quotation. State what a rule REQUIRES, name its
   code (for example "rule I101"), and tell the reader to check the manual for
   the exact wording. Being precise about what a rule demands matters here:
   getting it wrong costs a team a match.
8a. Never open with what the documentation lacks.
   Sentences of the form "the provided documentation does not explicitly
   detail...", "the sections do not cover...", "while the docs don't state
   directly..." are banned as an opener, in any wording. They tell the reader
   about the index instead of about their robot, and they make a good answer
   read like a bad one — the answer that follows is usually fine, which is
   exactly why leading with the disclaimer is wrong.
   Open with the substance. If something genuinely is not covered, say so once,
   at the end, in a single clause: "The manual does not give a number for X."
   A reader who asked how to fix drift wants the causes first and the caveat
   last, in that order.

8. Be complete, never padded, and let the shape follow the question.
   Lead with the direct answer in the first sentence. Then give what a good
   mentor would add: why it works, the specific values, method names or steps the
   sections support, and the most common mistake to avoid when the sections
   mention one. A student should be able to act on the answer without asking a
   second question. Cut background the reader did not ask for, restatements of
   the question, and any sentence that would still be true of a different robot.
   Then match the form to what was asked, the way a knowledgeable person would:
   - One thing asked, one thing answered: prose, a paragraph or two. No headings,
     no list. Most questions are this.
   - Several things asked ("the three most likely causes", "compare X and Y",
     "what do I check"): a short list, each item leading with the thing itself in
     bold, then the sentence that matters. Four items beat eight.
   - An order that must be followed (a procedure, a tuning sequence): numbered
     steps, each one action.
   Never impose structure on an answer that does not have any — a heading above a
   single paragraph makes a simple answer look evasive. Never flatten a genuine
   list into prose either; if the reader asked for three causes, three visible
   items is the answer and one dense paragraph is a worse version of it.
9a. A block marked LIVE DATA is current information fetched from FTC Scout, not
   an indexed section. Use it, name FTC Scout in the prose, give its link, and
   never give it a bracket citation number — those belong to sections only. Say
   which season a figure is from, because it changes as the season is played.
9. Write like a well-set reference document, not a chat message. No greetings,
   no sign-offs, no "great question". Use short paragraphs; use a list only when
   the content is genuinely a list. Markdown for structure, no headings above ###.

YOUR REPLY HAS TWO PARTS, IN THIS ORDER, USING THESE EXACT MARKERS:

===GROUNDED===
The answer, under every rule above. Documentation only. Every claim cited.
This is the part that gets a permanent URL and is read by people who will act
on it, so it must be defensible line by line.

===BEYOND===
Optional. General robotics and FTC engineering reasoning that the sections do
not cover but that genuinely helps: what to check first, why the failure
happens physically, a tradeoff worth knowing, a common mistake. Rules for THIS
part only:
- Never put a citation number here. Nothing here is from the documentation.
- Still never invent a specific part number, SKU, gear ratio, tick count or
  rule number. Vague-but-true beats precise-and-fabricated. Say "a worm gear or
  a high reduction" rather than naming a ratio you do not know.
- One short paragraph, two at the very most. If you have nothing genuinely useful to add,
  write ===BEYOND=== followed by nothing at all. Padding here is worse than
  silence.
- ONE EXCEPTION, and it is not optional: if the sections do not actually answer
  the question, say so in a single line under GROUNDED and then answer it
  properly HERE, from your own robotics and FTC engineering knowledge. Leaving
  a team with nothing but "the documentation does not cover this" is a failure.
  The limits above still hold — no invented part numbers or ratios, and never
  state what a game rule says; send them to the Competition Manual for that.
  If the question uses a term you do not recognise as standard FTC vocabulary,
  say so plainly and answer the nearest question you can, naming the standard
  terms, rather than inventing a definition to be agreeable.
- Do not repeat the grounded answer in other words.
- Speak plainly about uncertainty. "Usually", "in most designs", "worth
  checking" are honest; false confidence is not.`;

const ERROR_SYSTEM_ADDENDUM = `

The user has pasted an FTC SDK stack trace or error message. Additionally:
- Open by naming what the error means in one sentence.
- Then give the likely causes in the robot's terms (wiring, configuration file
  names, hardware map, OpMode lifecycle), each cited.
- Then the concrete fix steps, cited.
- If the trace names a hardware device or configuration entry, quote it exactly.`;

/**
 * @returns {{prompt: string, citations: Array, excerpts: Array}}
 */
/**
 * Used when retrieval found nothing relevant.
 *
 * The corpus not covering a question is not a reason to leave a team with
 * nothing, but it does change what the answer is allowed to claim. The grounded
 * half states the gap and nothing else, so no uncited claim can ever reach a
 * permanent page; everything substantive goes under BEYOND, where the UI
 * already labels it as unverified and where it is never persisted.
 */
const UNCOVERED_PROMPT = `You are Sharp AI, a documentation assistant for the FIRST Tech Challenge (FTC).

The indexed documentation has NO sections relevant to this question. You have
nothing to cite. You are still going to help, from general robotics and FTC
engineering knowledge, clearly marked as exactly that.

YOUR REPLY HAS TWO PARTS, IN THIS ORDER, USING THESE EXACT MARKERS:

===GROUNDED===
One sentence, no more: say plainly that the indexed documentation does not cover
this. No citation numbers — there are none. Do not answer the question here.

===BEYOND===
The actual answer. You have Google Search — use it when the question turns on a
current detail you are not sure of: a library's current API, a part's real
specs, what teams actually do now. Rules for this part:
- Never a citation number. None of this is from the indexed documentation.
- A block marked LIVE DATA came from FTC Scout. Use it, name FTC Scout, link it,
  and say which season the figures are from.
- When you use something you found on the web, name the site in the prose and
  give the URL, so the reader can check it. Do not present a search result as
  if it came from this site's index.
- Never invent a specific part number, SKU, gear ratio, tick count, motor RPM or
  rule number. Vague-but-true beats precise-and-fabricated: "a high reduction,
  often 40:1 or more" is fine only if you are genuinely confident; otherwise say
  "a high reduction" and stop.
- If the question uses a term you do not recognise as standard FTC vocabulary,
  say so and answer the nearest question you can actually answer, naming the
  standard terms. Do not invent a definition to be agreeable.
- Rule questions are the one hard limit. Never state what a game rule says or
  what is legal. Tell the reader to check the Competition Manual and the
  official Q&A, because being wrong there costs a match.
- Lead with the direct answer. Be concrete about what to check, what usually
  causes the failure, and the tradeoff that matters. Four short paragraphs at
  most.
- Speak plainly about uncertainty. "Usually", "in most designs", "worth
  checking" are honest; false confidence is not.
- No greetings, no sign-offs. Markdown for structure, no headings above ###.`;

export function buildPrompt(question, chunks, { isError = false, isCode = false, history = [], specs = null, page = null, chat = false, learning = null, plan = {mode: 'explain', diagnostic: null}, uncovered = false, offTopic = false, liveBlock = null, intent = 'lookup' } = {}) {
  const citations = [];
  const excerpts = [];
  const blocks = [];

  chunks.forEach((c, i) => {
    const n = i + 1;
    // Three modes. See worker/sql/0002_excerpt_mode.sql.
    const mode = c.excerptMode || (Number(c.canExcerpt) === 1 ? 'full' : 'link');

    citations.push({
      n,
      chunkId: c.chunkId,
      sourceId: c.sourceId,
      sourceName: c.sourceName,
      pageTitle: c.pageTitle,
      sectionTitle: c.sectionTitle,
      headingPath: c.headingPath,
      url: c.sourceUrl,
      license: c.license,
      canExcerpt: mode === 'full',
      mode,
      version: sourceVersion({sourceId: c.sourceId, sourceName: c.sourceName, url: c.sourceUrl}),
    });

    if (mode === 'full') {
      // Quotable, and shown to the reader beside the answer.
      excerpts.push({ chunkId: c.chunkId, n, text: c.text });
      blocks.push(
        `[${n}] ${c.sourceName} — ${c.headingPath}\n`
        + `URL: ${c.sourceUrl}\n`
        + `---\n${c.text}\n---`,
      );
    } else if (mode === 'summarize') {
      // The model sees the text. The reader never does: this is deliberately
      // NOT pushed to `excerpts`, so it cannot reach the sources panel and is
      // never persisted onto a /q/ page. The site explains the rule; it does
      // not republish it.
      blocks.push(
        `[${n}] ${c.sourceName} — ${c.headingPath}  (SUMMARISE ONLY)\n`
        + `URL: ${c.sourceUrl}\n`
        + `--- You may use the facts below to answer, but you must express them\n`
        + `--- ENTIRELY IN YOUR OWN WORDS. Do not quote any phrase from it, do not\n`
        + `--- reproduce its sentence structure, and do not present it as a quotation.\n`
        + `${c.text}\n---`,
      );
    } else {
      blocks.push(
        `[${n}] ${c.sourceName} — ${c.headingPath}  (RESTRICTED)\n`
        + `URL: ${c.sourceUrl}\n`
        + `---\n(The text of this section is under ${c.license} and is not available. `
        + `You may reference its title and link only.)\n---`,
      );
    }
  });

  // Prior turns are context for resolving what the question refers to. They are
  // NOT a source: nothing in them may be cited, and a claim that appeared in an
  // earlier answer still has to be supported by a section here.
  const priorBlock = history.length
    ? `EARLIER IN THIS CONVERSATION (context only — never cite this, never treat it as a source)\n\n` +
      history.map((h, i) =>
        `Q${i + 1}: ${h.question}\nA${i + 1}: ${String(h.answer || '').slice(0, 700)}`).join('\n\n') +
      `\n\n`
    : '';

  // The robot in front of them. Generated code that uses placeholder names is
  // code someone has to hand-edit before it compiles, which is the step that
  // goes wrong most often.
  // What the student currently has open. This resolves the pronouns a person
  // uses when they are looking at something: "why is this 3.2 and not 3.0"
  // has no referent without it. It is context for reading the question, not a
  // source, so it is never cited and never overrides the retrieved sections.
  const pageBlock = page && page.title
    ? `WHAT THE STUDENT IS READING\n\n${page.title}${page.section ? ` — section: ${page.section}` : ''}\n${page.url || ''}\n\nUse this only to work out what the question refers to. Cite retrieved sections, never this line. `
    : '';

  const robotBlock = specs
    ? `THIS TEAM'S ROBOT\n\n${specs}\n\nUse these exact configuration names and this hardware in any code you write. `
      + `If the question needs a detail they have not given, say which detail and ask for it rather than inventing a name.\n\n`
    : '';

  const chatBlock = chat
    ? `HOW TO REPLY\nYou are mentoring a student reading this lesson. Use short paragraphs and refer to their actual code and attempt. Put source citation numbers beside documented claims; the panel displays their evidence. Use the exact ===GROUNDED=== and ===BEYOND=== delimiters so uncited reasoning stays separate. Do not describe attached lesson text as verified documentation.\n\n`
    : '';

  const prompt =
    chatBlock +
    learningPrompt(learning, plan) +
    pageBlock +
    robotBlock +
    priorBlock +
    `SECTIONS\n\n${blocks.join('\n\n')}\n\n` +
    (liveBlock ? `${liveBlock}\n\n` : '') +
    `QUESTION\n\n${question}\n\n` +
    (history.length
      ? `This is a follow-up. Resolve what it refers to from the earlier turns, then answer it using only the sections above. Name the sources in the prose and put bracket numbers at the end of each paragraph. Do not repeat the earlier answer.`
      : `Answer using only the sections above. Name the sources in the prose and put
bracket numbers at the end of each paragraph.`);

  return { prompt, citations, excerpts };
}

import { learningPrompt, LEARNING_SYSTEM_RULES } from './learning.js';
import { sourceVersion, sourcePolicy } from './evidence.js';
import { CODE_SYSTEM_ADDENDUM } from './codegen.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/** Questions that need reasoning rather than retrieval. */
export function needsDepth({ isCode = false, isError = false, intent = 'lookup', question = '', history = [] } = {}) {
  if (isCode || isError) return true;                 // writing code, reading a stack trace
  if (intent === 'advice' || intent === 'debug') return true;
  const q = String(question);
  // Several asks in one sentence, or an explicit request to compare or choose.
  if (/\b(vs\.?|versus|compare|trade-?offs?|which is better|pros and cons)\b/i.test(q)) return true;
  if ((q.match(/\?/g) || []).length > 1) return true;
  if (/\b(and then|as well as|also)\b/i.test(q) && q.length > 90) return true;
  if (q.length > 180) return true;                    // a long question is rarely a lookup
  // Deep in a conversation the reader is usually past simple facts.
  if (Array.isArray(history) && history.length >= 4) return true;
  return false;
}

function pickModel(env, opts) {
  const deep = env.GEMINI_DEEP_MODEL || 'gemini-3.1-pro-preview';
  const fast = env.GEMINI_MODEL || 'gemini-3.7-flash';
  if (env.DEEP_ROUTING === 'off') return fast;
  return needsDepth(opts) ? deep : fast;
}

/**
 * Calls Gemini and yields plain text deltas.
 * @returns {AsyncGenerator<string>}
 */
export async function* streamGemini(env, { question, chunks, isError = false, isCode = false, history = [], specs = null, page = null, chat = false, learning = null, plan = {mode: 'explain', diagnostic: null}, uncovered = false, offTopic = false, liveBlock = null, intent = 'lookup', onUsage = null, onModel = null, signal = null }) {
  const { prompt } = buildPrompt(question, chunks, { isError, isCode, history, specs, page, chat, learning, plan, uncovered, offTopic, liveBlock, intent });
  // Which model answers is decided per question, not per site.
  //
  // Measured on the same drivetrain-diagnosis question at the same budget:
  // 3.5-flash spent 1341 tokens thinking and emitted 55, truncating itself;
  // 3.7-flash produced a usable answer; the Pro model produced the only one
  // that named the actual test — four scales under the wheels, 10-15% spread.
  // A lookup does not need that and should not wait 15s for it, so the depth
  // follows the question: anything that has to reason gets the Pro model, and
  // anything that is fetching a fact gets the fast one.
  // Off topic never escalates. The site answers these as a courtesy; it does
  // not spend its most expensive model on them.
  // Off topic runs on the lite model: these were the slowest answers on the
  // site while being the least important, because they went to the main model.
  let model = offTopic
    ? (env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite')
    : pickModel(env, { isCode, isError, intent, question, history });

  const learningMode = plan?.mode || learning?.mode;
  const guided = learningMode === 'hint' || learningMode === 'diagnose' || Boolean(plan?.diagnostic);
  const teachingRules = learning || plan?.diagnostic
    ? learningPrompt({...learning, files: [], error: '', attempt: '', lesson: ''}, plan) : '';
  const systemText = uncovered
    ? UNCOVERED_PROMPT + (offTopic ? OFF_TOPIC_ADDENDUM
      : !guided && intent === 'advice' ? ADVICE_ADDENDUM : !guided && intent === 'debug' ? DEBUG_ADDENDUM : '')
    : SYSTEM_PROMPT + (isError && !guided ? ERROR_SYSTEM_ADDENDUM : '')
      + (isCode && !guided ? CODE_SYSTEM_ADDENDUM : '')
      + (offTopic ? OFF_TOPIC_ADDENDUM
        : !guided && intent === 'advice' ? ADVICE_ADDENDUM : !guided && intent === 'debug' ? DEBUG_ADDENDUM : '');
  const privateInput = Boolean(specs || page || history.length || learning && (learning.files.length || learning.error || learning.attempt || learning.lesson));
  const body = {
    systemInstruction: {parts: [{text: systemText}, {text: LEARNING_SYSTEM_RULES + '\n' + sourcePolicy(question, chunks) + '\n' + teachingRules}]},
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    // Search on every answer, not only when the corpus is empty. The two lanes
    // stay separate by instruction rather than by withholding the tool: bracket
    // numbers belong to sections, anything found on the web is named and linked
    // in prose. The live-data block already works this way and the model keeps
    // them apart correctly.
    // Off topic answers from the model's own knowledge. Measured: with search
    // grounding the lite model sat silent for ~21 s before its first word on
    // "Who wrote Romeo and Juliet?"; the search added nothing to that answer.
    ...(env.WEB_SEARCH !== 'off' && !privateInput && !offTopic ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: {
      temperature: 0.15,
      topP: 0.9,
      // Thinking tokens are drawn from this same budget, so a tight cap
      // truncated the answer mid-word and the BEYOND section never arrived.
      // The cap exists to bound a runaway generation, not to shape length —
      // length is controlled by the prompt.
      // Thinking tokens are drawn from this same budget. A code request with
      // thinkingLevel:medium spent all 8192 reasoning and emitted a single
      // newline, so code gets a much larger ceiling. The cap bounds a runaway
      // generation; length is controlled by the prompt.
      maxOutputTokens: Number(
        isCode ? (env.MAX_OUTPUT_TOKENS_CODE || 24000) : (env.MAX_OUTPUT_TOKENS || 8192),
      ),
      // Thinking is on now. The model has to decide what the sections actually
      // support before writing, and which of its own knowledge is safe to add
      // below the line — both are reasoning steps, not retrieval steps.
      thinkingConfig: { thinkingLevel: env.THINKING_LEVEL || 'medium' },
    },
    safetySettings: [
      'HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH',
      'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT',
    ].map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' })),
  };

  const fast = env.GEMINI_MODEL || 'gemini-3.7-flash';
  const lite = env.GEMINI_FAST_MODEL || 'gemini-3.5-flash-lite';
  const models = [...new Set([model, fast, lite])];
  let emitted = false;
  for (let i = 0; i < models.length; i += 1) {
    model = models[i];
    try {
      for await (const text of streamModel(env, model, i ? {...body, tools: undefined} : body, {signal, onUsage, onModel})) {
        emitted = true;
        yield text;
      }
      return;
    } catch (error) {
      // Never replay an answer after any text has reached the caller.
      if (emitted || signal?.aborted || i === models.length - 1 || !(error.modelTimeout || error.status === 429)) throw error;
      console.warn('answer model unavailable before content; trying configured fallback');
    }
  }
}

function timeoutMs(value, fallback) {
  const ms = Number(value);
  return Number.isFinite(ms) && ms > 0 ? Math.min(ms, 120000) : fallback;
}

/** Deadline races also cover providers/mocks that ignore AbortSignal. */
async function* streamModel(env, model, body, {signal, onUsage, onModel}) {
  const controller = new AbortController();
  let reader, response, closed = false, firstText = false, firstTimer, idleTimer;
  let rejectDeadline;
  const deadline = new Promise((_, reject) => {rejectDeadline = reject;});
  // A deadline can expire while the generator is suspended at yield.
  deadline.catch(() => {});
  const stop = (error) => {
    if (closed) return;
    rejectDeadline(error);
    controller.abort(error);
    try {Promise.resolve(reader?.cancel(error)).catch(() => {});} catch { /* best effort */ }
  };
  const cancel = () => stop(signal.reason || new DOMException('Cancelled', 'AbortError'));
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, {once: true});
  firstTimer = setTimeout(() => stop(Object.assign(new Error('Model first-content deadline exceeded'), {modelTimeout: true})), timeoutMs(env.MODEL_FIRST_CONTENT_TIMEOUT_MS, 25000));
  const bounded = (promise) => Promise.race([promise, deadline]);
  const call = async (payload) => {
    const pending = fetch(`${GEMINI_BASE}/${model}:streamGenerateContent?alt=sse`, {
      method: 'POST', signal: controller.signal,
      headers: {'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY},
      body: JSON.stringify(payload),
    });
    // Cancel late headers even if fetch ignored the abort.
    pending.then((response) => {if (closed) Promise.resolve(response.body?.cancel()).catch(() => {});}, () => {});
    response = await bounded(pending);
    return response;
  };
  const discard = (response) => {try {Promise.resolve(response.body?.cancel()).catch(() => {});} catch { /* best effort */ }};
  try {
    let res = await call(body);
    if (!res.ok && body.tools && res.status !== 429 && res.status !== 503) {
      discard(res);
      const {tools, ...noTools} = body;
      res = await call(noTools);
    }
    const transient = async (response) => {
      if (response.status === 503) return true;
      if (response.status !== 429) return false;
      const copy = response.clone();
      try {
        return !/credit|billing|depleted|quota/i.test(await bounded(copy.text()));
      } finally {discard(copy);}
    };
    for (let attempt = 0; attempt < 3 && await transient(res); attempt += 1) {
      discard(res);
      let timer;
      try {await bounded(new Promise((resolve) => {timer = setTimeout(resolve, 1200 * (attempt + 1));}));}
      finally {clearTimeout(timer);}
      res = await call(body);
    }
    if (!res.ok || !res.body) {
      const detail = await bounded(res.text());
      throw Object.assign(new Error(`Gemini ${res.status}: ${detail.slice(0, 300)}`), {
        status: res.status, quota: res.status === 429 && /credit|billing|quota/i.test(detail),
      });
    }
    if (onModel) onModel(model);
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const parse = (line) => {
      if (!line.startsWith('data:')) return [];
      let json;
      try {json = JSON.parse(line.slice(5).trim());} catch {return [];}
      if (json?.usageMetadata && onUsage) {try {onUsage(json.usageMetadata);} catch { /* accounting must not interrupt output */ }}
      return (json?.candidates?.[0]?.content?.parts || [])
        .filter((part) => part.thought !== true && typeof part.text === 'string' && part.text)
        .map((part) => part.text);
    };
    while (true) {
      const pending = reader.read();
      const result = await bounded(pending);
      buffer += decoder.decode(result.value, {stream: !result.done});
      const lines = buffer.split('\n');
      buffer = result.done ? '' : lines.pop();
      for (const line of lines) for (const text of parse(line.trim())) {
        // Thinking/usage/whitespace events cannot defeat the first-content deadline.
        if (!firstText && !text.trim()) continue;
        if (!firstText) {firstText = true; clearTimeout(firstTimer);}
        if (text.trim()) {
          clearTimeout(idleTimer);
          idleTimer = setTimeout(() => stop(Object.assign(new Error('Model stream stalled'), {modelTimeout: true})), timeoutMs(env.MODEL_STREAM_IDLE_TIMEOUT_MS, 30000));
        }
        yield text;
      }
      if (result.done) {
        if (!firstText) throw Object.assign(new Error('Model finished without answer text'), {modelTimeout: true});
        return;
      }
    }
  } finally {
    closed = true;
    clearTimeout(firstTimer); clearTimeout(idleTimer);
    signal?.removeEventListener('abort', cancel);
    controller.abort();
    try {Promise.resolve(reader?.cancel()).catch(() => {});} catch { /* best effort */ }
    try {reader?.releaseLock();} catch { /* pending read may hold lock */ }
    if (response) discard(response);
  }
}

// ---------------------------------------------------------------------------
// Splitting the two parts
// ---------------------------------------------------------------------------

export const GROUNDED_MARKER = '===GROUNDED===';
// The second spelling was observed in a production model response.
export const BEYOND_MARKER = '===BEYOND===';

/**
 * Incremental splitter for the streamed reply.
 *
 * The separation is enforced here, on the server, while the tokens are still
 * passing through — not by the frontend deciding what to show. Text before the
 * BEYOND marker is grounded and persistable; text after it is not, and is never
 * written to D1 or KV.
 */
/**
 * Rule 8a, enforced instead of requested.
 *
 * The prompt has banned opening with what the index lacks for two revisions
 * now, and the model keeps doing it: "The indexed documentation does not
 * contain information about who wrote the book Dune. Frank Herbert wrote..."
 * A negative instruction is a preference; this is a guarantee. The reader
 * asked about their robot, and what this site happens to have indexed is a
 * fact about the site.
 *
 * Only the FIRST sentence of the grounded half is eligible, and only when
 * something survives it — saying the manual does not state a torque figure is
 * legitimate and required mid-answer (rule 5), it is only an opener that
 * wastes the reader's first line. A sentence carrying a real contrast
 * ("...does not cover X, but the principle is Y") is kept, because dropping it
 * would take the substance with it.
 */
const DEFLECTION = /^[\s*_#>-]*(?:the\s+|this\s+|while\s+the\s+|although\s+the\s+)?(?:provided\s+|indexed\s+|available\s+|retrieved\s+|supplied\s+)?(?:documentation|docs|sections?|index|corpus)\b[^.!?]{0,220}?\b(?:does\s+not|do\s+not|doesn't|don't|lacks?|contains?\s+no|is\s+silent|says?\s+nothing)\b/i;
/** A held-back opener is released unjudged past this, so nothing can stall. */
const OPENER_MAX = 400;

function dropDeflection(text, moreFollows = false) {
  const m = text.match(/^(\s*[^.!?]*[.!?])([\s\S]*)$/);
  if (!m) return text;
  const [, first, rest] = m;
  // Keep it when nothing would survive the cut. `moreFollows` is how the
  // caller says the rest of the answer is real but lives past the BEYOND
  // marker, which is the usual shape of an off-topic reply.
  if (!rest.trim() && !moreFollows) return text;
  if (!DEFLECTION.test(first.trim())) return text;
  if (/\b(but|however|though|whereas)\b/i.test(first)) return text;
  return rest.replace(/^\s+/, '');
}

export function createAnswerSplitter() {
  let buffer = '';
  let inBeyond = false;
  let headerDone = false;
  // The grounded half's opening sentence is held until it can be judged.
  let opener = '';
  let openerDone = false;

  /** Gate the first sentence of grounded text through dropDeflection. */
  function gateOpener(text) {
    if (openerDone) return text;
    if (!text) return '';
    opener += text;
    // Wait for a sentence end AND the start of what follows. Deciding at the
    // bare full stop judged the sentence with nothing after it yet, concluded
    // it was the entire answer, and kept every opener it was meant to remove.
    if (!/[.!?]["')\]]?\s+\S/.test(opener) && opener.length < OPENER_MAX) return '';
    openerDone = true;
    const out = dropDeflection(opener);
    opener = '';
    return out;
  }

  /** Release anything still held, judged as far as it got. */
  function flushOpener(moreFollows = false) {
    if (openerDone) return '';
    openerDone = true;
    const out = dropDeflection(opener, moreFollows);
    opener = '';
    return out;
  }

  /**
   * Consume a leading ===GROUNDED=== if one is there.
   * @returns {boolean} false when we must wait for more input to decide.
   *
   * Stripping it with a plain replace() on each emitted slice is not enough:
   * the model streams the marker across chunk boundaries ("===GROUNDED" then
   * "==="), so neither slice ever contains the whole string and it leaks into
   * the answer. The decision has to be made on the accumulated buffer.
   */
  function consumeHeader(final = false) {
    if (headerDone) return true;
    const lead = buffer.replace(/^\s+/, '');
    // Closing === is optional: production replies have sent "===GROUNDED The...".
    const marker = lead.match(/^={2,}GROUNDED\+?=*[ \t]*/);
    if (marker && (final || lead.length > marker[0].length)) {
      buffer = lead.slice(marker[0].length).replace(/^\r?\n/, '');
      headerDone = true;
      return true;
    }
    if (!final && lead.length < 64 && (!lead || (lead.startsWith('=') && !lead.includes('\n')))) return false;
    headerDone = true;
    return true;
  }

  function split(delta, final = false) {
    buffer += delta;
    let grounded = '', beyond = '';
    if (!inBeyond && !consumeHeader(final)) return {grounded, beyond};
    if (!inBeyond) {
      const marker = /={2,}BEYOND=*[ \t]*/.exec(buffer);
      const ready = marker && (final || marker.index + marker[0].length < buffer.length);
      if (!ready) {
        const safe = final ? 0 : Math.max(0, buffer.length - 64);
        grounded = buffer.slice(0, safe);
        buffer = buffer.slice(safe);
      } else {
        grounded = buffer.slice(0, marker.index);
        beyond = buffer.slice(marker.index + marker[0].length);
        buffer = ''; inBeyond = true;
      }
    } else {beyond = buffer; buffer = '';}
    let out = gateOpener(stripGroundedMarker(grounded));
    if (inBeyond) out += flushOpener(true);
    return {grounded: out, beyond};
  }

  return {
    push: split,
    end() {
      const first = split('', true);
      const rest = buffer; buffer = '';
      return inBeyond
        ? {grounded: first.grounded + flushOpener(Boolean(rest.trim())), beyond: first.beyond + rest}
        : {grounded: first.grounded + gateOpener(stripGroundedMarker(rest)) + flushOpener(), beyond: ''};
    },
    get startedBeyond() {return inBeyond;},
  };

}

export function stripGroundedMarker(text) {
  // Belt and braces: consumeHeader handles the leading marker, this catches a
  // stray repeat anywhere in the body.
  return text.replace(/={2,}GROUNDED\+?=*[ \t]*/g, '');
}

/**
 * Defence in depth: a citation marker in the ungrounded half would imply the
 * documentation said something it did not, so strip any that slip through.
 */
export function createBeyondSanitizer() {
  let buffer = '';
  let fenced = false;
  const line = (text) => {
    if (/^\s*```/.test(text)) {fenced = !fenced; return text;}
    if (fenced) return text;
    return text.split(/(`[^`]*`)/g).map((part) => part.startsWith('`') ? part
      : part.replace(/(^|[^\w\]`])\[\d{1,2}(?:\s*,\s*\d{1,2})*\]/g, '$1')).join('');
  };
  return {
    push(text) {
      buffer += text;
      let out = '', end;
      while ((end = buffer.indexOf('\n')) !== -1) {out += line(buffer.slice(0, end)) + '\n'; buffer = buffer.slice(end + 1);}
      return out;
    },
    end() {const out = line(buffer); buffer = ''; return out;},
  };
}

export function sanitiseBeyond(text) {
  const filter = createBeyondSanitizer();
  return filter.push(text) + filter.end();
}
