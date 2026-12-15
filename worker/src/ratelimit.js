/**
 * Per-IP rate limiting and the hard daily LLM ceiling, both on Workers KV.
 *
 * Two things to know about KV here:
 *   1. It is eventually consistent, so these counters are approximate. That is
 *      fine — this is an abuse damper, not an accounting system.
 *   2. The free tier allows 1000 writes/day. An uncached question costs about
 *      three (minute bucket, day bucket, answer cache), which is why
 *      LLM_DAILY_CEILING defaults to 200 rather than something larger.
 */

/** IPs are hashed and never stored in the log; only the hash reaches KV. */
async function hashIp(ip, salt = 'sharp-ai') {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0')).join('');
}

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);
const minuteKey = (d = new Date()) => d.toISOString().slice(0, 16);

async function bump(kv, key, ttl) {
  const current = Number((await kv.get(key)) || 0);
  const next = current + 1;
  await kv.put(key, String(next), { expirationTtl: ttl });
  return next;
}

/** Signed-in students get separate budgets, including on a shared school network. */
export async function checkRateLimit(env, request, identity = null) {
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || '0.0.0.0';
  const id = identity?.uid ? `u:${await hashIp(identity.uid, env.FIREBASE_PROJECT_ID)}` : await hashIp(ip);

  // A partner is one pooled bucket for a whole site (partner.js), so it has its
  // own allowance; the partner rations its own users before it calls.
  const perMin = identity?.partner
    ? Number(env.RATE_PER_MIN_PARTNER || env.RATE_PER_MIN || 10)
    : Number(env.RATE_PER_MIN || 10);
  const perDay = identity?.partner
    ? Number(env.RATE_PER_DAY_PARTNER || 150)
    : identity?.uid
      ? Number(env.RATE_PER_DAY_SIGNED_IN || 60)
      : Number(env.RATE_PER_DAY || 100);

  const mKey = `rl:m:${id}:${minuteKey()}`;
  const dKey = `rl:d:${id}:${dayKey()}`;

  const [mCount, dCount] = await Promise.all([
    env.RATE.get(mKey).then(Number),
    env.RATE.get(dKey).then(Number),
  ]);

  if (mCount >= perMin) {
    return { ok: false, retryAfter: 60, scope: 'minute', limit: perMin };
  }
  if (dCount >= perDay) {
    return { ok: false, retryAfter: 3600, scope: 'day', limit: perDay };
  }

  return {
    ok: true,
    // Surfaced so the UI can show what is left before someone hits a wall
    // mid-thought, rather than only finding out when they are refused.
    dayUsed: dCount || 0,
    dayLimit: perDay,
    minUsed: mCount || 0,
    minLimit: perMin,
    /** Called only once the request is actually going to do work. */
    async commit() {
      await Promise.all([
        bump(env.RATE, mKey, 120),
        bump(env.RATE, dKey, 90000),
      ]);
    },
  };
}

/**
 * The hard daily LLM ceiling. Reserving before the call (rather than counting
 * after) means a burst cannot overshoot the free tier.
 */
export async function reserveLlmCall(env) {
  const ceiling = Number(env.LLM_DAILY_CEILING || 200);
  const key = `llm:${dayKey()}`;
  const used = Number((await env.RATE.get(key)) || 0);
  if (used >= ceiling) return { granted: false, used, ceiling };
  // Also count the minute. The daily ceiling is ours and generous; the limit
  // that actually bites is the upstream free tier's per-minute allowance, and
  // nothing was watching it. The two counters are independent, so they are
  // written together rather than one after the other.
  const mKey = `llmmin:${minuteKey()}`;
  const [, spent] = await Promise.all([
    env.RATE.put(key, String(used + 1), { expirationTtl: 90000 }),
    (async () => {
      const next = Number((await env.RATE.get(mKey)) || 0) + 1;
      await env.RATE.put(mKey, String(next), { expirationTtl: 120 })
        .catch(() => { /* pacing is advisory; never fail a call over it */ });
      return next;
    })(),
  ]);
  return { granted: true, used: used + 1, ceiling, thisMinute: spent };
}

/**
 * How many model calls this minute has already spent.
 *
 * Used to decide whether a question can afford the agentic pass, which costs
 * two calls before the answer costs its one. Measured on the free tier: four
 * questions spent twelve calls and the upstream refused the last two.
 */
export async function callsThisMinute(env) {
  return Number((await env.RATE.get(`llmmin:${minuteKey()}`).catch(() => 0)) || 0);
}

export async function llmUsage(env) {
  const ceiling = Number(env.LLM_DAILY_CEILING || 200);
  const used = Number((await env.RATE.get(`llm:${dayKey()}`)) || 0);
  return { used, ceiling, remaining: Math.max(0, ceiling - used) };
}

/** The caller's own daily usage, without spending any of it. */
/**
 * Today's count for whoever is asking, keyed exactly as checkRateLimit keys
 * it: by account when signed in (with the signed-in limit), else by IP.
 */
export async function ipUsage(env, request, identity = null) {
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || '0.0.0.0';
  const id = identity?.uid ? `u:${await hashIp(identity.uid, env.FIREBASE_PROJECT_ID)}` : await hashIp(ip);
  const perDay = identity?.uid
    ? Number(env.RATE_PER_DAY_SIGNED_IN || 60)
    : Number(env.RATE_PER_DAY || 100);
  const used = Number((await env.RATE.get(`rl:d:${id}:${dayKey()}`)) || 0);
  return { used, limit: perDay, remaining: Math.max(0, perDay - used) };
}
