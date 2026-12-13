import { useEffect, useMemo, useRef, useState } from 'react';
import ChatTurn from './ChatTurn';
import SourceCard from './SourceCard';
import RubberSegment from './bits/RubberSegment';
import { blankTurn } from '../lib/chat-types';
import { DEMO_CHATS, demoFrame } from '../lib/demo-chats';
import './chat.css';
import './chatdemo.css';

const TICK_MS = 40;
const noop = () => {};

/**
 * Plays recorded conversations through the real chat components, so what the
 * home page shows is what /chat looks like. The stage is inert: it is a
 * picture of the chat, and the link under it opens the real one.
 */
export default function ChatDemo() {
  const [index, setIndex] = useState(0);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const chat = DEMO_CHATS[index];
  const frame = demoFrame(chat, ms);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setPlaying(false); setMs(Number.MAX_SAFE_INTEGER); }
    const seen = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.35 });
    if (stage.current) seen.observe(stage.current);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || !visible) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now(), dt = now - last;
      last = now;
      setMs((v) => v + dt);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [playing, visible]);

  useEffect(() => {
    if (!playing || !frame.over) return;
    setIndex((i) => (i + 1) % DEMO_CHATS.length); setMs(0);
  }, [playing, frame.over]);

  useEffect(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [frame.answer, frame.status, frame.sent]);

  const turn = useMemo(() => ({
    ...blankTurn(index, chat.question), status: frame.status, answer: frame.answer,
    citations: frame.status === 'thinking' ? [] : [chat.citation],
  }), [index, chat, frame.status, frame.answer]);

  const pick = (id: string) => {
    setIndex(DEMO_CHATS.findIndex((c) => c.id === id));
    setMs(playing ? 0 : Number.MAX_SAFE_INTEGER);
  };
  const toggle = () => { if (!playing && frame.over) setMs(0); setPlaying((p) => !p); };

  return <div className="demo">
    <div className="demo__bar">
      <RubberSegment items={DEMO_CHATS.map((c) => ({ value: c.id, label: c.label }))} value={chat.id} onChange={pick}
        aria-label="Example conversation" size="lg" radius={999} inset={0}
        trackColor="transparent" textColor="var(--ink)" thumbColor="var(--grad-warm)" activeTextColor="var(--on-grad)" />
      <button type="button" className="chat-action" onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
    </div>
    <p className="sr-only">Question: {chat.question} Answer: {chat.answer} Source: {chat.citation.sourceName}, {chat.citation.headingPath}.</p>
    <div className="demo__stage" ref={stage} inert aria-hidden="true">
      <div className="demo__thread">
        <div className="demo__scroll" ref={scroller}>
          {frame.sent && <ChatTurn key={`${index}`} turn={turn} index={0} isActive onFocus={noop} patch={noop} onRetry={noop} onFollowUp={noop} disabled found={chat.found} />}
        </div>
        <div className="composer__field">
          <p className={`demo__draft${frame.draft ? '' : ' is-empty'}`}>{frame.draft || (frame.sent ? 'Ask a follow-up…' : 'Ask about your FTC robot…')}</p>
          <span className="composer__send">↑</span>
        </div>
      </div>
      <div className={`demo__rail${frame.status === 'thinking' ? '' : ' is-in'}`}>
        <SourceCard citation={chat.citation} text={chat.excerpt || undefined} active={frame.cited} />
      </div>
    </div>
    <div className="demo__foot">
      <p>Recorded answers, shortened to fit.</p>
      <a className="btn btn--primary" href={`/ask?q=${encodeURIComponent(chat.question)}`}><span>Ask this yourself</span><span aria-hidden="true">→</span></a>
    </div>
  </div>;
}
