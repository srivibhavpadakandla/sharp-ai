import { findBeyond, findHeader, stripGroundedMarker, stripLeadNoise } from './lib/markers.js';

// ---------------------------------------------------------------------------
// Splitting the two parts
// ---------------------------------------------------------------------------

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
/** Characters to see past a marker before judging whether stray symbols follow it. */
const NOISE_ROOM = 6;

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
    const marker = findHeader(lead);
    if (marker && (final || lead.length > marker[0].length + NOISE_ROOM)) {
      buffer = stripLeadNoise(lead.slice(marker[0].length)).replace(/^\r?\n/, '');
      headerDone = true;
      return true;
    }
    if (marker) return false;
    if (!final && lead.length < 64 && (!lead || (lead.startsWith('=') && !lead.includes('\n')))) return false;
    headerDone = true;
    return true;
  }

  function split(delta, final = false) {
    buffer += delta;
    let grounded = '', beyond = '';
    if (!inBeyond && !consumeHeader(final)) return {grounded, beyond};
    if (!inBeyond) {
      const marker = findBeyond(buffer);
      const ready = marker && (final || marker.index + marker[0].length + NOISE_ROOM < buffer.length);
      if (!ready) {
        const safe = final ? 0 : Math.max(0, buffer.length - 64);
        grounded = buffer.slice(0, safe);
        buffer = buffer.slice(safe);
      } else {
        grounded = buffer.slice(0, marker.index);
        beyond = stripLeadNoise(buffer.slice(marker.index + marker[0].length));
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
