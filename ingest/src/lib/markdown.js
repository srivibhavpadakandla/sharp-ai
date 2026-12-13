/**
 * Markdown / MDX -> normalised document, for docs kept as .md files.
 *
 * Like rst.js this is not a general parser. It splits a page at its headings
 * and leaves clean prose and code. Front matter, imports, images, HTML, page
 * components and site-generator shortcodes are dropped; text inside them stays.
 */
const FENCE = /^\s*(```|~~~)/;
/** A single code block longer than this is cut into several, at blank lines. */
const MAX_CODE = 3000;

const frontTitle = (front) => front.match(/^title:\s*(.+)$/m)?.[1].trim().replace(/^(["'])(.*)\1$/, '$2') || '';

const inline = (s) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
  .replace(/<!--.*?-->/g, '')
  .replace(/<\/?[A-Za-z][^<>]*>/g, '')
  .replace(/\{\{[<%].*?[>%]\}\}/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const cleanTitle = (s) => inline(s).replace(/\{#[^}]*\}\s*$/, '').replace(/[`*]/g, '').replace(/\s*#+\s*$/, '').trim();

/** Heading ids as GitHub, Docusaurus, Hugo and mdBook write them. */
function anchors() {
  const used = new Map();
  return (name) => {
    const base = name.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
    const n = used.get(base) || 0;
    used.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}

/** Cut long code at blank lines so no chunk is one enormous listing. */
export function splitCode(code, lang = '') {
  const out = [];
  let buf = [], len = 0;
  for (const block of code.replace(/\s+$/, '').split(/\n[ \t]*\n/)) {
    if (len && len + block.length > MAX_CODE) { out.push(buf.join('\n\n')); buf = []; len = 0; }
    buf.push(block); len += block.length + 2;
  }
  if (buf.length) out.push(buf.join('\n\n'));
  return out.filter((c) => c.trim()).map((c) => `\`\`\`${lang}\n${c}\n\`\`\``).join('\n\n');
}

/** MDX keeps some code as <JavaCode label="x">{`...`}</JavaCode>. Turn it into a fence. */
const componentCode = (md) => md.replace(
  /<(?:\w*Code\w*)([^>]*)>\s*\{`([\s\S]*?)`\}\s*<\/\w*Code\w*>/g,
  (_, attrs, code) => `\n${attrs.match(/label="([^"]+)"/)?.[1] || ''}\n\n\`\`\`java\n${code.replace(/\\`/g, '`').replace(/\\\$/g, '$')}\n\`\`\`\n`,
);

/**
 * @param {string} md
 * @param {{title?: string, include?: (line: string, inCode: boolean) => string | undefined}} [opts]
 *   include: swaps a snippet directive for the snippet it names
 * @returns {{pageTitle: string, sections: {level:number,title:string,anchor:string,body:string}[]}}
 */
export function parseMarkdown(md, { title = '', include } = {}) {
  let text = md.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  const front = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (front) text = text.slice(front[0].length);
  text = componentCode(text);

  const anchor = anchors();
  let pageTitle = (front && frontTitle(front[1])) || title;
  const sections = [];
  let current = { level: 1, title: pageTitle, anchor: '', lines: [] };
  const flush = () => { sections.push({ ...current, lines: undefined, body: current.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() }); };

  let code = null, lang = '', tag = false;
  for (const raw of text.split('\n')) {
    const swapped = include?.(raw, code !== null);
    const line = swapped ?? raw;
    if (code !== null) {
      if (FENCE.test(line)) { current.lines.push('', splitCode(code.join('\n'), lang), ''); code = null; } else code.push(line);
      continue;
    }
    if (FENCE.test(line) && !line.includes('\n')) { code = []; lang = line.trim().slice(3).match(/^[\w+-]+/)?.[0] || ''; continue; }
    if (swapped !== undefined) { current.lines.push('', swapped, ''); continue; }
    // A component's opening tag can run over several lines; none of it is prose.
    if (tag) { if (/\/?>\s*$/.test(line)) tag = false; continue; }
    if (/^\s*<[A-Za-z][^>]*$/.test(line)) { tag = true; continue; }
    if (/^(import|export)\s.+(from\s|=|['"];?\s*$)/.test(line)) continue;
    if (/^\s*(:::|!!!|\?\?\?)/.test(line)) {
      const kind = line.match(/(?::::|!!!|\?\?\?)\+?\s*(\w+)/)?.[1];
      if (kind) current.lines.push(`${kind[0].toUpperCase()}${kind.slice(1)}:`);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      const name = cleanTitle(h[2]);
      if (!name) continue;
      const slug = h[2].match(/\{#([\w-]+)\}/)?.[1] || anchor(name);
      if (h[1].length === 1 && !current.lines.join('').trim() && !sections.length) { pageTitle ||= name; current = { level: 1, title: pageTitle, anchor: '', lines: [] }; continue; }
      flush();
      current = { level: h[1].length, title: name, anchor: slug, lines: [] };
      continue;
    }
    current.lines.push(inline(line).replace(/\s+$/, ''));
  }
  if (code?.length) current.lines.push(splitCode(code.join('\n'), lang));
  flush();
  return { pageTitle, sections };
}
