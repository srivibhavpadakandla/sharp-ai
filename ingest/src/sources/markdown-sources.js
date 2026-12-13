/**
 * Openly licensed documentation kept as Markdown in a public repository. Each
 * is read in full and may be quoted with a citation; the licence is the one in
 * the repository it was taken from.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseMarkdown, splitCode } from '../lib/markdown.js';
import { filesUnder, vendor } from '../lib/files.js';
import { categorise } from '../../../worker/src/lib/categories.js';

/** `guides/tangents/_index.md` -> `guides/tangents` */
const slugOf = (file) => file.replace(/\.mdx?$/, '').replace(/(^|\/)(_?index|README)$/, '');

const markdownSource = ({ root, keep = /\.mdx?$/, skip = [], url, category, include, titles = {}, ...meta }) => ({
  meta: { canExcerpt: true, ...meta },
  loadDocuments() {
    const dir = vendor(root);
    return filesUnder(dir, keep).filter((f) => !skip.some((re) => re.test(f))).flatMap((file) => {
      const slug = slugOf(file), raw = fs.readFileSync(path.join(dir, file), 'utf8');
      if (/^draft:\s*true/m.test(raw.slice(0, 400))) return [];
      const { pageTitle, sections } = parseMarkdown(raw, { title: titles[slug], include: include?.(path.join(dir, file)) });
      const title = pageTitle || slug.split('/').pop().replace(/[-_]/g, ' ') || meta.sourceName;
      return [{
        sourceId: meta.sourceId, sourceName: meta.sourceName, license: meta.license, canExcerpt: true,
        category: category || categorise('', title), docPath: slug || 'index', pageTitle: title, pageUrl: url(slug, file),
        sections: sections.map((s) => (s.title ? s : { ...s, title })),
      }];
    });
  },
});

/** Road Runner's pages pull their code from tested samples: `<!-- sample: name -->`. */
function roadRunnerSamples() {
  const samples = new Map();
  const root = vendor('road-runner/road-runner-docs/app/TeamCode/src/main/java');
  for (const file of filesUnder(root, /\.java$/)) {
    let name = '', buf = [];
    const save = () => { if (name) samples.set(name, buf.join('\n')); name = ''; buf = []; };
    for (const line of fs.readFileSync(path.join(root, file), 'utf8').split('\n')) {
      const mark = line.match(/^\s*\/\/\s*sample:\s*(\w+)/);
      if (mark) { save(); name = mark[1]; } else if (/^\s*\/\/\s*end sample/i.test(line)) save(); else if (name) buf.push(line);
    }
    save();
  }
  return samples;
}

let samples;
/**
 * Road Runner. The docs site shows no licence, but its pages are built from the
 * library's own repository, which is MIT. Only 1.0 is indexed: the 0.5 pages
 * describe an API current teams cannot use and gave wrong answers.
 */
export const roadrunner = markdownSource({
  sourceId: 'roadrunner', sourceName: 'Road Runner', homepage: 'https://rr.brott.dev',
  license: 'MIT', licenseUrl: 'https://github.com/acmerobotics/road-runner/blob/master/LICENSE',
  attribution: 'Road Runner — Copyright (c) 2018 ACME Robotics — MIT', priority: 8, version: 'Road Runner 1.0',
  root: 'road-runner/road-runner-docs/site/content/raw-docs', skip: [/^v0-5\//, /^_index/, /guides\/tab\.md$/, /^v1-0\/tour\.md$/],
  category: 'odometry', url: (slug) => `https://rr.brott.dev/docs/${slug}/`,
  include: () => (line) => {
    const name = line.match(/<!--\s*sample:\s*(\w+)/)?.[1];
    if (!name) return undefined;
    const code = (samples ??= roadRunnerSamples()).get(name);
    return code ? splitCode(code, 'java') : '';
  },
});

export const ftcDashboard = markdownSource({
  sourceId: 'ftc-dashboard', sourceName: 'FTC Dashboard', homepage: 'https://acmerobotics.github.io/ftc-dashboard/',
  license: 'MIT', licenseUrl: 'https://github.com/acmerobotics/ftc-dashboard/blob/master/LICENSE',
  attribution: 'FTC Dashboard — Copyright (c) ACME Robotics — MIT', priority: 12,
  root: 'ftc-dashboard/docs', keep: /^[^/]+\.md$/, category: 'programming',
  titles: { '': 'FTC Dashboard' }, url: (slug) => `https://acmerobotics.github.io/ftc-dashboard/${slug}`,
});

/** mdBook snippets: `{{#rustdoc_include File.java:3:20}}` */
const bookSnippets = (page) => (line, inCode) => {
  const m = line.match(/\{\{#(?:rustdoc_)?include\s+([^:}]+)(?::(\d*))?(?::(\d*))?\}\}/);
  if (!m) return undefined;
  const file = path.join(path.dirname(page), m[1].trim());
  if (!fs.existsSync(file)) return '';
  const from = m[2] ? Number(m[2]) : 1, to = m[3] ? Number(m[3]) : m[2] && m[3] === undefined ? from : undefined;
  const code = fs.readFileSync(file, 'utf8').split('\n').slice(from - 1, to).join('\n');
  return inCode ? code : splitCode(code, path.extname(file).slice(1));
};

/** Short fixes for common FTC problems. Its Road Runner 0.5 pages are left out, as above. */
export const cookbook = markdownSource({
  sourceId: 'ftc-cookbook', sourceName: 'FTC Cookbook', homepage: 'https://cookbook.dairy.foundation',
  license: 'MIT', licenseUrl: 'https://github.com/dr-hextanium/cookbook/blob/main/LICENSE',
  attribution: 'FTC Cookbook — Copyright 2024 Cookbook Contributors — MIT', priority: 14,
  root: 'cookbook/src', skip: [/roadrunner_056/, /SUMMARY|contributors|tags/], include: bookSnippets,
  url: (slug) => `https://cookbook.dairy.foundation/${slug}.html`,
});

/** Control theory, path following and launcher calibration, written for FTC robots. */
export const controlLab = markdownSource({
  sourceId: 'control-lab', sourceName: 'Control Lab', homepage: 'https://stoicescueric.github.io/control-lab/',
  license: 'MIT', licenseUrl: 'https://github.com/stoicescueric/control-lab/blob/main/LICENSE',
  attribution: 'Control Lab — Copyright (c) 2026 Eric Stoicescu — MIT', priority: 15,
  root: 'control-lab/docs', skip: [/references|how-to-use|notation/], category: 'programming',
  url: (slug) => `https://stoicescueric.github.io/control-lab/docs/${slug}`,
});

export const advantageScope = markdownSource({
  sourceId: 'advantagescope', sourceName: 'AdvantageScope', homepage: 'https://docs.advantagescope.org',
  license: 'BSD 3-Clause', licenseUrl: 'https://github.com/Mechanical-Advantage/AdvantageScope/blob/main/LICENSE',
  attribution: 'AdvantageScope — Copyright (c) 2021-2026 Littleton Robotics — BSD 3-Clause', priority: 40,
  root: 'advantagescope/docs/docs', skip: [/^legal\//, /whats-new|champs-conference|phoenix|advantagescope-xr|gltf/], category: 'programming',
  url: (slug) => `https://docs.advantagescope.org/${slug}`,
});

/** VisionBench, the maintained successor of EOCV-Sim: run EasyOpenCV pipelines on a computer. */
export const visionBench = markdownSource({
  sourceId: 'visionbench', sourceName: 'VisionBench (EOCV-Sim)', homepage: 'https://github.com/deltacv/VisionBench',
  license: 'MIT', licenseUrl: 'https://github.com/deltacv/VisionBench/blob/main/LICENSE',
  attribution: 'VisionBench — Copyright (c) 2020 Sebastian Erives — MIT', priority: 45,
  root: 'visionbench', keep: /^(README\.md|documents\/(05|06|07|11)-.+\.md)$/, category: 'programming', titles: { '': 'VisionBench' },
  url: (_, file) => `https://github.com/deltacv/VisionBench/blob/main/${file}`,
});

/** What changed in each SDK release, from version 9 on. One page per release. */
const FIRST_RELEASE = 9;
export const sdkReleases = {
  meta: {
    sourceId: 'ftc-sdk-releases', sourceName: 'FTC SDK Release Notes', homepage: 'https://github.com/FIRST-Tech-Challenge/FtcRobotController/releases',
    license: 'BSD 3-Clause Clear', licenseUrl: 'https://github.com/FIRST-Tech-Challenge/FtcRobotController/blob/master/LICENSE',
    attribution: 'FTC SDK — Copyright (c) 2014-2022 FIRST — BSD 3-Clause Clear', canExcerpt: true, priority: 6,
    version: 'Version named in the release notes',
  },
  loadDocuments() {
    const { sections } = parseMarkdown(fs.readFileSync(vendor('ftc-sdk/README.md'), 'utf8'));
    const pages = [];
    let page = null;
    for (const s of sections) {
      const version = s.title.match(/^Version (\d+(?:\.\d+)*)/)?.[1];
      if (s.level <= 2) page = null;
      if (version && Number(version.split('.')[0]) >= FIRST_RELEASE) {
        page = { version, sections: [] };
        pages.push(page);
      }
      page?.sections.push(version ? { ...s, title: `FTC SDK ${version} release notes`, level: 1 } : s);
    }
    return pages.map((p) => ({
      sourceId: this.meta.sourceId, sourceName: this.meta.sourceName, license: this.meta.license, canExcerpt: true,
      category: 'programming', docPath: `v${p.version}`, pageTitle: `FTC SDK ${p.version} release notes`,
      pageUrl: `https://github.com/FIRST-Tech-Challenge/FtcRobotController/releases/tag/v${p.version}`,
      sections: p.sections.map((s) => ({ ...s, anchor: '' })),
    })).map((d) => ({ ...d, sections: mergeBodies(d) }));
  },
};
/** Release pages have no section anchors, so each release is one section the chunker splits by size. */
const mergeBodies = (doc) => [{ level: 1, title: doc.pageTitle, anchor: '', body: doc.sections.map((s, i) => [i ? `**${s.title}**` : '', s.body].filter(Boolean).join('\n\n')).filter(Boolean).join('\n\n') }];
