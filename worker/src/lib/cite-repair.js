/**
 * Put bracket numbers back where the model wrote section titles instead.
 *
 * Some replies cite "(FTC Docs — USB Port Selection Best Practices, ...)" or
 * "(FTC Docs, USB Port Selection Best Practices; ...)" with
 * no numbers at all, which leaves the answer with no evidence panel and no
 * citation check. The titles are ours, copied from the prompt, so they can be
 * matched exactly. Anything that does not match is left alone.
 */
const MAX_HELD = 1200;

function closingParen(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')' && (depth -= 1) === 0) return i;
  }
  return -1;
}

export function createCitationRepair(citations) {
  const byPath = citations
    .filter((c) => c.sourceName && c.headingPath)
    .flatMap((c) => [' — ', ', ', ': ', ' > '].map((join) => ({n: c.n, name: c.sourceName, label: `${c.sourceName}${join}${c.headingPath}`})))
    .sort((a, b) => b.label.length - a.label.length);
  const names = [...new Set(byPath.map((c) => `(${c.name}`))];
  let held = '';

  const numbersIn = (inner) => {
    let rest = inner;
    const numbers = [];
    for (const {n, label} of byPath) {
      if (!rest.includes(label)) continue;
      numbers.push(n);
      rest = rest.split(label).join('');
    }
    // Only a list of titles is replaced; a real aside keeps its words.
    return numbers.length && !/[a-z0-9]{2}/i.test(rest.replace(/\band\b/g, '')) ? numbers.sort((a, b) => a - b) : null;
  };

  function drain(final) {
    let out = '';
    while (held) {
      const open = held.indexOf('(');
      if (open === -1) { out += held; held = ''; break; }
      out += held.slice(0, open);
      held = held.slice(open);
      const possible = names.some((name) => name.startsWith(held.slice(0, name.length)) || held.startsWith(name));
      const close = possible ? closingParen(held) : -1;
      if (possible && close === -1 && !final && held.length < MAX_HELD) break;
      if (close === -1) { out += held[0]; held = held.slice(1); continue; }
      const numbers = numbersIn(held.slice(1, close));
      if (!numbers) { out += held[0]; held = held.slice(1); continue; }
      out += `[${numbers.join(', ')}]`;
      held = held.slice(close + 1);
    }
    return out;
  }

  return {
    push(text) { held += text; return drain(false); },
    end() { return drain(true); },
  };
}

/**
 * Keep citation groups where they can be read.
 *
 * A group repeating numbers its paragraph already carries is dropped, and one
 * glued to a closing code fence is moved off it: "``` [13]" does not close the
 * fence, so everything after it renders as code.
 */
const TRAILING_GROUP = /(^|\s)\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\][ \t]*$/;

export function createCitationTidy() {
  let buffer = '', sent = 0, inCode = false;
  let seen = new Set(), recent = new Set();

  const numbers = (group) => group.split(',').map((n) => Number(n.trim()));
  const note = (text) => {
    for (const m of text.matchAll(/(?<![\w\]])\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g)) for (const n of numbers(m[1])) seen.add(n);
  };

  function line(text) {
    const glued = text.match(/^(\s*```)[ \t]+(\[[\d, ]+\])\s*$/);
    if (/^\s*```/.test(text)) {
      inCode = !inCode;
      return glued ? `${glued[1]}\n\n${glued[2]}` : text;
    }
    if (inCode) return text;
    if (!text.trim()) { if (seen.size) recent = seen; seen = new Set(); return text; }
    const tail = text.match(TRAILING_GROUP);
    if (!tail) { note(text); return text; }
    const before = text.slice(0, tail.index);
    note(before);
    const known = before.trim() || seen.size ? seen : recent;
    if (numbers(tail[2]).every((n) => known.has(n))) return before;
    note(text);
    return text;
  }

  /** Text that cannot be part of a trailing group or a fence goes out at once. */
  function safeLength(text) {
    if (/^\s*`{0,3}/.exec(text)[0].length === text.length || /^\s*```/.test(text)) return 0;
    const hold = text.search(/\s*(?:\[[\d, ]*\]?)?[ \t]*$/);
    return hold === -1 ? text.length : hold;
  }

  return {
    push(text) {
      buffer += text;
      let out = '', end;
      while ((end = buffer.indexOf('\n')) !== -1) {
        out += line(buffer.slice(0, end)).slice(sent) + '\n';
        buffer = buffer.slice(end + 1);
        sent = 0;
      }
      const safe = inCode ? 0 : safeLength(buffer);
      if (safe > sent) { out += buffer.slice(sent, safe); sent = safe; }
      return out;
    },
    end() {
      const out = line(buffer).slice(sent);
      buffer = ''; sent = 0;
      return out;
    },
  };
}
