/**
 * Server-to-server callers: another site's own backend asking on behalf of its
 * signed-in users.
 *
 * A browser proves it is a person with Turnstile, and a Telemark student proves
 * who they are with a Firebase token. A partner's server can do neither: it has
 * no browser to run the widget in, and it deliberately sends nothing about the
 * person asking. So it presents a key instead, in `Authorization: Bearer`.
 *
 * PARTNER_KEYS is a secret (`wrangler secret put PARTNER_KEYS`), never a var:
 *
 *     driveforge:<at least 32 characters>,another-site:<its own key>
 *
 * The name before the colon is the partner; it becomes the rate-limit identity,
 * so every partner has one pooled daily budget (RATE_PER_DAY_PARTNER) and is
 * expected to ration its own users before it calls. A key says which SITE is
 * asking and nothing about which person, by design.
 */
const MIN_KEY_CHARS = 32;
const NAME = /^[a-z0-9][a-z0-9-]{1,31}$/;

function partnerTable(env) {
  const table = [];
  for (const entry of String(env.PARTNER_KEYS || '').split(',')) {
    const at = entry.indexOf(':');
    if (at < 1) continue;
    const name = entry.slice(0, at).trim();
    const key = entry.slice(at + 1).trim();
    // A short key is a guessable key. Ignored rather than honoured.
    if (NAME.test(name) && key.length >= MIN_KEY_CHARS) table.push({name, key});
  }
  return table;
}

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Compares digests, so neither the time taken nor the length says how close a guess was. */
async function sameKey(offered, expected) {
  const [a, b] = await Promise.all([digest(offered), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The bearer key on a request, or null when it carries none. */
export function partnerBearer(request) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(\S{1,512})$/i);
  return match ? match[1] : null;
}

/**
 * null                         no key was offered: not a partner request, carry on as before
 * {ok: false, reason}          a key was offered and is not one of ours
 * {ok: true, uid, partner}     a known partner; `uid` keys its own rate-limit bucket
 */
export async function verifyPartner(env, request) {
  const offered = partnerBearer(request);
  if (!offered) return null;
  const table = partnerTable(env);
  if (!table.length) return {ok: false, reason: 'not-configured'};
  let found = null;
  // Every entry is compared, so a miss costs the same as a hit.
  for (const entry of table) {
    if (await sameKey(offered, entry.key)) found = entry;
  }
  return found
    ? {ok: true, uid: `partner:${found.name}`, partner: found.name}
    : {ok: false, reason: 'unknown-key'};
}
