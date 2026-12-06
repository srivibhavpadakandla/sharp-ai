/**
 * Sharp AI — the single Cloudflare Worker.
 *
 * Query flow for POST /api/ask, in order:
 *   1. Turnstile token validation
 *   2. Per-IP rate limit (KV): 10/min, 100/day
 *   3. Reject input over MAX_QUESTION_CHARS
 *   4. KV cache lookup on the normalised question
 *   5. D1 FTS5 + Vectorize in parallel, merged with reciprocal rank fusion
 *   6. Relevance gate — below threshold returns a refusal with NO LLM call
 *   7. Gemini, with can_excerpt enforced during prompt assembly
 *   8. Stream the response
 *   9. Persist to KV and to the D1 answers table with a URL slug
 *  10. Anonymised log row
 *
 * The daily LLM ceiling degrades to "sources without a summary" — never errors.
 */
import { normalizeLearning, readAskBody, learningQuery, tutorPlan } from './learning.js';
import { buildEvidence, sourceVersion, manualSnapshotNotice, isRegulatoryQuestion } from './evidence.js';
import { corsHeaders } from './cors.js';
import { verifyFirebaseToken } from './firebase.js';
import corpusInfo from './lib/corpus-info.json' with { type: 'json' };
import { retrieve, retrieveMulti, chunksForUrl } from './retrieval.js';
import { streamGemini, buildPrompt, createAnswerSplitter, stripGroundedMarker, createBeyondSanitizer, needsDepth } from './gemini.js';
import { classify } from './lib/topic.js';
import { teamNumberIn, lookupTeam, describeTeam } from './lib/ftcscout.js';
import { intentOf } from './lib/intent.js';
import { needsEscalation, planSearch, rerank } from './agent.js';
import { isCodeRequest, validateCode } from './codegen.js';
import { verifyCitations } from './citecheck.js';
import { checkRateLimit, reserveLlmCall, llmUsage, ipUsage, callsThisMinute } from './ratelimit.js';
import { readUsage, recordTokens, tokenReport } from './lib/tokens.js';
import { verifyTurnstile, TESTING_SITE_KEY } from './turnstile.js';
import {
  readCache, writeAnswer, logQuery, sha256hex, cacheKeyFor,
} from './answers.js';
import { MAX_QUESTION_CHARS } from './lib/query.js';

/**
 * Refusals used to say one thing for two very different situations, and the
 * wrong thing for both.
 *
 * "what pedro pathing" is a real FTC question — Pedro Pathing is a widely used
 * path-following library. Telling someone that is "not an FTC documentation
 * question" is simply false, and it makes the tool look stupider than it is.
 * The honest answer is that the corpus does not cover it yet.
 */
/**
 * Small talk and "what is this". Answered from a constant: it needs no
 * retrieval, no model call and no daily quota, and a refusal here made the
 * site look broken to anyone who typed "hello" first.
 */
const META_ANSWER =
  'I help you design, wire, program, and troubleshoot FIRST Tech Challenge robots. '
  + 'Answers draw on indexed documentation from Game Manual 0, FTC Docs, the official SDK, '
  + 'the Competition Manual, Pedro Pathing, Road Runner, and other robotics sources.\n\n'
  + 'Ask a concrete question, paste an error, or add your robot configuration. '
  + 'Every grounded answer links its supporting sections. Rules are summarized in my own words; '
  + 'check the current official manual and Team Q&A before relying on an interpretation.\n\n'
  + 'The path planner exports Pedro Pathing Java, and your conversations can be saved on this browser. '
  + 'General engineering reasoning appears separately and is not retained in saved chats.';

const OFF_TOPIC_REFUSAL =
  'I only answer questions about building, wiring and programming FIRST Tech '
  + 'Challenge robots, using documentation that has been indexed section by '
  + 'section. That question is outside what this index covers.';

/**
 * Does the question use FTC or robotics vocabulary?
 *
 * Cosine cannot make this call. On a corpus this narrow, "write me a poem about
 * the ocean" scores 0.52 and "what is pedro pathing" scores similarly — the
 * embedding is measuring "is this English about a topic", not "is this FTC".
 * A vocabulary check is cruder and far more accurate here, and it is
 * inspectable, which a threshold is not.
 */
const FTC_VOCAB = new RegExp(
  '\\b(' + [
    'ftc', 'first tech', 'robot', 'robotics', 'drivetrain', 'mecanum', 'omni',
    'tank drive', 'swerve', 'strafe', 'odometry', 'dead ?wheel', 'localiz',
    'intake', 'outtake', 'transfer', 'claw', 'turret', 'linear slide', 'lift',
    'arm', 'linkage', 'gear ?ratio', 'sprocket', 'belt', 'chain', 'servo',
    'motor', 'encoder', 'imu', 'gyro', 'sensor', 'control hub', 'expansion hub',
    'driver station', 'rev', 'gobilda', 'andymark', 'battery', 'wiring',
    'opmode', 'teleop', 'autonomous', 'auton', 'hardwaremap', 'telemetry',
    'sdk', 'android studio', 'pid', 'pidf', 'feedforward', 'kinematics',
    'road ?runner', 'roadrunner', 'pedro', 'ftclib', 'solvers ?lib', 'next ?ftc', 'pathing', 'trajectory',
    'apriltag', 'vision', 'limelight', 'pinpoint', 'inspection', 'scrimmage',
    'notebook', 'portfolio', 'judging', 'award', 'alliance', 'game manual',
  ].join('|') + ')', 'i',
);

function uncoveredRefusal(question, library) {
  const lead = library
    ? `**${library}** is a third-party library, and it is not part of any documentation Sharp AI has indexed.\n\n`
      + `I could give you an answer assembled from adjacent pages about PID control or path following, but it would not be about ${library}, and you would have no way to tell. So I would rather not.\n\n`
    : `That looks like a FIRST Tech Challenge question, but it is not covered by the documentation indexed so far.\n\n`;
  return (
    lead
    + `Sharp AI reads **Game Manual 0** and the **official FTC Docs** in full, `
    + `and indexes **REV**, **Road Runner**, **CTRL ALT FTC**, **FTCLib**, **SolversLib**, `
    + `**NextFTC** and **Limelight** by `
    + `page title and link only — none of those publishes an open licence, so `
    + `their text is never copied here.\n\n`
    + `Rather than guess, here is where that answer actually lives:\n\n`
    + `- [ftc-docs](https://ftc-docs.firstinspires.org) — official FTC documentation\n`
    + `- [Game Manual 0](https://gm0.org) — the indexed source, for adjacent topics\n`
    + `- [CTRL ALT FTC](https://www.ctrlaltftc.com) — control theory\n`
    + `- [FTC Discord](https://discord.gg/first-tech-challenge) — library-specific help`
  );
}

/**
 * Greetings are not documentation questions, but answering them with a refusal
 * is a bad way to meet someone. Handled before retrieval — no search, no LLM.
 */
/**
 * Third-party libraries still absent from every index.
 *
 * Road Runner, FTCLib, REV, CTRL ALT FTC and Pedro Pathing were all listed
 * here at various points. Every one of them is now indexed as LINK RECORDS —
 * title, heading path and URL, no body text, because none publishes an open
 * licence. Retrieval finds them and the Worker cites the link.
 *
 * This guard runs BEFORE retrieval, so anything left in it is unreachable no
 * matter what the index contains. Pedro Pathing stayed here one deploy too
 * long and kept being refused after its 29 pages had already been indexed.
 * When a source is added, it must come out of this list.
 *
 * These need naming explicitly rather than leaving to the relevance gate. Two
 * different failures were happening: "what is pedro pathing" scored just under
 * the cosine bar and got called off-topic — plainly false — while "how do I
 * tune road runner" scored ABOVE the bar and got answered out of gm0's generic
 * PID sections, which is worse, because a confident answer about the wrong
 * library reads as authoritative.
 *
 * We know the corpus does not cover these. Say so, deterministically.
 */
// NextFTC and SolversLib were removed once their docs were indexed (2026-12-06).
const UNINDEXED_LIBRARY = /\b(meepmeep|rr\s*dashboard)\b/i;

const GREETING = /^\s*(h(ello|i|ey|iya)|yo|sup|good\s+(morning|afternoon|evening)|greetings|what\s*'?s\s+up|howdy|test|ping)\b[\s!.?]*$/i;

const GREETING_REPLY =
  "Hello. Ask me anything about building, wiring or programming an FTC robot — "
  + "drivetrains, odometry, intakes, electronics, OpModes, the notebook — and I "
  + "will answer from indexed documentation with the source shown beside every "
  + "claim.\n\nIf you have an error, paste the stack trace and I will work through it.";

/**
 * Questions about the assistant itself. Searched like anything else, "who made
 * you" retrieved gm0's pages on AI tools and came back as a rambling answer
 * about Google. The honest answer never changes, so it is a fixed reply.
 * Anchored on both ends: "who made you use mecanum wheels" is a robot question.
 */
const IDENTITY = /^\s*(who\s+(made|created|built|makes|runs|owns|designed|programmed|developed)\s+(you|this|sharp(\s*ai)?)|who\s+are\s+you|what\s+are\s+you|what\s+(ai\s+)?model\s+(are\s+you|is\s+this|do\s+you\s+use)|are\s+you\s+(chat\s*gpt|gpt|gemini|claude|an?\s+ai|a\s+bot|human)|what\s+is\s+sharp(\s*ai)?|tell\s+me\s+about\s+(yourself|sharp(\s*ai)?))\s*[?!.]*\s*$/i;

const IDENTITY_REPLY =
  "I'm **Sharp AI**, an assistant for FIRST Tech Challenge teams, made by "
  + "**Sharpe Face Robotics**. It's an unofficial project and not affiliated with *FIRST*.\n\n"
  + "Answers are written by a language model (Google's Gemini) from indexed FTC "
  + "documentation: Game Manual 0, the FTC Docs, the competition manual, the FTC "
  + "SDK and more. The section behind each claim is shown beside the answer so "
  + "you can check it. See [About](https://sharpftc.pages.dev/about) for everything that is indexed.\n\n"
  + "Ask me anything about building, wiring or programming your robot.";

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

/**
 * What to search for, as opposed to what was asked.
 *
 * "Explain this lesson" carries no subject, so embedding it alone retrieves
 * whatever is nearest the words "explain" and "lesson" — which is how a
 * question asked on a page about polycarbonate came back with citations about
 * part studios and Java classes, and an answer claiming the documentation
 * covers no material selection while the student was reading the materials
 * module. The page supplies the subject the question leaves out.
 *
 * Only short questions are augmented. A specific question already carries its
 * own subject, and padding it with the page title would pull retrieval toward
 * the lesson the student happens to be on rather than what they asked.
 */
function retrievalQuery(question, page) {
  if (!page || !page.title) return question;
  const words = question.trim().split(/\s+/).length;
  if (words > 8) return question;
  return [page.title, page.section, question].filter(Boolean).join(' — ');
}


const json = (data, init = {}, extra = {}) => new Response(JSON.stringify(data), {
  ...init,
  headers: { 'content-type': 'application/json; charset=utf-8', ...extra, ...(init.headers || {}) },
});

function sse(event, data) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

async function handleAsk(request, env, ctx, { isError = false } = {}) {
  const started = Date.now();
  const cors = corsHeaders(env, request);

  let body;
  try { body = await readAskBody(request); } catch (error) {
    return json({error: error.message === 'request-too-large' ? 'request-too-large' : 'invalid-json'},
      {status: error.message === 'request-too-large' ? 413 : 400}, cors);
  }

  const question = String(body.question ?? body.q ?? '').trim();
  const token = body.turnstileToken || body['cf-turnstile-response'];

  // Conversation context. Bounded hard: the last two turns, abridged. This is
  // context for resolving what a follow-up refers to, not memory — the Worker
  // stores none of it, the client owns the thread.
  const history = Array.isArray(body.history)
    ? body.history.slice(-2).map((h) => ({
        question: String(h?.question || '').slice(0, 500),
        answer: String(h?.answer || '').slice(0, 1200),
      })).filter((h) => h.question)
    : [];
  const isFollowUp = history.length > 0;
  // The team's robot configuration, if they filled it in. Never stored.
  const specs = String(body.specs || '').slice(0, 1200) || null;
  // The lesson the reader has open, sent by an embedding panel. Bounded and
  // never stored: it exists so a question like "why is this 3.2 and not 3.0"
  // has a referent.
  const page = body.page && typeof body.page === 'object'
    ? {
        title: String(body.page.title || '').slice(0, 200),
        section: String(body.page.section || '').slice(0, 120),
        url: String(body.page.url || '').slice(0, 300),
      }
    : null;
  let learning;
  try { learning = normalizeLearning(body.learning); } catch (error) {
    return json({error: error.message, limits: {files: 6, code: 16000}},
      {status: error.message === 'context-too-long' ? 413 : 400}, cors);
  }
  const privateContext = Boolean(learning || page || specs || isFollowUp);
  const plan = tutorPlan(question, history, learning, specs);
  // EMBED_MEMO is request-scoped: the agentic pass re-searches the original
  // question, and its embedding is already known. Nothing outlives the request.
  const retrievalEnv = {...env, ...(privateContext ? {PRIVATE_QUERY: true} : {}), EMBED_MEMO: new Map()};
  const query = learning ? learningQuery(question, page, learning, history) : retrievalQuery(question, page);
  const log = (entry) => privateContext ? Promise.resolve() : logQuery(env, entry);
  const isCode = isCodeRequest(question);
  // The lesson panel asks for a conversation; the public site asks for a
  // citable answer page. Same retrieval, different voice.
  const chat = body.chat === true;
  const maxChars = Number(env.MAX_QUESTION_CHARS || MAX_QUESTION_CHARS);
  // Keyed on the same subject retrieval used, so a deictic question cannot
  // serve one lesson's answer to another.
  const cacheSubject = 'learning-v1: ' + (chat ? 'chat: ' : '') + retrievalQuery(question, page);

  // The answer-cache read and the anonymous rate-limit read do not depend on
  // the human check, so they run while it does. Both are reads only: nothing
  // is counted or served until verification and the limit have passed. Private
  // context never touches the cache, and an empty or over-long question starts
  // nothing, so junk still costs no KV round-trips.
  const sane = question && question.length <= maxChars;
  const early = (p) => { p.catch(() => {}); return p; };   // awaited later, or dropped on an early return
  const earlyCache = sane && !privateContext ? early(readCache(env, cacheSubject)) : null;
  const earlyRate = sane && !body.idToken ? early(checkRateLimit(env, request, null)) : null;

  // --- 1. Who is asking -----------------------------------------------------
  let identity = null;
  if (body.idToken) {
    identity = await verifyFirebaseToken(env, body.idToken);
    if (!identity.ok) {
      const unavailable = ['not-configured', 'jwk-unavailable'].includes(identity.reason);
      return json({ error: unavailable ? 'auth-unavailable' : 'auth-failed' },
        { status: unavailable ? 503 : 403 }, cors);
    }
  } else {
    const ts = await verifyTurnstile(env, token, request);
    if (!ts.ok) {
      return json({ error: 'turnstile-failed', detail: ts.reason }, { status: 403 }, cors);
    }
  }

  // --- 3. Length (checked before the KV round-trips so junk costs nothing) ---
  if (!question) return json({ error: 'empty-question' }, { status: 400 }, cors);
  if (question.length > maxChars) {
    return json({ error: 'question-too-long', maxChars }, { status: 413 }, cors);
  }

  // Greetings cost nothing: no retrieval, no LLM, no rate-limit budget.
  if (GREETING.test(question)) {
    return streamPrerendered(
      { question, answerMd: GREETING_REPLY, citations: [], excerpts: [], slug: null },
      cors, { greeting: true },
    );
  }
  if (IDENTITY.test(question)) {
    return streamPrerendered(
      { question, answerMd: IDENTITY_REPLY, citations: [], excerpts: [], slug: null },
      cors, { greeting: true },
    );
  }

  // --- 2. Rate limit --------------------------------------------------------
  const rl = await (earlyRate ?? checkRateLimit(env, request, identity));
  if (!rl.ok) {
    return json(
      { error: 'rate-limited', scope: rl.scope, limit: rl.limit },
      { status: 429, headers: { 'retry-after': String(rl.retryAfter) } },
      cors,
    );
  }

  // --- 4. Cache -------------------------------------------------------------
  const { norm } = await cacheKeyFor(env, question);
  const questionHash = await sha256hex(norm);
  const cached = privateContext ? null : await (earlyCache ?? readCache(env, cacheSubject));
  if (cached) {
    ctx.waitUntil(log({
      question, questionHash, cacheHit: true, llmCalled: false,
      sourceIds: cached.sourceIds, chunkIds: (cached.citations || []).map((c) => c.chunkId),
      latencyMs: Date.now() - started,
    }));
    return streamPrerendered(cached, cors, { cached: true });
  }

  // Counting the question does not change the answer, so it no longer holds
  // up retrieval. The limit was already checked above.
  ctx.waitUntil(rl.commit().catch((err) => console.error('rate commit failed', err.message)));

  // A question about a library we know is unindexed must not be answered from
  // whatever happens to be nearby. Checked before retrieval so no LLM budget
  // is spent deciding something we already know.
  const lib = question.match(UNINDEXED_LIBRARY);
  if (lib && !isFollowUp) {
    ctx.waitUntil(log({
      question, questionHash, cacheHit: false, belowThreshold: true, llmCalled: false,
      latencyMs: Date.now() - started,
    }));
    return streamPrerendered(
      { question, answerMd: uncoveredRefusal(question, lib[0]), citations: [], excerpts: [], slug: null },
      cors, { refused: true, uncovered: true, unindexedLibrary: lib[0] },
    );
  }

  // --- 5. Retrieval ---------------------------------------------------------
  // A question naming a team number wants live standings, which no indexed
  // document can carry. Fetched in parallel with retrieval so it costs no time.
  const intent = intentOf(question);
  const teamNo = teamNumberIn(question);
  // The two pacing reads for the agentic decision below are independent of
  // retrieval, so they ride along with it instead of costing a round-trip after.
  const [{ chunks, gate, stats }, teamData, pageChunks, throttled, spent] = await Promise.all([
    retrieve(retrievalEnv, query),
    teamNo ? lookupTeam(teamNo, Number(env.FTC_SEASON || 2025)) : Promise.resolve(null),
    // Loaded, not searched for. We know which page the student is on, so its
    // own text is fetched by URL rather than left to resemble the question
    // well enough to be retrieved. Without this, "help me with question 3"
    // finds lessons about the topic and not the exercise being asked about.
    chat && page?.url ? chunksForUrl(env, page.url) : Promise.resolve([]),
    env.RATE.get('upstream:cooloff').catch(() => null),
    callsThisMinute(env),
  ]);
  const liveBlock = teamData ? describeTeam(teamData) : null;


  // --- 6. Relevance gate: refuse without spending an LLM token --------------
  // Set when retrieval found nothing usable but the question is clearly about
  // FTC robots. The answer then comes from the model's own knowledge, under the
  // BEYOND marker the UI already labels as unverified, and is never persisted.
  let uncovered = false;
  let offTopic = false;
  if (!gate.pass || !chunks.length) {
    // Scored rather than an AND of two weak signals. Domain-only words decide
    // alone, ordinary engineering words need company, and a confident embedding
    // can carry a question that used none of the vocabulary.
    const topic = classify(learning ? query : question, stats.bestCosine ?? 0);

    if (topic.kind === 'meta') {
      // Small talk, or a question about the site. Answering it is not a
      // licensing or accuracy risk, and refusing looks broken.
      ctx.waitUntil(log({
        question, questionHash, cacheHit: false, belowThreshold: true, llmCalled: false,
        bestBm25: stats.bestBm25, bestCosine: stats.bestCosine,
        latencyMs: Date.now() - started,
      }));
      return streamPrerendered(
        { question, answerMd: META_ANSWER, citations: [], excerpts: [], slug: null },
        cors,
        { refused: false, meta: true },
      );
    }

    if (topic.kind === 'ftc' || liveBlock) {
      // Leaving a team with nothing is not the honest outcome here; the corpus
      // having a gap is. Answer it, and be explicit that it is unverified.
      uncovered = true;
    } else {
      // Off topic, and answered anyway. Refusing was the wrong shape of honest:
      // the model knows the answer to "what is a lead screw" perfectly well, and
      // being told the index does not cover it helps nobody.
      //
      // The guard that refusing provided was financial, not editorial — an open
      // endpoint is a free general-purpose model for anyone who finds it. That
      // guard is kept in a cheaper form: off-topic answers are short, always run
      // on the fast model, and still count against the same daily ceiling.
      uncovered = true;
      offTopic = true;
    }
  }

  // --- 6b. Agentic pass -----------------------------------------------------
  // A confident first retrieval is left alone. A weak one gets the model to
  // rewrite the search in the documentation's vocabulary, then to rerank what
  // comes back. Both extra calls are charged against the same daily ceiling as
  // the answer itself, and if the ceiling refuses them we simply proceed with
  // what fusion already found.
  let finalChunks = chunks;
  const t = { start: Date.now() };
  const mark = (k) => { t[k] = Date.now() - t.start; };
  mark('retrieve');
  // Recorded so the routing is checkable from outside rather than only in a log.
  const agent = { escalated: false, queries: null, interpretation: null, reranked: false, deep: false, yielded: false };

  // The agentic pass costs two calls before the answer costs its one, and on
  // a free tier that runs out per MINUTE that ordering is backwards: we spend
  // the minute's allowance improving retrieval and then cannot afford to write
  // anything. Measured — four questions cost twelve calls, eight of them plan
  // and rerank, and the site walled after two.
  //
  // So when the model has just refused us, the next question skips straight to
  // answering. A slightly worse-retrieved real answer beats a perfectly
  // retrieved pile of raw sections.
  // Two ways to decide we cannot afford it: the model just refused us, or we
  // have already spent most of this minute's allowance. The second is the one
  // that prevents the refusal instead of reacting to it.
  // (throttled and spent were read alongside retrieval above.)
  const budgetLeft = Number(env.LLM_CALLS_PER_MIN || 8) - spent;
  const canAfford = budgetLeft >= 3;          // plan + rerank + the answer
  if (throttled || !canAfford) agent.yielded = true;
  if (String(env.AGENTIC ?? 'true') !== 'false' && !throttled && canAfford
      // An off-topic follow-up has nothing in the index to search again for.
      && ((isFollowUp && !offTopic) || needsEscalation(question, stats, gate))) {
    try {
      const planBudget = await reserveLlmCall(env);
      if (planBudget.granted) {
        const plan = await planSearch(env, question, chunks.map((c) => c.headingPath), history);
        mark('plan');
        const queries = [question, ...(plan.queries || [])].slice(0, 5);
        agent.escalated = true;
        agent.queries = plan.queries || [];
        agent.interpretation = plan.interpretation || null;

        // The rerank reservation does not depend on what the wider search
        // finds, so it is taken while that search runs.
        const [wide, rerankBudget] = await Promise.all([
          retrieveMulti(retrievalEnv, queries),
          reserveLlmCall(env),
        ]);
        mark('retrieveMulti');
        const candidates = wide.chunks.length ? wide.chunks : chunks;

        if (rerankBudget.granted && candidates.length > Number(env.TOP_K || 6)) {
          finalChunks = await rerank(env, question, candidates, Number(env.TOP_K || 6));
          mark('rerank');
          agent.reranked = true;
        } else {
          finalChunks = candidates.slice(0, Number(env.TOP_K || 6));
        }
      }
    } catch (err) {
      // The agentic layer is an improvement, never a dependency.
      console.error('agentic pass failed, using fusion order', privateContext ? 'private request' : err.message);
      finalChunks = chunks;
    }
  }

  // Off topic means retrieval found nothing about the question. Whatever it
  // did return is the nearest unrelated FTC text, and listing it beside a
  // geography answer reads as if it supported that answer. Send none.
  if (offTopic) finalChunks = [];

  // The page the student is on is pinned in front of whatever the retrieval
  // and agentic passes settled on. Those passes optimise for resemblance to the
  // question; the open lesson is relevant by fact, not by score, and it must
  // not be reranked out of the context of a question about itself.
  if (pageChunks.length) {
    finalChunks = [
      ...pageChunks,
      ...finalChunks.filter((c) => !pageChunks.some((p) => p.chunkId === c.chunkId)),
    ].slice(0, Number(env.TOP_K || 16) + pageChunks.length);
  }

  const { citations, excerpts } = buildPrompt(question, finalChunks, { isError, isCode, history, specs, page, chat, learning, plan, uncovered, offTopic, liveBlock, intent });
  const category = finalChunks[0]?.category || null;
  const manualNotice = manualSnapshotNotice(question, citations);
  const regulatoryAnswer = isRegulatoryQuestion(question, citations);
  if (plan.needsVersion) {
    const libraryCitations = citations.filter((c) => c.sourceName.toLowerCase().includes(plan.needsVersion.toLowerCase().split(' ')[0]));
    return streamPrerendered({question,
      answerMd: `Which installed version of ${plan.needsVersion} are you using? Paste its Gradle dependency or version-catalog entry and the exact compiler error, if any. API names differ between versions, so I need that before suggesting a replacement method.`,
      citations: libraryCitations, excerpts: [], slug: null}, cors,
      {privateContext, clarification: true, tutor: {...plan, followUps: ['Where can I find the installed version?']}});
  }


  // --- Daily ceiling: degrade to sources, never error -----------------------
  const reservation = await reserveLlmCall(env);
  if (!reservation.granted) {
    const md = degradedMarkdown(finalChunks);
    ctx.waitUntil(log({
      question, questionHash, cacheHit: false, llmCalled: false, degraded: true,
      bestBm25: stats.bestBm25, bestCosine: stats.bestCosine,
      sourceIds: [...new Set(finalChunks.map((c) => c.sourceId))],
      chunkIds: finalChunks.map((c) => c.chunkId), latencyMs: Date.now() - started,
    }));
    return streamPrerendered(
      { question, answerMd: md, citations, excerpts, slug: null },
      cors,
      { degraded: true, reason: 'daily-llm-ceiling', ...reservation },
    );
  }

  // --- 7 + 8. Gemini, streamed ---------------------------------------------
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();

  const pump = (async () => {
    // `grounded` is the only text that will ever be persisted. `beyond` is
    // streamed to this reader and then discarded — it never reaches D1, KV, or
    // the indexable /q/ page.
    let grounded = '';
    let beyond = '';
    let citeChecked = 0;
    let citeWeak = 0;
    let tokensSpent = null;
    const splitter = createAnswerSplitter();
    const beyondFilter = createBeyondSanitizer();

    try {
      agent.deep = needsDepth({ isCode, isError, intent, question, history });
      mark('beforeGeneration');
      agent.timings = t;
      await writer.write(encoder.encode(sse('meta', {
        question, citations, excerpts, category,
        cached: false, degraded: false, privateContext, tutor: plan,
        agent, isCode,
        stats: { bestBm25: stats.bestBm25, bestCosine: stats.bestCosine },
      })));

      if (manualNotice) {
        grounded = manualNotice + '\n\n';
        await writer.write(encoder.encode(sse('token', {t: grounded})));
      }
      let announcedBeyond = false;
      const emit = async ({ grounded: g, beyond: b }, final = false) => {
        if (g) {
          grounded += g;
          await writer.write(encoder.encode(sse('token', { t: g })));
        }
        if (!regulatoryAnswer && (b || final)) {
          let text = beyondFilter.push(b) + (final ? beyondFilter.end() : '');
          if (!text) return;
          if (!announcedBeyond) {
            announcedBeyond = true;
            text = text.replace(/^\s+/, '');          // only the very first delta
            await writer.write(encoder.encode(sse('beyond_start', {})));
          }
          beyond += text;
          if (text) await writer.write(encoder.encode(sse('beyond', { t: text })));
        }
      };

      // What the call actually cost, per Gemini. Folded into today's row after
      // the answer is written, so accounting can never delay or fail a reply.
      let usageMeta = null;
      let answerModel = env.GEMINI_MODEL || 'gemini-3.7-flash';
      const onModel = (model) => { answerModel = model; };
      const onUsage = (m) => { usageMeta = m; };

      for await (const delta of streamGemini(env, { question, chunks: finalChunks, isError, isCode, history, specs, page, chat, learning, plan, uncovered, offTopic, liveBlock, intent, onUsage, onModel, signal: request.signal })) {
        await emit(splitter.push(delta));
      }
      await emit(splitter.end(), true);

      // Token accounting is recorded in `finally`, after `done`, so the D1
      // write no longer delays the citecheck, evidence and done events.
      tokensSpent = readUsage(usageMeta);

      // A generation that produced essentially nothing is a failure, not an
      // answer. Falling through would show an empty page and cache it.
      if (grounded.trim().length < 40 && !beyond.trim()) {
        console.error('empty generation', { isCode, chars: grounded.length });
        await writer.write(encoder.encode(sse('degrade', {
          reason: 'empty-generation',
          answerMd: degradedMarkdown(finalChunks, 'empty'),
        })));
        await writer.write(encoder.encode(sse('done', { slug: null })));
        return;
      }

      // Do the citations point where they claim? Deterministic, so it runs on
      // every answer instead of only when there is quota to spare.
      if (grounded.trim() && citations.length) {
        const textById = new Map(finalChunks.map((c) => [c.chunkId, c.text]));
        const cc = verifyCitations(grounded, citations, textById);
        if (cc.checked) {
          citeChecked = cc.checked;
          citeWeak = (cc.weak?.length || 0) + (cc.outOfRange?.length || 0);
          await writer.write(encoder.encode(sse('citecheck', cc)));
        }
      }

      await writer.write(encoder.encode(sse('evidence', {claims: buildEvidence(grounded, citations, excerpts)})));

      // The generated code is checked against the real SDK surface before the
      // reader is told it is done. Warnings only — see codegen.js.
      let validation = null;
      if (isCode && grounded.trim()) {
        validation = validateCode(grounded);
        if (validation.checked) {
          await writer.write(encoder.encode(sse('validation', validation)));
        }
      }

      let slug = null;
      // Follow-ups get no permanent URL. "Why?" makes a terrible page title and
      // a worse search result, and the answer is meaningless without its thread.
      // Only a cited answer is worth keeping. An uncited grounded half means the
      // sections did not answer the question and the substance is in BEYOND —
      // which is never persisted, so caching this would serve every later
      // asker the bare "not covered" line with the reasoning stripped out, and
      // they would never get a fresh generation. Better to regenerate.
      if (grounded.trim() && !privateContext && !uncovered && citations.length > 0) {
        const saved = await writeAnswer(env, {
          cacheSubject,
          // Grounded only. Persisting the ungrounded half would put uncited
          // claims on a permanent, crawlable URL.
          question, answerMd: grounded.trim(), citations, excerpts, category,
          model: answerModel, topScore: stats.bestCosine,
        });
        slug = saved.slug;
      }
      await writer.write(encoder.encode(sse('done', {
        slug, chars: grounded.length, beyondChars: beyond.length,
        validated: validation ? validation.ok : null,
      })));
      // The reader has everything; end its stream before the log write.
      // (finally closes again, which is a harmless no-op.)
      await writer.close().catch(() => {});

      await log({
        question, questionHash, cacheHit: false, llmCalled: true,
        citeChecked, citeWeak,
        bestBm25: stats.bestBm25, bestCosine: stats.bestCosine,
        topScore: stats.bestCosine,
        sourceIds: [...new Set(finalChunks.map((c) => c.sourceId))],
        chunkIds: finalChunks.map((c) => c.chunkId),
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      console.error('ask failed', privateContext ? 'private request' : err.stack || err.message);
      // Degrade in place: the reader already has the sources, give them the
      // excerpt fallback rather than an error page.
      // The reason and the message must agree. They did not: the reason
      // distinguished a quota refusal from an unreachable model while the
      // markdown was hard-coded to 'unavailable', so a reader who hit the rate
      // limit was told the model could not be reached.
      const rateLimited = Boolean(err?.quota);
      // Remember it briefly. The limit resets about every minute, so the flag
      // outlives it slightly and then clears itself.
      if (rateLimited) {
        await env.RATE.put('upstream:cooloff', '1', { expirationTtl: 90 })
          .catch(() => { /* a missed flag costs quality, never correctness */ });
      }
      await writer.write(encoder.encode(sse('degrade', {
        reason: rateLimited ? 'llm-quota' : 'llm-unavailable',
        answerMd: degradedMarkdown(finalChunks, rateLimited ? 'upstream-limit' : 'unavailable'),
      })));
      await writer.write(encoder.encode(sse('done', { slug: null })));
    } finally {
      await writer.close().catch(() => {});
      // Awaited, NOT ctx.waitUntil: this runs inside the pump, which is itself
      // already a waitUntil task running after the handler returned. Registering
      // a new one there throws. recordTokens never throws on its own. Runs on
      // every path that got usage back, after the reader's stream is closed.
      if (tokensSpent) {
        await recordTokens(env, isCode ? 'code' : isError ? 'error' : 'answer', tokensSpent);
      }
    }
  })();

  ctx.waitUntil(pump);

  return new Response(readable, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      ...cors,
    },
  });
}

/** Replays an already-known answer over the same SSE protocol the client expects. */
function streamPrerendered(payload, cors, meta = {}) {
  const notice = manualSnapshotNotice(payload.question, payload.citations || []);
  const answer = notice && !payload.answerMd.startsWith(notice) ? notice + '\n\n' + payload.answerMd : payload.answerMd;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(sse('meta', {
        question: payload.question,
        citations: (payload.citations || []).map((c) => ({...c, version: c.version || sourceVersion(c)})),
        excerpts: payload.excerpts || [],
        category: payload.category || null,
        ...meta,
      })));
      controller.enqueue(encoder.encode(sse('token', { t: stripGroundedMarker(answer) })));
      controller.enqueue(encoder.encode(sse('evidence', {claims: buildEvidence(answer, payload.citations || [], payload.excerpts || [])})));
      controller.enqueue(encoder.encode(sse('done', { slug: null })));
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      ...cors,
    },
  });
}

/**
 * The no-LLM fallback: real excerpts with links, clearly labelled as such.
 *
 * The reason matters and used to be thrown away. Every path through here said
 * "reached its daily answer limit", including the one taken when the model
 * refused the request outright — so a dead API key looked to everyone, me
 * included, like an ordinary quota reset that would clear on its own. It cost
 * a day of the site answering nothing while appearing to be working as designed.
 */
function degradedMarkdown(chunks, reason = 'ceiling') {
  const why = {
    ceiling: 'Sharp AI has reached its daily answer limit. Here are the documentation '
      + 'sections that match your question, unsummarised.',
    unavailable: 'Sharp AI could not reach the model that writes answers, so this is '
      + 'not an answer — it is the documentation the question matched, unsummarised. '
      + 'The sections are real and the links work.',
    // A fourth case, distinct from all three of the others: the model was
    // reached and refused because too much was asked of it at once. It is not
    // our daily ceiling, the site is not broken, and the reader's connection
    // is fine — the only useful instruction is to wait. Saying 'could not
    // reach the model' here sent people to check their wifi, which fixes
    // nothing, when the answer was thirty seconds away.
    // Not "we are busy" — that implies a crowd, and there usually isn't one.
    // The free tier allows only a handful of model calls per minute, which one
    // or two questions can use up on their own.
    'upstream-limit': 'The answer models are currently rate limited, so this '
      + 'is not an answer — it is the documentation the question matched, unsummarised. '
      + 'Try again later; the reset time depends on the model provider’s quota.',
    empty: 'Sharp AI did not produce an answer for this one. Here are the sections it '
      + 'retrieved, unsummarised.',
  }[reason] || 'Here are the documentation sections that match your question, unsummarised.';
  const lines = [`_${why}_`, ''];
  chunks.forEach((c, i) => {
    lines.push(`### ${i + 1}. ${c.pageTitle} › ${c.sectionTitle}`);
    lines.push(`[${c.sourceName} →](${c.sourceUrl})`);
    if (Number(c.canExcerpt) === 1) {
      const body = c.text.split('\n\n').slice(1).join('\n\n').trim();
      let excerpt = body.slice(0, 700) + (body.length > 700 ? '…' : '');
      if ((excerpt.match(/```/g) || []).length % 2) excerpt += '\n```';
      lines.push('', excerpt);
    } else {
      lines.push('', `_This section is under ${c.license} and cannot be excerpted here._`);
    }
    lines.push('');
  });
  return lines.join('\n');
}

/** Retrieval only — no LLM, no Turnstile. Powers the "sources" pane and debugging. */
async function handleSearch(request, env, url) {
  const cors = corsHeaders(env, request);
  const q = (url.searchParams.get('q') || '').trim().slice(0, Number(env.MAX_QUESTION_CHARS || 500));
  if (!q) return json({ error: 'empty-query' }, { status: 400 }, cors);
  const source = url.searchParams.get('source') || null;
  if (source && !corpusInfo.sources.some((item) => item.id === source)) {
    return json({error: 'unknown-source'}, {status: 400}, cors);
  }
  const { chunks, gate, stats } = await retrieve(env, q, {sourceId: source});
  return json({
    query: q, source, corpus: {updatedAt: corpusInfo.updatedAt, sdkVersion: corpusInfo.sdkVersion, manualVersion: corpusInfo.manualVersion},
    gate,
    stats,
    results: chunks.map((c) => ({
      chunkId: c.chunkId, sourceId: c.sourceId, sourceName: c.sourceName, pageTitle: c.pageTitle,
      sectionTitle: c.sectionTitle, headingPath: c.headingPath, url: c.sourceUrl,
      version: sourceVersion({sourceId: c.sourceId, sourceName: c.sourceName, url: c.sourceUrl}),
      mode: c.excerptMode || (Number(c.canExcerpt) === 1 ? 'full' : 'link'),
      category: c.category, license: c.license, canExcerpt: Number(c.canExcerpt) === 1 && (!c.excerptMode || c.excerptMode === 'full'),
      rrf: c.rrf, bm25: c.bm25, cosine: c.cosine,
      text: Number(c.canExcerpt) === 1 && (!c.excerptMode || c.excerptMode === 'full') ? c.text : null,
    })),
  }, {}, cors);
}

/**
 * Anonymous answer feedback. No Turnstile and no rate-limit spend: the barrier
 * has to be lower than the barrier to asking, or nobody reports anything and
 * the signal never arrives.
 */
async function handleFeedback(request, env) {
  const cors = corsHeaders(env, request);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'invalid-json' }, { status: 400 }, cors); }

  const verdict = body.verdict === 'up' ? 'up' : body.verdict === 'down' ? 'down' : null;
  const question = String(body.question || '').slice(0, 500);
  if (!verdict || !question) return json({ error: 'bad-request' }, { status: 400 }, cors);

  try {
    const { norm } = await cacheKeyFor(env, question);
    await env.DB.prepare(`
      INSERT INTO feedback (ts, question, question_hash, slug, verdict, reason, chunk_ids, source_ids, best_cosine, best_bm25)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).bind(
      new Date().toISOString(), question, await sha256hex(norm),
      body.slug || null, verdict, String(body.reason || '').slice(0, 300) || null,
      JSON.stringify(body.chunkIds || []), JSON.stringify(body.sourceIds || []),
      body.bestCosine ?? null, body.bestBm25 ?? null,
    ).run();
  } catch (err) {
    console.error('feedback failed', err.message);
  }
  return json({ ok: true }, {}, cors);
}

/**
 * What the indexed Competition Manual actually contains for this season.
 *
 * The season page needs to say plainly which parts of the manual exist and
 * which are still placeholders, and that answer changes the moment the manual
 * is re-ingested after kickoff. Reading it from the index rather than hardcoding
 * it means the page cannot claim the game is unpublished after it is published.
 */
async function handleManual(request, env) {
  const cors = corsHeaders(env, request);
  // Grouped by page_title, which carries the section NUMBER, not by
  // section_title alone. Two different sections can share a name — BIOBUZZ has
  // "SCORING ELEMENTS" at both 9.8 and 10.3.1 — and grouping by the bare name
  // merged them, so the page under-reported its own index and listed one
  // section where there are two.
  const rows = await env.DB.prepare(
    `SELECT page_title AS title, source_url AS url, sum(char_len) AS chars
       FROM chunks WHERE source_name = 'FTC Competition Manual'
      GROUP BY page_title ORDER BY min(ordinal)`,
  ).all().catch(() => null);

  const sections = rows?.results || [];
  // The game itself lives in the scoring/robot sections. If none of them are in
  // the index, the game has not been published yet.
  // Deliberately narrow. Section 12's construction rules are published while
  // the game itself is not, so matching "robot" or "match" would claim the game
  // had dropped when only the rules around it had.
  const GAME = /(game rules|scoring|randomi|field setup|game overview)/i;
  const gameSections = sections.filter((s) => GAME.test(s.title));

  return json({
    version: corpusInfo.manualVersion,
    updatedAt: corpusInfo.updatedAt,
    season: '2026-2027',
    name: 'BIOBUZZ',
    presentedBy: 'RTX',
    sections: sections.map((s) => ({ title: s.title, chars: s.chars })),
    sectionCount: sections.length,
    gamePublished: gameSections.length > 0,
    gameSections: gameSections.map((s) => s.title),
    manualUrl: sections[0]?.url || 'https://ftc-resources.firstinspires.org/ftc/game/manual',
    // no-store because the season page renders this and it changes the moment
    // the manual is re-ingested. Without it the edge served the old section
    // count after a publish, which is the one moment the page most needs to be
    // right.
  }, {}, { ...cors, 'cache-control': 'no-store' });
}

/**
 * How many distinct people asked something, and how many questions a day.
 *
 * There is no analytics here and there deliberately never was: the query log
 * stores no IP, user agent, referrer or country, so "who" is unanswerable from
 * it by design. The one countable trace is the rate-limit key, which exists to
 * ration questions and expires after about a day. That makes this a live
 * figure, not history — yesterday's askers are already gone, and that is the
 * intended trade, not a gap to fix by starting to retain them.
 *
 * Counts keys, never reads them: the id half is a salted hash and stays that
 * way. Behind ?deep=1 because listing KV on every health poll would spend
 * operations for a number almost no caller wants.
 */
async function audience(env) {
  const today = new Date().toISOString().slice(0, 10);
  let askers = 0;
  let cursor;
  try {
    do {
      const page = await env.RATE.list({ prefix: 'rl:d:', cursor, limit: 1000 });
      // The day sits at the END of the key (`rl:d:<id>:<day>`), so it cannot be
      // narrowed by prefix and has to be filtered here.
      askers += page.keys.filter((k) => k.name.endsWith(`:${today}`)).length;
      cursor = page.list_complete ? null : page.cursor;
    } while (cursor);
  } catch {
    return null;
  }
  // Questions per day is safe to keep: it counts asks, not askers.
  const daily = await env.DB.prepare(
    `SELECT substr(ts, 1, 10) AS day, count(*) AS questions,
            sum(cache_hit) AS from_cache
       FROM query_log GROUP BY day ORDER BY day DESC LIMIT 14`,
  ).all().catch(() => null);
  return { askersToday: askers, daily: daily?.results || [] };
}

async function handleHealth(request, env) {
  const cors = corsHeaders(env, request);
  const deep = new URL(request.url).searchParams.get('deep') === '1';
  const [chunkRow, answerRow, usage, tokens, people] = await Promise.all([
    env.DB.prepare('SELECT count(*) AS n FROM chunks').first().catch(() => null),
    env.DB.prepare('SELECT count(*) AS n FROM answers').first().catch(() => null),
    llmUsage(env).catch(() => null),
    tokenReport(env).catch(() => null),
    deep ? audience(env).catch(() => null) : null,
  ]);
  return json({
    ok: true,
    chunks: chunkRow?.n ?? null,
    corpus: { updatedAt: corpusInfo.updatedAt, manualVersion: corpusInfo.manualVersion, sdkVersion: corpusInfo.sdkVersion },
    answers: answerRow?.n ?? null,
    llm: usage,
    tokens,
    ...(people ? { audience: people } : {}),
    bindings: {
      d1: !!env.DB, vectorize: !!env.VECTORIZE, ai: !!env.AI,
      cache: !!env.CACHE, rate: !!env.RATE,
      gemini: !!env.GEMINI_API_KEY, turnstile: !!env.TURNSTILE_SECRET,
    },
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || TESTING_SITE_KEY,
  }, {}, cors);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      const p = url.pathname.replace(/\/+$/, '') || '/';

      if (p === '/api/ask' && request.method === 'POST') return await handleAsk(request, env, ctx);
      if (p === '/api/explain-error' && request.method === 'POST') {
        return await handleAsk(request, env, ctx, { isError: true });
      }
      if (p === '/api/feedback' && request.method === 'POST') return handleFeedback(request, env);
      if (p === '/api/search') return handleSearch(request, env, url);

      // The `answers` table is a PRIVATE cache, not a public corpus.
      //
      // /api/answers, /api/categories, /api/answer/:slug and /api/sitemap used to
      // serve rows straight out of it, which published every question anyone had
      // ever typed — including homework-help asks — to anyone who knew the URL,
      // and fed the /q/<slug> pages to search engines via the sitemap. Questions
      // are still stored (they make repeat asks free and instant) but they are no
      // longer readable from outside. Do not re-add a route that selects from
      // `answers` without deciding, deliberately, to publish student questions.
      if (p === '/api/usage') {
        // Read-only: polling this cannot spend a question.
        // A signed-in client sends its Firebase token so the meter reads its
        // own budget; an invalid token simply falls back to the IP count.
        const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
        const signedIn = bearer ? await verifyFirebaseToken(env, bearer).catch(() => null) : null;
        const [you, pool] = await Promise.all([ipUsage(env, request, signedIn?.ok ? signedIn : null), llmUsage(env)]);
        return json({ you, pool }, {}, { ...cors, 'cache-control': 'no-store' });
      }
      if (p === '/api/corpus') return json(corpusInfo, {}, { ...cors, 'cache-control': 'no-store' });
      if (p === '/api/manual') return handleManual(request, env);
      if (p === '/api/health' || p === '/') return handleHealth(request, env);

      return json({ error: 'not-found' }, { status: 404 }, cors);
    } catch (err) {
      console.error('unhandled request');
      return json({ error: 'internal' }, { status: 500 }, cors);
    }
  },
};
