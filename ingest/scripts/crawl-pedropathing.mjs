// Discover every Pedro Pathing docs page. The site has no sitemap, and reading
// links off one section's navigation found only that section (28 pages), so
// this walks /docs links breadth-first from the docs root, capped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://pedropathing.com';
const MAX_PAGES = 300;
const SEEDS = ['/docs', '/docs/pathing'];
const cache = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../vendor/linkcache');

const clean = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
  .replace(/&quot;/g, '"').replace(/\s+/g, ' ').replace(/\s*(Previous|Next) Page$/i, '').trim();
const norm = (href) => new URL(href, ORIGIN).href.replace(/[?#].*$/, '').replace(/\/$/, '');

const links = new Map();
const queue = SEEDS.map(norm);
const visited = new Set();
while (queue.length && visited.size < MAX_PAGES) {
  const url = queue.shift();
  if (visited.has(url)) continue;
  visited.add(url);
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) { console.warn(`[pedro] ${url}: HTTP ${res.status}`); continue; }
  const html = await res.text();
  const pageTitle = clean(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '')
    || clean(html.match(/<title[^>]*>([^<]*)/i)?.[1] || '').replace(/\s*[|—–-]\s*Pedro.*$/i, '');
  if (url !== norm('/docs') && pageTitle && !links.has(url)) {
    links.set(url, { title: pageTitle, url, docPath: new URL(url).pathname.slice(1), headingPath: ['Pedro Pathing'] });
  }
  for (const m of html.matchAll(/<a\b[^>]*href="(\/docs[^"#]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const next = norm(m[1]);
    const title = clean(m[2]);
    if (!visited.has(next)) queue.push(next);
    // Prefer the link text the site's own navigation uses as the title.
    if (title && title.length <= 100 && next !== norm('/docs')) {
      const prev = links.get(next);
      links.set(next, { title: prev?.title || title, url: next, docPath: new URL(next).pathname.slice(1), headingPath: ['Pedro Pathing'] });
    }
  }
}
if (links.size < 10) throw new Error(`Pedro navigation incomplete: ${links.size} pages`);
fs.mkdirSync(cache, { recursive: true });
fs.writeFileSync(path.join(cache, 'pedropathing.json'), JSON.stringify([...links.values()], null, 1));
console.log(`[pedro] ${links.size} documentation pages discovered (${visited.size} fetched)`);
