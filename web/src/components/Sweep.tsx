import type { CSSProperties } from 'react';

const DARK = ['#4a90e2', '#4fc3e8', '#6edb9a', '#9be870'];
const LIGHT = ['#2563b8', '#0d7f9e', '#0b7a49', '#3c7a12'];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The colour `t` of the way along the brand gradient. */
function along(stops: string[], t: number): string {
  const s = Math.min(t * (stops.length - 1), stops.length - 1.001), i = Math.floor(s);
  const from = rgb(stops[i]), to = rgb(stops[i + 1]);
  return `rgb(${from.map((v, k) => Math.round(v + (to[k] - v) * (s - i))).join(' ')})`;
}

const count = (s: string) => s.replaceAll(' ', '').length;

/**
 * A headline whose letters colour in one after another. `em` is a second line
 * set in the brand gradient, coloured letter by letter so each can animate.
 * Screen readers get the plain sentence.
 */
export default function Sweep({ text, em }: { text: string; em?: string }) {
  const line = (words: string, start: number, total: number) => {
    let n = 0;
    return words.split(' ').map((word, w) => <span key={w}>{w > 0 && ' '}<span className="sweep__w">{[...word].map((letter, i) => {
      const at = n++, t = at / Math.max(1, total - 1);
      const style = { '--i': start + at, ...(total && { '--gd': along(DARK, t), '--gl': along(LIGHT, t) }) } as CSSProperties;
      return <i key={i} style={style}>{letter}</i>;
    })}</span></span>);
  };
  return <><span className="sr-only">{em ? `${text} ${em}` : text}</span><span className="sweep" aria-hidden="true">
    <span className="sweep__l">{line(text, 0, 0)}</span>
    {em && <span className="sweep__l sweep__em">{line(em, count(text), count(em))}</span>}
  </span></>;
}
