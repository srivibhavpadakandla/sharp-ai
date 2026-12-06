import { useEffect, useState } from 'react';
import type { Turn } from '../lib/chat-types';

/**
 * What the answer is waiting on, step by step. Every step is real: the first
 * ends when the server's sources arrive, the second names them, the third is
 * the model writing. Nothing here is a timed guess.
 */

const SHOW_SECONDS_AFTER = 2;
const MAX_SOURCE_NAMES = 3;

type StepState = 'done' | 'now' | 'todo';

export function ChatProgress({ turn }: { turn: Turn }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  const searched = turn.status === 'streaming';
  const found = turn.citations.length;
  const names = [...new Set(turn.citations.map((c) => c.sourceName))];
  const shown = names.slice(0, MAX_SOURCE_NAMES).join(', ') + (names.length > MAX_SOURCE_NAMES ? ` and ${names.length - MAX_SOURCE_NAMES} more` : '');

  const steps: Array<{ label: string; state: StepState }> = [
    { label: 'Searching the FTC docs', state: searched ? 'done' : 'now' },
    {
      label: !searched ? 'Reading the best sections'
        : found ? `Found ${found} section${found === 1 ? '' : 's'} in ${shown}`
        : 'No close match in the docs — answering from general knowledge',
      state: searched ? 'done' : 'todo',
    },
    { label: 'Writing the answer', state: searched ? 'now' : 'todo' },
  ];

  return (
    <ol className="progress" role="status" aria-live="polite">
      {steps.map((s) => (
        <li key={s.label.slice(0, 12)} className={`progress__step is-${s.state}`}>
          <span className="progress__dot" aria-hidden="true" />
          {s.state === 'now'
            ? <span className="progress__now">{s.label}</span>
            : <span>{s.label}</span>}
          {s.state === 'now' && seconds >= SHOW_SECONDS_AFTER && <span className="progress__time">{seconds}s</span>}
        </li>
      ))}
    </ol>
  );
}

/** Shown when nothing in the index matched: say so plainly, then offer a way back. */
const POPULAR = [
  'How do I set up a mecanum drive?',
  'Why does my robot drift when driving straight?',
  'How do I use the IMU for field-centric drive?',
  'How does BIOBUZZ scoring work?',
];

export function NoCoverage({ refused, onAsk, disabled }: { refused: boolean; onAsk: (q: string) => void; disabled: boolean }) {
  return (
    <section className="nocover">
      <p className="nocover__head">{refused ? 'This one is outside what Sharp AI can answer.' : 'Nothing in the FTC docs matched this.'}</p>
      <p className="nocover__body">
        Sharp AI is built on FTC documentation, so answers like this one carry no sources to check.
        These are the topics it knows best:
      </p>
      <div className="nocover__chips">
        {POPULAR.map((q) => <button key={q} type="button" className="chat-action" disabled={disabled} onClick={() => onAsk(q)}>{q}</button>)}
      </div>
    </section>
  );
}
