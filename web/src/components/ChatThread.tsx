import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import LearningContext from './LearningContext';
import {codeError, type LearningContext as Context, type LearningMode} from '../lib/learning';
import UsageMeter from './UsageMeter';
import ChatTurn from './ChatTurn';
import ConversationHistory from './ConversationHistory';
import SourceCard from './SourceCard';
import RobotSpecs from './RobotSpecs';
import { CORPUS_SECTIONS, CORPUS_UPDATED } from '../lib/config';
import { ask } from '../lib/ask';
import { prewarmTurnstile } from '../lib/turnstile';
import CitePreview, { type CiteHit } from './CitePreview';
import { blankTurn, type Turn, type SeedTurn } from '../lib/chat-types';
import { loadConversations, saveConversations, conversationMarkdown, contextHistory, type Conversation } from '../lib/conversations';
import { loadSpecs, specsForPrompt } from '../lib/specs';
import './sources.css';
import './chat.css';
import SpotlightCard from './bits/SpotlightCard';
import { IconHistory, IconExport, IconSidebar, IconCompose, IconClose, IconArrowUp, IconDrive, IconBug, IconCode, IconBook } from './icons';
export type { Turn, SeedTurn } from '../lib/chat-types';

const STARTERS = [
  { label: 'Pick a drivetrain', detail: 'Mechanisms and tradeoffs', q: 'What should I consider when choosing an FTC drivetrain?', Icon: IconDrive },
  { label: 'Fix an error', detail: 'Crashes and stack traces', q: 'My OpMode crashes with "Unable to find a hardware device". How do I fix it?', Icon: IconBug },
  { label: 'Write an OpMode', detail: 'Grounded in the FTC SDK', q: 'Show me a field-centric mecanum TeleOp with the FTC IMU.', Icon: IconCode },
  { label: 'Learn BIOBUZZ', detail: 'Rules and scoring', q: 'How does BIOBUZZ scoring work, and which rules should I read?', Icon: IconBook },
];

export default function ChatThread({ initialQuestion = '', endpoint = '/api/ask', seed = null }: {
  initialQuestion?: string; endpoint?: string; seed?: SeedTurn | null;
}) {
  const [turns, setTurns] = useState<Turn[]>(seed ? [{ ...blankTurn(0, seed.question),
    answer: seed.answerMd, citations: seed.citations, excerpts: seed.excerpts, slug: seed.slug, status: 'done' }] : []);
  const [draft, setDraft] = useState('');
  const [active, setActive] = useState(0);
  const [activeCite, setActiveCite] = useState<number | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [outOfQuestions, setOutOfQuestions] = useState(false);
  const turnsRef = useRef(turns);
  const conversationsRef = useRef<Conversation[]>([]);
  const threadRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const nextId = useRef(seed ? 1 : 0);
  const started = useRef(false);
  const lastCount = useRef(0);
  const specsRef = useRef<string | null>(specsForPrompt(loadSpecs()));
  const learningRef = useRef<Context>({mode: 'explain', files: []});
  const updateLearning = useCallback((value: Context) => {learningRef.current = value;}, []);
  const busy = turns.some((t) => t.status === 'thinking' || t.status === 'streaming');
  const activeTurn = turns[active] || turns.at(-1) || null;
  // Sources show the moment the server sends them, before the answer starts.
  const anyCitations = turns.some((t) => t.citations.length > 0);

  const changeTurns = useCallback((fn: (all: Turn[]) => Turn[]) => {
    const next = fn(turnsRef.current);
    turnsRef.current = next;
    setTurns(next);
  }, []);
  const patch = useCallback((id: number, fn: (t: Turn) => Partial<Turn>) => {
    changeTurns((all) => all.map((t) => t.id === id ? { ...t, ...fn(t) } : t));
  }, [changeTurns]);

  const send = useCallback((question: string, retryId?: number, helpMode?: LearningMode) => {
    const q = question.trim().slice(0, 500);
    if (!q || busyRef.current) return;
    if (codeError(learningRef.current.files)) {setDraft(q); return;}
    busyRef.current = true;
    const controller = new AbortController();
    requestRef.current = controller;
    const id = retryId ?? nextId.current++;
    const index = retryId === undefined ? turnsRef.current.length : turnsRef.current.findIndex((t) => t.id === id);
    const history = contextHistory(turnsRef.current, index);
    changeTurns((all) => retryId === undefined ? [...all, blankTurn(id, q)] : all.map((t) => t.id === id ? blankTurn(id, q) : t));
    setActive(Math.max(0, index));
    setActiveCite(null);
    setDraft('');
    const update = (fn: (t: Turn) => Partial<Turn>) => { if (!controller.signal.aborted) patch(id, fn); };
    let finished = false;
    ask(q, {
      onMeta: (m) => update(() => ({ citations: m.citations || [], excerpts: m.excerpts || [], agent: m.agent || null,
        tutor: m.tutor, status: m.refused ? 'refused' : 'streaming', notice: null })),
      onEvidence: (evidence) => update(() => ({evidence})),
      onToken: (text) => update((t) => ({ answer: t.answer + text })),
      onBeyondStart: () => update((t) => ({ beyond: t.beyond || ' ' })),
      onBeyond: (text) => update((t) => ({ beyond: t.beyond.trimStart() + text })),
      onValidation: (validation) => update(() => ({ validation })),
      onCiteCheck: (citecheck) => update(() => ({ citecheck })),
      onDegrade: (p) => update(() => ({ answer: p.answerMd, notice: null })),
      onDone: (p) => { finished = true; update((t) => ({ status: t.status === 'refused' ? 'refused' : 'done', slug: p.slug })); },
      onError: (message) => { finished = true; update(() => ({ status: 'error', error: message })); },
    }, { endpoint: index === 0 ? endpoint : '/api/ask', history, learning: {...learningRef.current, mode: helpMode || learningRef.current.mode}, specs: specsRef.current, signal: controller.signal })
      .then(() => { if (!finished) update(() => ({ status: 'error', error: 'The connection ended before the answer finished. Try again.' })); })
      .catch((e) => update(() => ({ status: 'error', error: e?.message === 'Failed to fetch'
        ? 'Could not reach Sharp AI. Check your connection and try again.' : e?.message || 'Something went wrong.' })))
      .finally(() => { if (requestRef.current === controller) { busyRef.current = false; requestRef.current = null; } });
  }, [changeTurns, patch, endpoint]);

  const stop = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    busyRef.current = false;
    changeTurns((all) => all.map((t) => t.status === 'thinking' || t.status === 'streaming' ? { ...t, status: 'stopped' } : t));
  };
  const startEdit = () => {
    const last = turnsRef.current.at(-1);
    if (!last || busyRef.current) return;
    setEditingId(last.id); setDraft(last.question);
    requestAnimationFrame(() => { const el = composerRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  };
  const cancelEdit = () => { setEditingId(null); setDraft(''); };
  const submit = () => {
    if (busyRef.current || !draft.trim()) return;
    send(draft, editingId ?? undefined);
    setEditingId(null);
  };
  const lookupCite = useCallback((turn: number, n: number): CiteHit | null => {
    const t = turnsRef.current[turn];
    const citation = t?.citations.find((c) => c.n === n);
    if (!t || !citation) return null;
    return { citation, text: t.excerpts.find((e) => e.chunkId === citation.chunkId)?.text };
  }, []);

  const persist = useCallback(() => {
    if (!sessionId || !turnsRef.current.length) return;
    const item: Conversation = { id: sessionId, title: turnsRef.current[0].question.slice(0, 80),
      updatedAt: new Date().toISOString(), turns: turnsRef.current };
    const next = [item, ...conversationsRef.current.filter((c) => c.id !== sessionId)].slice(0, 30);
    conversationsRef.current = next;
    setConversations(next);
    setStorageError(!saveConversations(next));
  }, [sessionId]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    prewarmTurnstile();
    setSourcesOpen(window.innerWidth >= 900);
    const saved = loadConversations();
    conversationsRef.current = saved;
    setConversations(saved);
    let previousId = '';
    try { previousId = sessionStorage.getItem('sharp-active-conversation') || ''; } catch { /* storage may be disabled */ }
    const previous = !initialQuestion && !seed ? saved.find((c) => c.id === previousId) : null;
    setSessionId(previous?.id || crypto.randomUUID());
    if (previous) { changeTurns(() => previous.turns); nextId.current = previous.turns.length; setActive(Math.max(0, previous.turns.length - 1)); }
    setReady(true);
    if (initialQuestion && !seed) send(initialQuestion);
    else composerRef.current?.focus({ preventScroll: true });
  }, [initialQuestion, seed, send, changeTurns]);
  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem('sharp-active-conversation', sessionId); } catch { /* optional persistence */ }
    const timer = setTimeout(persist, busy ? 1000 : 100);
    return () => clearTimeout(timer);
  }, [turns, sessionId, ready, busy, persist]);
  useEffect(() => { document.title = turns[0] ? `${turns[0].question.slice(0, 60)} — Sharp AI` : 'Chat — Sharp AI'; }, [turns[0]?.question]);

  const newConversation = () => {
    stop(); persist(); changeTurns(() => []); nextId.current = 0;
    setSessionId(crypto.randomUUID()); setDraft(''); setActive(0); setActiveCite(null); setHistoryOpen(false);
    window.scrollTo({ top: 0 }); composerRef.current?.focus({ preventScroll: true });
  };
  const selectConversation = (c: Conversation) => {
    if (busyRef.current) return;
    persist(); setSessionId(c.id); changeTurns(() => c.turns); nextId.current = c.turns.length;
    setActive(Math.max(0, c.turns.length - 1)); setHistoryOpen(false); setActiveCite(null); setDraft('');
  };
  const deleteConversation = (id: string) => {
    if (id === sessionId) { changeTurns(() => []); setSessionId(crypto.randomUUID()); nextId.current = 0; }
    const next = conversationsRef.current.filter((c) => c.id !== id);
    conversationsRef.current = next; setConversations(next); setStorageError(!saveConversations(next));
  };
  const exportConversation = () => {
    const url = URL.createObjectURL(new Blob([conversationMarkdown(turns)], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'sharp-ai-conversation.md'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const streamedChars = turns.reduce((n, t) => n + t.answer.length + t.beyond.length, 0);
  useEffect(() => {
    if (!turns.length) { lastCount.current = 0; return; }
    const doc = document.documentElement;
    const newTurn = turns.length > lastCount.current;
    const nearBottom = doc.scrollHeight - window.scrollY - window.innerHeight < 200;
    lastCount.current = turns.length;
    if (!nearBottom && !newTurn) return;
    const target = newTurn ? threadRef.current?.querySelector<HTMLElement>('[data-turn]:last-of-type') : null;
    window.scrollTo({ top: target ? target.getBoundingClientRect().top + window.scrollY - 140 : doc.scrollHeight, behavior: 'auto' });
  }, [turns.length, streamedChars]);

  const focusSource = useCallback((index: number, n: number) => {
    setActive(index); setActiveCite(n); setSourcesOpen(true);
    requestAnimationFrame(() => {
      const el = document.getElementById(`src-${n}`); const pane = railRef.current;
      if (!el || !pane) return;
      pane.scrollTo({ top: el.offsetTop - pane.offsetTop - 70, behavior: 'smooth' });
      el.focus({ preventScroll: true });
    });
  }, []);
  useEffect(() => {
    const root = threadRef.current;
    if (!root) return;
    const onClick = async (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const cite = target.closest<HTMLElement>('button.cite');
      if (cite) { e.preventDefault(); focusSource(Number(cite.closest<HTMLElement>('[data-turn]')?.dataset.turn || 0), Number(cite.dataset.cite)); }
      const copy = target.closest<HTMLButtonElement>('button[data-copy-code]');
      if (copy) {
        try { await navigator.clipboard.writeText(copy.closest('.code-block')?.querySelector('code')?.textContent || '');
          copy.textContent = 'Copied'; setTimeout(() => { if (copy.isConnected) copy.textContent = 'Copy code'; }, 1800);
        } catch { copy.textContent = 'Copy failed'; }
      }
    };
    root.addEventListener('click', onClick); return () => root.removeEventListener('click', onClick);
  }, [focusSource]);
  useLayoutEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);

  const title = turns[0]?.question || 'New chat';
  const last = turns.at(-1);
  const empty = !turns.length;

  const composer = <div className="composer-shell">
    {editingId !== null && <p className="composer__editing">Editing your last question · <button type="button" onClick={cancelEdit}>Cancel</button> <kbd>Esc</kbd></p>}
    {!busy && editingId === null && last?.status === 'done' && last.tutor?.followUps?.length ? <div className="composer__suggest" aria-label="Suggested follow-ups">
      {last.tutor.followUps.map((q) => <button key={q} type="button" className="chat-action" onClick={() => send(q)}>{q}</button>)}
    </div> : null}
    {outOfQuestions && <p className="composer__limit" role="status">You have used today’s questions. They reset at midnight UTC — your chats and sources are still here to read.</p>}
    <form className="composer glass-strong" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="composer__field">
        <textarea ref={composerRef} rows={1} value={draft} maxLength={500} disabled={outOfQuestions}
          placeholder={outOfQuestions ? 'No questions left today' : turns.length ? 'Ask a follow-up…' : 'Ask about your FTC robot…'} aria-label="Ask a question"
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            else if (e.key === 'ArrowUp' && !draft && turns.length && !busyRef.current) { e.preventDefault(); startEdit(); }
            else if (e.key === 'Escape' && editingId !== null) { e.preventDefault(); cancelEdit(); }
          }} />
        {busy ? <button type="button" className="composer__send composer__send--stop" onClick={stop} aria-label="Stop response"><span className="stop-square" /></button>
          : <button className="composer__send" type="submit" disabled={!draft.trim()} aria-label="Send"><IconArrowUp width={18} height={18} strokeWidth={2.2} /></button>}
      </div>
      <div className="composer__tools">
        <LearningContext onChange={updateLearning} disabled={busy} resetKey={sessionId} onExplain={() => send('Explain my attached code, point out the important lines, and suggest one small test.', undefined, 'explain')} />
        <RobotSpecs onChange={(s) => { specsRef.current = specsForPrompt(s); }} />
        <span className="composer__count">{draft.length > 400 ? `${draft.length}/500` : ''}</span>
      </div>
    </form>
    <div className="composer__meta">
      <UsageMeter refreshKey={turns.filter((t) => t.status === 'done' || t.status === 'error' || t.status === 'stopped').length} onRemaining={(n) => setOutOfQuestions(n <= 0)} />
      <span>{storageError ? 'Could not save. Export to keep this chat.' : 'Saved on this browser'} · AI can be wrong, check the sources · <a href="/about">Unofficial</a></span>
    </div>
  </div>;

  return <section className={`chat-workspace${empty ? ' is-empty' : ''}`}>
    <div className="chatbar">
      <div className="chatbar__inner glass-strong">
        <p className="chatbar__title" title={title}>{title}</p>
        <div className="chatbar__actions">
          <button type="button" className="chat-icon" onClick={() => setHistoryOpen((v) => !v)} aria-expanded={historyOpen} aria-label="History" title="History">
            <IconHistory />{conversations.length > 0 && <span className="chat-icon__badge">{conversations.length}</span>}
          </button>
          {turns.length > 0 && <button type="button" className="chat-icon" onClick={exportConversation} disabled={busy} aria-label="Export as Markdown" title="Export as Markdown"><IconExport /></button>}
          {anyCitations && <button type="button" className="chat-icon" aria-expanded={sourcesOpen} aria-controls="chat-sources" aria-label="Sources" title="Sources" onClick={() => {
            if (!sourcesOpen && !activeTurn?.citations.length) setActive(Math.max(0, turns.findLastIndex((t) => t.citations.length > 0)));
            setSourcesOpen((v) => !v);
          }}><IconSidebar /></button>}
          <button type="button" className="chat-new" onClick={newConversation}><IconCompose width={16} height={16} /> New chat</button>
        </div>
      </div>
    </div>
    <div className="workspace-body">
      {historyOpen && <ConversationHistory items={conversations} activeId={sessionId} busy={busy} onSelect={selectConversation} onDelete={deleteConversation} onClose={() => setHistoryOpen(false)} />}
      <div className={`chat${anyCitations && sourcesOpen ? '' : ' chat--norail'}`}>
        <div className="chat__thread" ref={threadRef}>
          <div className="chat__turns" aria-busy={busy}>
            {turns.map((t, i) => <ChatTurn key={t.id} turn={t} index={i} isActive={i === active} isLast={i === turns.length - 1} onFocus={() => setActive(i)} patch={patch} onRetry={() => send(t.question, t.id)} onFollowUp={send} onEdit={startEdit} disabled={busy || outOfQuestions} />)}
            {empty && <div className="chat__empty">
              <img className="chat__logo" src="/logo.svg?v=6" alt="" width="64" height="64" />
              <h1>What are you building?</h1>
              <p>Ask about your FTC robot. Every answer comes with the documentation beside it.</p>
            </div>}
          </div>
          {composer}
          {empty && <div className="chat__starters">{STARTERS.map(({ label, detail, q, Icon }) => (
            <SpotlightCard key={label} className="starter" spotlightColor="rgba(79, 195, 232, 0.2)" spotlightSize={260}
              style={{ '--spotlight-card-surface': 'var(--glass-bg)', '--spotlight-card-border': 'var(--rule-strong)', '--spotlight-card-shadow': 'none' } as CSSProperties}>
              <button type="button" onClick={() => send(q)}>
                <span className="starter__icon"><Icon /></span>
                <strong>{label}</strong><small>{detail}</small>
              </button>
            </SpotlightCard>
          ))}</div>}
          {empty && <p className="chat__freshness"><span className="dot-live" /> {CORPUS_SECTIONS.toLocaleString()} sections · refreshed {CORPUS_UPDATED} · <a href="/sources">Explore sources</a></p>}
        </div>
        {anyCitations && sourcesOpen && <button type="button" className="chat__scrim" aria-label="Close sources" onClick={() => setSourcesOpen(false)} />}
        {anyCitations && sourcesOpen && <aside className="chat__rail glass" id="chat-sources" ref={railRef} aria-label="Answer sources">
          <span className="chat__grab" aria-hidden="true" />
          <div className="chat__railhead"><div><p className="chat__railtitle">Sources</p><p><span className="hint-hover">Hover a number in the answer to preview it, or click to jump here.</span><span className="hint-touch">Tap a number in the answer to jump here.</span></p></div><span className="chat__count">{activeTurn?.citations.length || 0}</span><button className="chat-icon rail-close" type="button" aria-label="Close sources" onClick={() => setSourcesOpen(false)}><IconClose /></button></div>
          {activeTurn?.citations.length ? activeTurn.citations.map((c) => <SourceCard key={c.chunkId} citation={c} text={activeTurn.excerpts.find((e) => e.chunkId === c.chunkId)?.text} active={activeCite === c.n} onEnter={() => setActiveCite(c.n)} />)
            : <p className="chat__railempty">Select a response to read its sources.</p>}
        </aside>}
      </div>
    </div>
    <CitePreview rootRef={threadRef} lookup={lookupCite} onOpen={focusSource} />
  </section>;
}
