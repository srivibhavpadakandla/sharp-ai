/**
 * Open-source FTC libraries, read from their code: an API reference built from
 * the public classes, and the sample programs teams copy from. Both carry the
 * library's own licence, so they can be quoted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { javaApi } from '../lib/java-api.js';
import { splitCode } from '../lib/markdown.js';
import { filesUnder, vendor } from '../lib/files.js';

/** A library's version, read when asked for: the checkout only exists where the index is built. */
const gradleVersion = (root, name) => {
  const file = vendor(root, 'gradle.properties');
  const version = fs.existsSync(file) && fs.readFileSync(file, 'utf8').match(/^version=(.+)$/m)?.[1].trim();
  return version ? `${name} ${version}` : undefined;
};

const PART = 2600;

/** Group lines into parts of about PART characters. */
function parts(lines) {
  const out = [[]];
  let len = 0;
  for (const line of lines) {
    if (len && len + line.length > PART) { out.push([]); len = 0; }
    out.at(-1).push(line); len += line.length + 1;
  }
  return out.map((p) => p.join('\n')).filter((p) => p.trim());
}

const record = (meta, { docPath, title, heading, url, category, text, part = 0, partCount = 1 }) => ({
  sourceId: meta.sourceId, sourceName: meta.sourceName, docPath: part ? `${docPath}~${part}` : docPath,
  pageTitle: title, sectionTitle: title, headingPath: heading, anchor: '', sourceUrl: url, category, license: meta.license,
  canExcerpt: 1, text, ordinal: 0, part, partCount,
});

const apiSource = ({ roots, url, category, skip = /$^/, release, ...meta }) => ({
  meta: { canExcerpt: true, ...meta, get version() { return release?.(); } },
  loadChunks() {
    const out = [];
    for (const root of roots) {
      const dir = vendor(root);
      for (const file of filesUnder(dir, /src\/main\/java\/.+\.java$/).filter((f) => !skip.test(f))) {
        for (const t of javaApi(fs.readFileSync(path.join(dir, file), 'utf8'))) {
          if (!t.members.length && !t.doc) continue;
          const lines = t.members.map((m) => `\`${m.signature}\`${m.doc ? `\n${m.doc}` : ''}\n`);
          const bodies = parts([t.doc, ...lines].filter(Boolean));
          bodies.forEach((body, i) => out.push(record(meta, {
            docPath: `${t.pkg}.${t.name}`, title: t.name, heading: `${meta.sourceName} > ${t.pkg} > ${t.name}`, url: url(root, file), category: category(file),
            part: bodies.length > 1 ? i + 1 : 0, partCount: bodies.length,
            text: `# ${meta.sourceName}\n## ${t.name}${bodies.length > 1 ? ` (part ${i + 1} of ${bodies.length})` : ''}\n\n`
              + `${t.kind} in package ${t.pkg}: \`${t.signature}\`\n\n${body}`,
          })));
        }
      }
    }
    return out.map((c, ordinal) => ({ ...c, ordinal }));
  },
});

const words = (name) => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/_/g, ' ');

const codeSource = ({ root, keep, skip = /$^/, url, category, about, ...meta }) => ({
  meta: { canExcerpt: true, ...meta },
  loadChunks() {
    const dir = vendor(root), out = [];
    for (const file of filesUnder(dir, keep).filter((f) => !skip.test(f))) {
      const name = path.basename(file, '.java');
      const code = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\/\*[\s\S]*?\*\/\s*/, '').replace(/^import .*\n/gm, '').trim();
      if (code.length < 200) continue;
      const pieces = splitCode(code, 'java').split(/\n\n(?=```java\n)/);
      pieces.forEach((piece, i) => out.push(record(meta, {
        docPath: file.replace(/\.java$/, ''), title: words(name), heading: `${meta.sourceName} > ${path.dirname(file).split('/').pop()} > ${name}`, url: url(file), category,
        part: pieces.length > 1 ? i + 1 : 0, partCount: pieces.length,
        text: `# ${meta.sourceName}\n## ${words(name)}${pieces.length > 1 ? ` (part ${i + 1} of ${pieces.length})` : ''}\n\n${about(file, name)}\n\n${piece}`,
      })));
    }
    return out.map((c, ordinal) => ({ ...c, ordinal }));
  },
});

const PEDRO = 'https://github.com/Pedro-Pathing';
/**
 * Pedro Pathing 3 itself. The docs site has no licence and stays
 * summarise-only, but the library and its quickstart are BSD, so the methods
 * and the tuning programs can be quoted exactly.
 */
export const pedroApi = apiSource({
  sourceId: 'pedro-api', sourceName: 'Pedro Pathing API', homepage: `${PEDRO}/PedroPathing`,
  license: 'BSD 3-Clause', licenseUrl: `${PEDRO}/PedroPathing/blob/main/LICENSE`,
  attribution: 'Pedro Pathing — Copyright (c) 2026 Pedro Pathing — BSD 3-Clause', priority: 9,
  release: () => gradleVersion('pedro-lib', 'Pedro Pathing'),
  roots: ['pedro-lib'], skip: /utils\/(Pair|DebugString|BijectiveMap)|PolynomialMatrix|BasisMatrix|Memoize/,
  url: (_, file) => `${PEDRO}/PedroPathing/blob/main/${file}`, category: () => 'odometry',
});

export const pedroQuickstart = codeSource({
  sourceId: 'pedro-quickstart', sourceName: 'Pedro Pathing Quickstart', homepage: `${PEDRO}/Quickstart`,
  license: 'BSD 3-Clause Clear', licenseUrl: `${PEDRO}/Quickstart/blob/master/LICENSE`,
  attribution: 'Pedro Pathing Quickstart — Copyright (c) 2014-2022 FIRST — BSD 3-Clause Clear', priority: 9,
  root: 'pedro-quickstart', keep: /^TeamCode\/src\/main\/java\/.+\.java$/, category: 'odometry',
  url: (file) => `${PEDRO}/Quickstart/blob/master/${file}`,
  about: (_, name) => `${words(name)} from the Pedro Pathing quickstart project, the code teams run to set up and tune Pedro Pathing on their own robot.`,
});

const SOLVERS = 'https://github.com/FTC-23511/SolversLib';
const solversLicence = { license: 'BSD 3-Clause', licenseUrl: `${SOLVERS}/blob/master/23511-LICENSE`, attribution: 'SolversLib — Copyright 2026 Seattle Solvers, Copyright (c) 2009-2026 FIRST — BSD 3-Clause' };
export const solversApi = apiSource({
  sourceId: 'solverslib-api', sourceName: 'SolversLib API', homepage: SOLVERS, ...solversLicence, priority: 13,
  roots: ['solverslib'], skip: /^examples\/|\/old\/|\/spline\/|trajectory\/constraint/,
  url: (_, file) => `${SOLVERS}/blob/master/${file}`,
  category: (file) => (/hardware/.test(file) ? 'electronics' : /drivebase|swerve/.test(file) ? 'drivetrains' : /kinematics|geometry|purepursuit|trajectory|pedro/.test(file) ? 'odometry' : 'programming'),
});

export const solversSamples = codeSource({
  sourceId: 'solverslib-samples', sourceName: 'SolversLib Samples', homepage: `${SOLVERS}/tree/master/examples`, ...solversLicence, priority: 16,
  root: 'solverslib', keep: /^examples\/.+\.java$/, skip: /OldCommandSample/, category: 'programming',
  url: (file) => `${SOLVERS}/blob/master/${file}`,
  about: (file) => `Example program from SolversLib, the maintained successor of FTCLib (${path.dirname(file).split('/').pop()}).`,
});
