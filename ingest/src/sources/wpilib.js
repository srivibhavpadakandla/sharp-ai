/**
 * Source adapter: WPILib's documentation (github.com/wpilibsuite/wpilib-docs),
 * CC BY 4.0.
 *
 * It is written for FRC, so only the parts that hold for any robot are taken:
 * control theory, kinematics, command-based structure, sensors and vision
 * basics. Batteries, wiring, pneumatics, roboRIO, CAN and driver station pages
 * would give FTC teams wrong instructions. "(FRC)" stays in the name so every
 * citation says what it is.
 */
import { loadSphinxDocs } from '../lib/sphinx.js';
import { vendor } from '../lib/files.js';

export const meta = {
  sourceId: 'wpilib', sourceName: 'WPILib Docs (FRC)', homepage: 'https://docs.wpilib.org',
  license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  attribution: 'WPILib Documentation — https://docs.wpilib.org — FIRST and WPILib contributors — CC BY 4.0',
  canExcerpt: true, priority: 50, version: 'WPILib 2027 (FRC)',
};

const KEEP = /^docs\/(software\/(advanced-controls|kinematics-and-odometry|commandbased\/commands-v2|vision-processing\/(introduction|apriltag))\/|software\/vision-processing\/wpilibpi\/(image-thresholding|morphological|working-with-contours)|hardware\/sensors\/)/;
const SKIP = /\/index$|roborio|cameraserver|serial-buses|-video|video-|cpp-|\/ltv$|system-identification\/(additional|creating|loading|running|viewing)/i;
const CATEGORY = [[/kinematics/, 'odometry'], [/hardware\//, 'electronics'], [/./, 'programming']];

/** WPILib writes headings as `## Title`, which plain RST does not know. Underline them instead. */
const UNDERLINE = ['=', '-', '~', '^', '"', "'"];
const headings = (rst) => rst.replace(/^(#{1,6}) +(.+)$/gm, (_, level, title) => `\n${title}\n${UNDERLINE[level.length - 1].repeat(title.length + 2)}`);

/**
 * Its samples are Markdown fences, one per language, inside RST tabs. Teams
 * here write Java, so that one is kept as an RST code block and the C++ and
 * Python copies are dropped.
 */
const javaOnly = (rst) => rst.replace(/^([ \t]*)```[ \t]*([\w+#-]*)[^\n]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm, (_, pad, lang, code) => {
  if (/^(c\+\+|cpp|python|py)$/i.test(lang)) return '';
  return `${pad}.. code-block:: ${lang || 'text'}\n\n${code.replace(/^/gm, '   ')}\n`;
});

export function loadDocuments() {
  return loadSphinxDocs({
    root: vendor('wpilib-docs', 'source'), baseUrl: 'https://docs.wpilib.org/en/latest', meta,
    prepare: (rst) => headings(javaOnly(rst)).replace(/\[([^\]\n]+)\]\(https?:[^\s]*\)/g, '$1'), categorise: (p) => CATEGORY.find(([re]) => re.test(p))[1],
  }).filter((d) => KEEP.test(d.docPath) && !SKIP.test(d.docPath));
}
