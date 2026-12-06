import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Citation } from '../lib/ask';

/**
 * Hover a citation number to read the section it points at, without leaving
 * the answer. Desktop only: on touch screens a tap opens the sources sheet,
 * which is the better reading surface on a phone.
 */

export type CiteHit = { citation: Citation; text?: string };
type Shown = CiteHit & { turn: number; left: number; top: number; above: boolean };

const SHOW_DELAY_MS = 120;
const HIDE_DELAY_MS = 180;
const SNIPPET_CHARS = 260;
const POP_WIDTH = 340;
const POP_ROOM = 230;
const EDGE = 12;

/** The excerpt as one plain paragraph: no heading line, no markdown, cut at a word. */
export function snippet(text?: string): string {
  if (!text) return '';
  const body = text.split('\n\n').slice(1).join(' ').trim() || text;
  const plain = body
    .replace(/```[\s\S]*?```/g, ' (code) ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_`>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > SNIPPET_CHARS ? `${plain.slice(0, SNIPPET_CHARS).replace(/\s\S*$/, '')}…` : plain;
}

export default function CitePreview({ rootRef, lookup, onOpen }: {
  rootRef: RefObject<HTMLElement | null>;
  lookup: (turn: number, n: number) => CiteHit | null;
  onOpen: (turn: number, n: number) => void;
}) {
  const [shown, setShown] = useState<Shown | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const canHover = matchMedia('(hover: hover) and (min-width: 900px)');
    const clear = () => window.clearTimeout(timer.current);
    const show = (btn: HTMLElement) => {
      if (!canHover.matches) return;
      const turn = Number(btn.closest<HTMLElement>('[data-turn]')?.dataset.turn || 0);
      const hit = lookup(turn, Number(btn.dataset.cite));
      if (!hit) return;
      clear();
      timer.current = window.setTimeout(() => {
        const r = btn.getBoundingClientRect();
        const above = r.bottom + POP_ROOM > window.innerHeight;
        const left = Math.min(Math.max(EDGE, r.left + r.width / 2 - POP_WIDTH / 2), window.innerWidth - POP_WIDTH - EDGE);
        setShown({ ...hit, turn, left, top: above ? r.top - 8 : r.bottom + 8, above });
      }, SHOW_DELAY_MS);
    };
    const hide = () => { clear(); timer.current = window.setTimeout(() => setShown(null), HIDE_DELAY_MS); };
    const citeOf = (e: Event) => (e.target as HTMLElement | null)?.closest?.<HTMLElement>('button.cite') || null;
    const onOver = (e: Event) => { const b = citeOf(e); if (b) show(b); };
    const onOut = (e: Event) => { if (citeOf(e)) hide(); };
    const onScroll = () => { clear(); setShown(null); };
    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerout', onOut);
    root.addEventListener('focusin', onOver);
    root.addEventListener('focusout', onOut);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clear();
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      root.removeEventListener('focusin', onOver);
      root.removeEventListener('focusout', onOut);
      window.removeEventListener('scroll', onScroll);
    };
  }, [rootRef, lookup]);

  if (!shown) return null;
  const c = shown.citation;
  const text = snippet(shown.text);
  return (
    <div
      className={`cite-pop${shown.above ? ' is-above' : ''}`}
      role="tooltip"
      style={{ left: shown.left, top: shown.top, width: POP_WIDTH }}
      onPointerEnter={() => window.clearTimeout(timer.current)}
      onPointerLeave={() => setShown(null)}
    >
      <p className="cite-pop__src"><b>{c.n}</b>{c.sourceName}{c.version ? ` · ${c.version}` : ''}</p>
      <p className="cite-pop__path">{c.headingPath}</p>
      {text
        ? <p className="cite-pop__text">{text}</p>
        : <p className="cite-pop__text is-muted">This source’s text is not reproduced here. Open it to read the section.</p>}
      <div className="cite-pop__links">
        <button type="button" onClick={() => { onOpen(shown.turn, c.n); setShown(null); }}>Show in sources</button>
        <a href={c.url} target="_blank" rel="noopener noreferrer">Open {c.sourceName} ↗</a>
      </div>
    </div>
  );
}
