/**
 * Finding the two part markers in what the model actually writes.
 *
 * The prompt asks for ===GROUNDED=== and ===BEYOND===. Production replies have
 * sent ===GROUNDED+==, ===B==, ===BEEOND=== and ===BETOND===, about one answer
 * in eight. Matching only the exact word showed the marker to the reader and,
 * worse, filed unsourced advice under the documented half. So position and
 * shape decide, not spelling: the first marker on its own line after the header
 * starts the second part.
 */
const BEYOND_EXACT = /={2,}BEYOND=*[ \t]*/;
const BEYOND_MANGLED = /(?:^|\n)[ \t]*={2,}[ \t]*(?!G)[A-Z+]{1,14}[ \t]*={2,}[ \t]*/;
// Closing === is optional only for the exact word ("===GROUNDED The...").
const HEADER = /^={2,}[ \t]*(?:GROUNDED\+?|(?!B)[A-Z+]{1,14}[ \t]*(?==))=*[ \t]*/;
const STRAY_GROUNDED = /={2,}(?:GROUNDED\+?=*|G[A-Z+]{2,13}={2,})[ \t]*/g;
/** One to three stray symbols alone on the first line: "^", "'". */
const LEAD_NOISE = /^\s*['"^~|;:,.\])}]{1,3}[ \t]*\r?\n/;

export const findHeader = (text) => text.match(HEADER);

export function findBeyond(text) {
  const found = [BEYOND_EXACT.exec(text), BEYOND_MANGLED.exec(text)].filter(Boolean);
  return found.sort((a, b) => a.index - b.index)[0] || null;
}

export const stripLeadNoise = (text) => text.replace(LEAD_NOISE, '');

export const stripGroundedMarker = (text) => text.replace(STRAY_GROUNDED, '');

/** A saved answer keeps only its documented half, whatever it was saved with. */
export function cleanSavedAnswer(text) {
  const body = stripLeadNoise(stripGroundedMarker(String(text)));
  const beyond = findBeyond(body);
  return (beyond ? body.slice(0, beyond.index) : body).trim();
}

export const CUT_SHORT_NOTE = '\n\n_This answer was cut short. Ask again to get all of it._';

/** True when prose stops on a bare word: "brackets for motors, servos, electrical". */
export function endsMidSentence(text) {
  const last = String(text).trim().split('\n').pop().trim();
  if (last.length < 40 || /^([-*#|>]|\d+\.|```)/.test(last)) return false;
  return /[a-z,]$/.test(last) && !/https?:\S+$/.test(last);
}
