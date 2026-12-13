/**
 * Documentation that FTC teams rely on but which is not openly licensed.
 *
 * Each of these is indexed by metadata only — title, heading path, URL — and
 * registered with canExcerpt false, so the Worker contributes the link and
 * never the text. See lib/linkindex.js for why.
 *
 * If any of these publishes an open licence later, the source moves to a full
 * Sphinx/Markdown adapter and can_excerpt flips to true. Nothing else changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseGitbookSummary, resolveSitemap, fetchTitle, linkChunks } from '../lib/linkindex.js';

const CACHE = path.join(process.cwd(), 'vendor', 'linkcache');

async function cached(name, fn) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `${name}.json`);
  if (fs.existsSync(file) && (process.env.REFRESH_LINKS !== '1' || name.startsWith('pedropathing'))) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const data = await fn();
  if (!data.length) throw new Error(`${name}: refresh returned no pages; preserving the previous cache`);
  fs.writeFileSync(file, JSON.stringify(data, null, 1));
  return data;
}

const gitbook = (id, name, homepage, repo, branch, category, urlFor) => ({
  meta: {
    sourceId: id, sourceName: name, homepage,
    license: 'All rights reserved (no licence published)',
    licenseUrl: null,
    attribution: `${name} — ${homepage} — indexed by title and link only`,
    canExcerpt: false, priority: 60, linkOnly: true,
    category: () => category,
  },
  async loadChunks() {
    const entries = await cached(id, async () => {
      const res = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/SUMMARY.md`);
      if (!res.ok) throw new Error(`${id}: SUMMARY.md ${res.status}`);
      return parseGitbookSummary(await res.text(), { baseUrl: homepage, urlFor });
    });
    return linkChunks(entries, this.meta);
  },
});

/** Parent folders of a page as readable names, for sites whose titles are only "Specifications" or "Examples". */
const pathTrail = (slug) => slug.split('/').slice(0, -1).map((s) => s.replace(/[-_+]+/g, ' ').replace(/\bam (\d+)/, 'am-$1').trim());

const sitemapped = (id, name, homepage, sitemap, category, keep = () => true, trail = false) => ({
  meta: {
    sourceId: id, sourceName: name, homepage,
    license: 'All rights reserved (no licence published)',
    licenseUrl: null,
    attribution: `${name} — ${homepage} — indexed by title and link only`,
    canExcerpt: false, priority: 60, linkOnly: true,
    category: () => category,
  },
  async loadChunks() {
    const entries = await cached(id, async () => {
      const urls = (await resolveSitemap(sitemap)).filter(keep);
      const out = [];
      for (let i = 0; i < urls.length; i += 8) {
        const batch = await Promise.all(urls.slice(i, i + 8).map(async (url) => {
          const title = await fetchTitle(url);
          if (!title) return null;
          const slug = new URL(url).pathname.replace(/^\/|\/$/g, '') || 'index';
          return { title, headingPath: trail ? pathTrail(slug) : [], url, docPath: slug };
        }));
        out.push(...batch.filter(Boolean));
      }
      console.log(`[links] ${id}: ${out.length}/${urls.length} titles refreshed`);
      return out;
    });
    return linkChunks(entries, this.meta);
  },
});

// The site's own sitemap lists 28 pages; the repo's SUMMARY.md only 19.
export const ctrlaltftc = sitemapped(
  'ctrlaltftc', 'CTRL ALT FTC', 'https://www.ctrlaltftc.com',
  'https://www.ctrlaltftc.com/sitemap.xml', 'programming',
);

/**
 * FTCLib. docs.ftclib.org was taken over by a gambling site in late 2026, so
 * every indexed link sent students there. The docs still live in the GitHub
 * repo, so pages now link to the Markdown files at the last release tag.
 */
const FTCLIB_REPO = 'https://github.com/FTCLib/FTCLib-Docs';
export const ftclib = gitbook(
  'ftclib', 'FTCLib', FTCLIB_REPO,
  'FTCLib/FTCLib-Docs', 'v2.1.0', 'programming',
  (file) => `${FTCLIB_REPO}/blob/v2.1.0/${file}`,
);

/** Limelight vision camera docs. Product docs only, not the blog or EULA. */
export const limelight = sitemapped(
  'limelight', 'Limelight Docs', 'https://docs.limelightvision.io',
  'https://docs.limelightvision.io/sitemap.xml', 'electronics',
  (url) => url.includes('/docs/'),
);

/** NextFTC, a command-based FTC library teams are moving to. */
export const nextftc = sitemapped(
  'nextftc', 'NextFTC', 'https://nextftc.dev',
  'https://nextftc.dev/sitemap-index.xml', 'programming',
);

/**
 * SolversLib, the maintained fork of FTCLib. The site keeps a sitemap per old
 * release; only the current pages are indexed so answers never cite an old
 * version's API.
 */
export const solverslib = sitemapped(
  'solverslib', 'SolversLib', 'https://docs.seattlesolvers.com',
  'https://docs.seattlesolvers.com/sitemap-pages.xml', 'programming',
);

export const rev = sitemapped(
  'rev', 'REV Robotics Docs', 'https://docs.revrobotics.com',
  'https://docs.revrobotics.com/sitemap.xml', 'electronics',
);


/**
 * Pedro Pathing. The most-refused topic in the query log by a wide margin —
 * every one of the six most recent refusals before this was asked about it.
 *
 * No licence and no sitemap, and the docs nav is client-rendered, so the link
 * list is captured with a headless browser and cached. Titles and URLs only,
 * like the rest of the link-only sources.
 */
export const pedropathing = {
  meta: {
    sourceId: 'pedropathing', sourceName: 'Pedro Pathing',
    homepage: 'https://pedropathing.com',
    license: 'No licence published — summarised, never reproduced',
    licenseUrl: null,
    attribution: 'Pedro Pathing — https://pedropathing.com — paraphrased, not reproduced',
    canExcerpt: false,
    summarizeOnly: true,
    priority: 30,
    category: () => 'odometry',
  },

  /**
   * Promoted from link-only to SUMMARISE. Titles alone could route someone to
   * the tuning page but could not tell them what tuning involves, and Pedro
   * Pathing is the single most asked-about topic in the query log.
   *
   * The docs publish no licence, so the same rule as the Competition Manual
   * applies: the text reaches the model and nothing else. It is never placed in
   * excerpts, so it cannot appear in the sources panel or on a /q/ page — the
   * answer explains the concept in its own words and links the page.
   */
  async loadChunks() {
    const pages = await cached('pedropathing-content', async () => {
      throw new Error('run ingest/scripts/crawl-pedropathing-content.mjs first');
    });
    const out = [];
    for (const page of pages) {
      const body = String(page.text || '').trim();
      if (body.length < 200) continue;
      // Split long pages on blank lines so a chunk is never cut mid-paragraph.
      const parts = [];
      let buf = [], len = 0;
      for (const para of body.split(/\n\s*\n/)) {
        if (len && len + para.length > 2400) { parts.push(buf.join('\n\n')); buf = []; len = 0; }
        buf.push(para); len += para.length + 2;
      }
      if (buf.length) parts.push(buf.join('\n\n'));

      parts.forEach((text, i) => {
        out.push({
          sourceId: this.meta.sourceId,
          sourceName: this.meta.sourceName,
          docPath: page.docPath + (parts.length > 1 ? `-${i + 1}` : ''),
          pageTitle: page.title,
          sectionTitle: page.title,
          headingPath: `Pedro Pathing > ${page.title}`,
          anchor: '',
          sourceUrl: page.url,
          category: 'odometry',
          license: this.meta.license,
          canExcerpt: 0,
          excerptMode: 'summarize',
          text: `# Pedro Pathing\n## ${page.title}\n\n${text}`,
          ordinal: out.length,
          part: parts.length > 1 ? i + 1 : 0,
          partCount: parts.length,
        });
      });
    }
    return out;
  },
};

/**
 * The official FIRST rules surfaces. These are FIRST copyright and not openly
 * licensed, so only the landing pages are named and linked — never a rule and
 * never its wording. Sharp AI should be able to answer "where are the rules"
 * with the right destination instead of a shrug.
 */
export const firstRules = {
  meta: {
    sourceId: 'first-rules', sourceName: 'FIRST Official',
    homepage: 'https://www.firstinspires.org',
    license: 'FIRST copyright — not openly licensed',
    licenseUrl: null,
    attribution: 'FIRST — https://www.firstinspires.org — landing pages linked, no text reproduced',
    canExcerpt: false, priority: 1, linkOnly: true,
    category: () => 'rules',
  },
  async loadChunks() {
    const entries = [
      {
        title: 'Game and Season Materials — Competition Manual, Game Manual Part 1 and Part 2',
        url: 'https://ftc-resources.firstinspires.org/ftc/game',
        docPath: 'game-and-season-info', headingPath: ['FIRST Official'],
      },
      {
        title: 'Official FTC Question and Answer System — binding rule interpretations',
        url: 'https://ftc.game',
        docPath: 'qa', headingPath: ['FIRST Official'],
      },
    ];
    return linkChunks(entries, this.meta);
  },
};

/**
 * Chief Delphi — FTC-tagged topics only.
 *
 * The full forum sitemap is 22 files of 10,000 URLs each: roughly 220,000
 * pages, overwhelmingly FRC. Indexing that would be seventy times the whole
 * rest of the corpus and would bury real FTC documentation under unrelated
 * discussion. Discourse exposes /tag/ftc.json, which is the correct filter, so
 * only FTC-tagged threads are indexed — titles and links, capped.
 */
export const chiefdelphi = {
  meta: {
    sourceId: 'chiefdelphi', sourceName: 'Chief Delphi',
    homepage: 'https://www.chiefdelphi.com',
    license: 'Community forum posts — not openly licensed',
    licenseUrl: null,
    attribution: 'Chief Delphi — https://www.chiefdelphi.com — FTC-tagged threads, title and link only',
    canExcerpt: false, priority: 70, linkOnly: true,
    category: () => 'programming',
  },
  async loadChunks() {
    const entries = await cached('chiefdelphi', async () => {
      const out = [];
      const seen = new Set();
      for (let page = 0; page < 10; page += 1) {
        const res = await fetch(`https://www.chiefdelphi.com/tag/ftc.json?page=${page}`, {
          headers: { 'user-agent': 'sharp-ai-indexer' },
          signal: AbortSignal.timeout(25000),
        });
        if (!res.ok) break;
        const topics = (await res.json())?.topic_list?.topics || [];
        if (!topics.length) break;
        for (const t of topics) {
          if (seen.has(t.id)) continue;
          seen.add(t.id);
          out.push({
            title: t.title,
            url: `https://www.chiefdelphi.com/t/${t.slug}/${t.id}`,
            docPath: `t/${t.id}`,
            headingPath: ['Chief Delphi', 'FTC'],
          });
        }
      }
      return out;
    });
    return linkChunks(entries, this.meta);
  },
};

export const ftcCommunity = sitemapped(
  'ftc-community', 'FTC Community', 'https://ftc-community.firstinspires.org',
  'https://ftc-community.firstinspires.org/sitemap.xml', 'rules',
);

/**
 * FRC Zero. FRC rather than FTC, but its control-theory, wiring and mechanism
 * write-ups carry over directly, and the captain asked for it explicitly. The
 * source name makes the distinction visible in every citation.
 */
export const frczero = sitemapped(
  'frczero', 'FRC Zero (FRC)', 'https://www.frczero.org',
  'https://www.frczero.org/sitemap.xml', 'programming',
);

/** Servo maker's manuals: programming modes, torque and spline data for the servos most teams run. */
export const axon = sitemapped(
  'axon', 'Axon Robotics Docs', 'https://docs.axon-robotics.com',
  'https://docs.axon-robotics.com/sitemap.xml', 'electronics', undefined, true,
);

/** AndyMark: FTC sensors, batteries, kits and starter bots. Its FRC pages are left out. */
export const andymark = sitemapped(
  'andymark', 'AndyMark Docs', 'https://docs.andymark.com',
  'https://docs.andymark.com/sitemap.xml', 'build', (url) => /\/(ftc-electronics|robits-build|andymark-assembly-guides\/ftc)/.test(url), true,
);

/** FRC mechanism and CAD design course. The design method carries over; the parts do not. */
export const frcdesign = sitemapped(
  'frcdesign', 'FRCDesign.org (FRC)', 'https://www.frcdesign.org',
  'https://www.frcdesign.org/sitemap-index.xml', 'build', undefined, true,
);

/** Dairy Foundation: Dairy, Mercurial and Sloth, Kotlin-first FTC libraries. */
export const dairy = sitemapped(
  'dairy', 'Dairy Foundation Docs', 'https://docs.dairy.foundation',
  'https://docs.dairy.foundation/sitemap.xml', 'programming', undefined, true,
);

/** PaperVision, a visual editor for EasyOpenCV pipelines. */
const PAPERVISION_REPO = 'https://github.com/deltacv/PaperVision-Docs';
export const papervision = gitbook(
  'papervision', 'PaperVision', PAPERVISION_REPO,
  'deltacv/PaperVision-Docs', 'main', 'programming',
  (file) => `${PAPERVISION_REPO}/blob/main/${file}`,
);

/**
 * Sites with no sitemap and client-rendered navigation. Rather than crawl them
 * badly, a small hand-checked set of entry points is indexed so a question can
 * still be routed to the right destination.
 */
export const communityHubs = {
  meta: {
    sourceId: 'community-hubs', sourceName: 'FTC Community Resources',
    homepage: 'https://theopenalliance.org',
    license: 'Community sites — not openly licensed',
    licenseUrl: null,
    attribution: 'Community FTC resources — entry pages linked, no text reproduced',
    canExcerpt: false, priority: 75, linkOnly: true,
    category: () => 'build',
  },
  async loadChunks() {
    const entries = [
      { title: 'The Open Alliance — FTC build threads and open-source robot documentation',
        url: 'https://theopenalliance.org/ftc', docPath: 'open-alliance-ftc', headingPath: ['Open Alliance'] },
      { title: 'FTC Secrets — OPR, cOPR, match prediction and team analytics',
        url: 'https://secrets.team31000.org/resources', docPath: 'ftc-secrets', headingPath: ['FTC Secrets'] },
      { title: 'FTC Secrets resources — scouting and statistics tools',
        url: 'https://secrets.team31000.org', docPath: 'ftc-secrets-home', headingPath: ['FTC Secrets'] },
      { title: 'Learn Java for FTC by Alan Smith — free programming book for beginners, with exercises and solutions',
        url: 'https://github.com/alan412/LearnJavaForFTC', docPath: 'learn-java-for-ftc', headingPath: ['Learning Java'] },
      { title: 'EasyOpenCV — camera initialization overview for webcams and phone cameras',
        url: 'https://github.com/OpenFTC/EasyOpenCV/blob/master/doc/user_docs/camera_initialization_overview.md', docPath: 'easyopencv-camera', headingPath: ['EasyOpenCV'] },
      { title: 'EasyOpenCV — vision pipelines overview',
        url: 'https://github.com/OpenFTC/EasyOpenCV/blob/master/doc/user_docs/pipelines_overview.md', docPath: 'easyopencv-pipelines', headingPath: ['EasyOpenCV'] },
      { title: 'MeepMeep — Road Runner trajectory visualizer that runs on a computer',
        url: 'https://github.com/acmerobotics/MeepMeep', docPath: 'meepmeep', headingPath: ['MeepMeep'] },
      { title: 'OctoQuad — eight channel encoder and pulse width reader, FTC driver and examples',
        url: 'https://github.com/DigitalChickenLabs/OctoQuad', docPath: 'octoquad', headingPath: ['OctoQuad'] },
      { title: 'Panels — all-in-one FTC dashboard with telemetry, graphs, field view and live configurables',
        url: 'https://panels.bylazar.com', docPath: 'panels', headingPath: ['Panels'] },
      { title: 'Pedro Pathing Visualizer — plan and preview Pedro paths in a browser',
        url: 'https://visualizer.pedropathing.com', docPath: 'pedro-visualizer', headingPath: ['Pedro Pathing'] },
      { title: 'SWYFT Robotics Docs — slides, drivetrains and mechanism kits',
        url: 'https://docs.swyftrobotics.com', docPath: 'swyft', headingPath: ['SWYFT Robotics'] },
      { title: 'goBILDA — motors, odometry pods, Pinpoint computer and structure, product pages and manuals',
        url: 'https://www.gobilda.com', docPath: 'gobilda', headingPath: ['goBILDA'] },
      { title: 'FTCScout — team stats, OPR, match results and event data',
        url: 'https://ftcscout.org', docPath: 'ftcscout', headingPath: ['FTCScout'] },
      { title: 'FTC Events — official event schedules, match results, rankings and API',
        url: 'https://ftc-events.firstinspires.org', docPath: 'ftc-events', headingPath: ['FIRST Official'] },
    ];
    return linkChunks(entries, this.meta);
  },
};
