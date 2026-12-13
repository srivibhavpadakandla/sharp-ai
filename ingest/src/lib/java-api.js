/**
 * Java source -> API reference: every public class, what its Javadoc says, and
 * its public members with their signatures. Method bodies are skipped.
 *
 * Used for open-source libraries that publish no readable API docs, so answers
 * can name methods that exist in the current release.
 */
const TYPE = /\b(class|interface|enum|@interface|record)\s+([A-Za-z_]\w*)/;

/** Javadoc comment -> plain text. */
export function docText(comment) {
  return comment
    .replace(/^\/\*\*|\*\/$/g, '').replace(/^[ \t]*\* ?/gm, '')
    .replace(/\{@(?:link|linkplain|code|literal)\s+([^}]*)\}/g, '$1')
    .replace(/<\/?(?:p|br|ul|ol|li|pre|code|b|i|em|strong|a|h\d|tt|table|tr|td|th)\b[^>]*>/gi, ' ')
    .replace(/^\s*@author.*$/gm, '')
    .replace(/^\s*@param\s+(\S+)/gm, '- $1:').replace(/^\s*@returns?\b/gm, '- returns').replace(/^\s*@(throws|see|deprecated)\b/gm, '- $1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .split('\n').map((l) => l.trim().replace(/\s+/g, ' ')).filter(Boolean).join('\n').trim();
}

/** Index just past the `}` matching the `{` at `i`, ignoring strings and comments. */
function closeBrace(src, i) {
  let depth = 0;
  for (; i < src.length; i += 1) {
    const two = src.slice(i, i + 2), c = src[i];
    if (two === '//') { i = src.indexOf('\n', i); if (i < 0) return src.length; continue; }
    if (two === '/*') { i = src.indexOf('*/', i) + 1; if (i < 1) return src.length; continue; }
    if (c === '"' || c === "'") { for (i += 1; i < src.length && src[i] !== c; i += 1) if (src[i] === '\\') i += 1; continue; }
    if (c === '{') depth += 1;
    if (c === '}') { depth -= 1; if (!depth) return i + 1; }
  }
  return src.length;
}

/** Declarations directly inside one block of source. */
function declarations(src) {
  const out = [];
  let i = 0, doc = '', start = 0, parens = 0;
  const take = (end, body = '') => {
    const signature = src.slice(start, end).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
    if (signature) out.push({ signature, doc, body });
    doc = ''; parens = 0;
  };
  while (i < src.length) {
    const two = src.slice(i, i + 2), c = src[i];
    if (two === '//') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (two === '/*') {
      const end = src.indexOf('*/', i) + 2;
      if (end < 2) break;
      if (src[i + 2] === '*' && !src.slice(start, i).trim()) { doc = docText(src.slice(i, end)); start = end; }
      i = end; continue;
    }
    if (c === '"' || c === "'") { for (i += 1; i < src.length && src[i] !== c; i += 1) if (src[i] === '\\') i += 1; i += 1; continue; }
    if (c === '(') parens += 1;
    if (c === ')') parens -= 1;
    if (c === '{' && !parens) {
      const end = closeBrace(src, i);
      // `x = new Foo() {...};` and `int[] a = {...};` go on to their semicolon.
      if (/=/.test(src.slice(start, i).replace(/@\w+\([^)]*\)/g, ''))) { i = end; continue; }
      take(i, src.slice(i + 1, end - 1));
      i = end; start = i; continue;
    }
    if (c === ';' && !parens) { take(i); i += 1; start = i; continue; }
    i += 1;
  }
  return out;
}

const tidy = (s) => s.replace(/@(?:Override|NonNull|Nullable|NotNull|SuppressWarnings\([^)]*\)|Deprecated|JvmStatic|JvmOverloads|SafeVarargs|FunctionalInterface)\s*/g, '')
  .replace(/\s*=.*$/, '').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();

/** @returns {{name:string, kind:string, pkg:string, signature:string, doc:string, members:{signature:string,doc:string}[]}[]} */
export function javaApi(source) {
  const pkg = source.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1] || '';
  const types = [];
  const walk = (src, outer, inInterface) => {
    for (const d of declarations(src)) {
      const type = d.signature.replace(/\([^)]*\)/g, '').match(TYPE);
      const isPublic = inInterface ? !/\bprivate\b/.test(d.signature) : /\b(public|protected)\b/.test(d.signature);
      if (!isPublic || !type || !d.body && !/\brecord\b/.test(d.signature)) continue;
      const kind = type[1], name = outer ? `${outer}.${type[2]}` : type[2], open = kind === 'interface' || kind === '@interface';
      let body = d.body, constants = '';
      if (kind === 'enum') {
        const cut = body.search(/;/);
        constants = (cut < 0 ? body : body.slice(0, cut)).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/\s+/g, ' ').trim().replace(/,$/, '');
        body = cut < 0 ? '' : body.slice(cut + 1);
      }
      const members = declarations(body)
        .filter((m) => !TYPE.test(m.signature.replace(/\([^)]*\)/g, '')))
        .filter((m) => (open ? !/\bprivate\b/.test(m.signature) : /\b(public|protected)\b/.test(m.signature)))
        .map((m) => ({ signature: tidy(m.signature), doc: m.doc }));
      types.push({ name, kind, pkg, signature: tidy(d.signature), doc: d.doc, members: constants ? [{ signature: constants.slice(0, 600), doc: 'Values' }, ...members] : members });
      walk(body, name, open);
    }
  };
  walk(source, '', false);
  return types;
}
