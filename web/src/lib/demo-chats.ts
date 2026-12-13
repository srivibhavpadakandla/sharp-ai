import type { Citation } from './ask';

/**
 * Conversations played back on the home page. The wording is Sharp AI's own,
 * recorded from the live Worker on 8 November 2026: diagnostic-02 and rules-01
 * in eval/results/live-six.json, mechanical-01 in regression-five.json. Cuts are
 * marked with an ellipsis, the one source kept is renumbered to 1, and nothing
 * is added. Each passage was checked against the claim it sits beside; do the
 * same before swapping one in, because the eval notes list several that fail.
 */
export interface DemoChat {
  id: string; label: string; question: string; answer: string;
  /** Sections the recorded search returned; only the one shown is kept. */
  found: number;
  citation: Citation; excerpt: string | null;
}

export const DEMO_CHATS: DemoChat[] = [
  {
    id: 'error', label: 'Fix an error', found: 16,
    question: 'It moves in the hardware test, but my OpMode says no device named lift.',
    answer: 'The "No device named lift" error occurs when an OpMode requests a hardware name via `hardwareMap.get()` that does not match the name specified in the Robot Controller\'s active configuration file [1]. … To resolve this, check the active configuration file on the Driver Station to ensure the device is named with the exact spelling and capitalization expected by your code.',
    citation: {
      n: 1, chunkId: 'ftc-docs:5494864c90f250c1', sourceId: 'ftc-docs', sourceName: 'FTC Docs',
      pageTitle: 'Troubleshooting Common Control System Issues', sectionTitle: 'Unable to Find a Hardware Device with the Name "..."',
      headingPath: 'Robot Controller > Unable to Find a Hardware Device with the Name "..."',
      url: 'https://ftc-docs.firstinspires.org/en/latest/control_system_troubleshooting/troubleshooting_common_issues/troubleshooting-common-issues.html#unable-to-find-a-hardware-device-with-the-name',
      license: 'BSD 3-Clause', canExcerpt: true, mode: 'full',
    },
    excerpt: '# Troubleshooting\n\n… verify that the name they use in their OpMode to reference a hardware device matches the name specified for that device in their Robot Controller\'s configuration file. The spelling is case sensitive, so the names must match exactly.',
  },
  {
    id: 'mechanism', label: 'Fix a lift', found: 16,
    question: 'A lift binds near the top. Should I buy stronger motors?',
    answer: 'Buying stronger motors is generally not the primary solution for a binding lift, because physical binding in linear slides usually stems from mechanical friction, alignment issues, or improper tensioning rather than a lack of motor power. Game Manual 0 notes that certain linear motion kits, such as the REV 15mm Linear Motion Kit, have a strong tendency to bind out of the box … and require modifications or lubricants to run smoothly [1].',
    citation: {
      n: 1, chunkId: 'gm0:3f34892c9789138b', sourceId: 'gm0', sourceName: 'Game Manual 0',
      pageTitle: 'Extrusion Slides', sectionTitle: 'REV Robotics 15mm Linear Motion Kit', headingPath: 'Extrusion Slides > REV Robotics 15mm Linear Motion Kit',
      url: 'https://gm0.org/en/latest/docs/common-mechanisms/linear-motion-guide/extrusion-slides.html#rev-robotics-15mm-linear-motion-kit',
      license: 'CC BY-NC 4.0', canExcerpt: true, mode: 'full',
    },
    excerpt: '# Extrusion Slides\n\n… you\'ll see some competitive teams use this kit with multiple modifications, such as adding lots of lubricant and mounting the sliders differently. … One of the biggest issues with the stock REV kit is the tendency of the slides to bind.',
  },
  {
    id: 'rule', label: 'Check a rule', found: 16,
    question: 'For the current FTC season, what size can my robot be at the start?',
    answer: 'At the start of a match, your robot must fit entirely within an 18-inch cube, meaning it cannot exceed 18 inches in width, length, or height. … Any pre-loaded scoring elements you use are permitted to extend past these starting size boundaries. The FTC Competition Manual outlines these starting size requirements under rule R102 [1].',
    citation: {
      n: 1, chunkId: 'first-manual:a0907545151380f8', sourceId: 'first-manual', sourceName: 'FTC Competition Manual',
      pageTitle: '12.1 General ROBOT Design', sectionTitle: 'General ROBOT Design', headingPath: 'Competition Manual > 12.1 General ROBOT Design',
      url: 'https://ftc-resources.firstinspires.org/ftc/game/manual', license: 'FIRST copyright — summarised, never reproduced',
      canExcerpt: false, mode: 'summarize', version: '2026–2027 manual TU04',
    },
    excerpt: null,
  },
];

const TYPE_MS = 24, SEND_MS = 450, SEARCH_MS = 1900, WRITE_LAG_MS = 700, WORD_MS = 48, HOLD_MS = 6500;

export interface DemoFrame {
  draft: string; sent: boolean; status: 'thinking' | 'streaming' | 'done'; answer: string; cited: boolean; over: boolean;
}

/** What the demo shows `ms` after it starts. Pure, so pausing is stopping the clock. */
export function demoFrame(chat: DemoChat, ms: number): DemoFrame {
  const sentAt = chat.question.length * TYPE_MS + SEND_MS;
  const foundAt = sentAt + SEARCH_MS;
  const writingAt = foundAt + WRITE_LAG_MS;
  const words = chat.answer.split(/(?<= )/);
  const doneAt = writingAt + words.length * WORD_MS;
  const sent = ms >= sentAt;
  const answer = words.slice(0, Math.max(0, Math.floor((ms - writingAt) / WORD_MS))).join('');
  return {
    draft: sent ? '' : chat.question.slice(0, Math.max(0, Math.floor(ms / TYPE_MS))),
    sent,
    status: ms < foundAt ? 'thinking' : ms < doneAt ? 'streaming' : 'done',
    answer: ms >= doneAt ? chat.answer : answer,
    cited: ms >= doneAt,
    over: ms >= doneAt + HOLD_MS,
  };
}
