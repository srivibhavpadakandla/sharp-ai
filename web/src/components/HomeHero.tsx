import { useEffect, useRef, useState, type ReactNode } from 'react';
import BlurText from './bits/BlurText';
import RotatingText from './bits/RotatingText';

type Props = { tryQuestions: string[] };

const ROTATE_MS = 2600;

/* Readymag-style hero: a slowly drifting wall of Sharp AI's own work, with
   one clean card on top that holds the headline and the question box. */

const ROUTE = 'M 18 104 C 30 52, 66 86, 72 58 S 104 18, 122 26';
const FIELD_LINES = [24, 48, 72, 96, 120];

const TILES: Record<string, ReactNode> = {
  biobuzz: <div className="t t--blue"><span className="t__word">BIO<br />BUZZ</span><span className="t__cap">Season guide</span></div>,
  code: (
    <div className="t t--paper">
      <pre className="t__code">{'leftDrive.setDirection(\n  DcMotor.Direction.REVERSE);'}</pre>
      <span className="t__chip">2</span><span className="t__cap">FTC Docs · DcMotor</span>
    </div>
  ),
  path: (
    <div className="t t--lime">
      <svg viewBox="0 0 144 128" aria-hidden="true">
        {FIELD_LINES.map((v) => <g key={v}><line x1={v} y1="0" x2={v} y2="128" /><line x1="0" y1={v} x2="144" y2={v} /></g>)}
        <path d={ROUTE} /><rect x="14" y="100" width="8" height="8" /><rect x="68" y="54" width="8" height="8" /><rect x="118" y="22" width="8" height="8" />
      </svg>
      <span className="t__cap">Path planner</span>
    </div>
  ),
  ask: (
    <div className="t t--ink">
      <span className="t__q">Why does my robot drift left?</span>
      <i className="t__l" style={{ width: '86%' }} /><i className="t__l" style={{ width: '70%' }} /><i className="t__l" style={{ width: '52%' }} />
      <span className="t__cap">Chat · 3 sources</span>
    </div>
  ),
  rule: <div className="t t--cyan"><span className="t__big">§ 4.2</span><span className="t__cap">Competition Manual</span></div>,
  wheel: <div className="t t--green"><img src="/logo.svg?v=6" alt="" width="120" height="120" /></div>,
  cad: <div className="t t--shot"><img src="/home/cad.webp" alt="" width="960" height="600" decoding="async" /></div>,
  sources: <div className="t t--shot"><img src="/home/sources.webp" alt="" width="960" height="600" decoding="async" /></div>,
  season: <div className="t t--shot"><img src="/home/season.webp" alt="" width="960" height="600" decoding="async" /></div>,
  chat: <div className="t t--shot"><img src="/home/chat.webp" alt="" width="960" height="600" decoding="async" /></div>,
};

const COLUMNS = [
  ['biobuzz', 'cad', 'code'],
  ['ask', 'rule', 'sources'],
  ['path', 'season', 'wheel'],
  ['chat', 'code', 'biobuzz'],
];

export default function HomeHero({ tryQuestions }: Props) {
  const [calm, setCalm] = useState(false);
  const [offscreen, setOffscreen] = useState(false);
  const heroRef = useRef<HTMLElement>(null);
  useEffect(() => {
    setCalm(matchMedia('(prefers-reduced-motion: reduce)').matches);
    // The wall only moves while it can be seen; scrolled past, it costs nothing.
    const el = heroRef.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section className={`rx${offscreen ? ' is-off' : ''}`} id="top" ref={heroRef}>
      <div className="rx__wall" aria-hidden="true">
        {COLUMNS.map((col, i) => (
          <div className={`rx__col${i % 2 ? ' rx__col--down' : ''}`} key={i}>
            {/* Two copies so the drift loops without a seam. */}
            {[...col, ...col].map((k, j) => <div className="rx__tile" key={j}>{TILES[k]}</div>)}
          </div>
        ))}
      </div>

      <div className="rx__card">
        <h1 className="rx__title">
          <BlurText text="Ask the FTC docs." animateBy="words" direction="bottom" delay={80} trigger="load" className="rx__l1" />
          <span className="rx__l2">
            <span>Every answer shows its&nbsp;</span>
            <RotatingText texts={['source.', 'section.', 'citation.']} mainClassName="rx__rot" rotationInterval={ROTATE_MS} staggerDuration={0.02} animatePresenceMode="wait" auto={!calm} />
          </span>
        </h1>
        <form className="rx__ask" action="/ask" method="get" role="search">
          <label className="sr-only" htmlFor="hx-q">Ask Sharp AI</label>
          <input id="hx-q" name="q" maxLength={500} required autoComplete="off" placeholder="Why does my robot drift left?" />
          <button type="submit">Ask Sharp AI</button>
        </form>
        {tryQuestions.length > 0 && (
          <p className="rx__try">
            Try: <a href={`/ask?q=${encodeURIComponent(tryQuestions[0])}`}>{tryQuestions[0]}</a>
          </p>
        )}
      </div>
    </section>
  );
}
