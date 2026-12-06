import {useEffect, useRef, useState} from 'react';
import {API_BASE} from '../lib/config';
import {accessLabel, parseCorpus, parseSourceResults, safeSourceUrl, type CorpusSnapshot, type SourceResult} from '../lib/source-explorer';
import './source-explorer.css';

export default function SourceExplorer({snapshot}: {snapshot: CorpusSnapshot}) {
  const [corpus, setCorpus] = useState(snapshot);
  const [live, setLive] = useState<'loading' | 'live' | 'snapshot'>('loading');
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [results, setResults] = useState<SourceResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [keywordOnly, setKeywordOnly] = useState(false);
  const [confident, setConfident] = useState(true);
  const request = useRef<AbortController | null>(null);
  const initialized = useRef(false);
  const search = async (text: string, filter: string) => {
    request.current?.abort();
    const q = text.trim();
    if (!q) {setResults([]); setSearched(false); setError(''); setBusy(false); return;}
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(''); setSearched(true); setResults([]); setKeywordOnly(false);
    const params = new URLSearchParams({q}); if (filter) params.set('source', filter);
    window.history.replaceState(null, '', `${window.location.pathname}?${params}`);
    try {
      const response = await fetch(`${API_BASE}/api/search?${params}`, {signal: controller.signal});
      if (!response.ok) throw new Error(response.status === 400 ? 'Choose an indexed source and try again.' : 'Source search is unavailable right now. Try again.');
      const body = await response.json();
      const rows = parseSourceResults(body, filter);
      if (controller.signal.aborted) return;
      setResults(rows); setKeywordOnly(body.stats?.semanticFailed === true); setConfident(body.gate?.pass !== false);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not search sources. Check your connection and try again.');
    } finally {if (request.current === controller) setBusy(false);}
  };
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const controller = new AbortController();
    fetch(`${API_BASE}/api/corpus`, {signal: controller.signal}).then(async (r) => {if (!r.ok) throw new Error(); return r.json();}).then((body) => {
      const latest = parseCorpus(body); if (!latest) throw new Error(); setCorpus(latest); setLive('live');
    }).catch(() => {if (!controller.signal.aborted) setLive('snapshot');});
    const params = new URLSearchParams(window.location.search);
    const initialQuery = (params.get('q') || '').slice(0, 500);
    const candidate = params.get('source') || '';
    const initialSource = snapshot.sources.some((s) => s.id === candidate) ? candidate : '';
    setQuery(initialQuery); setSource(initialSource);
    if (initialQuery) void search(initialQuery, initialSource);
    return () => {controller.abort(); request.current?.abort();};
  }, []);
  const selected = corpus.sources.find((s) => s.id === source);
  const done = searched && !busy && !error;
  return <div className="source-explorer wrap">
    <header className="source-explorer__intro page-head page-head--green">
      <p className="eyebrow rise d1">Source notebook</p>
      <h1 className="rise d2">Read the evidence.<br /><span className="grad-text">Know its limits.</span></h1>
      <p className="rise d3">Search the documentation directly, compare indexed versions, and see which sources provide full text, summaries, or links.</p>
      <div className="source-explorer__snapshot rise d4" role="status">
        <span className="chip"><span className={live === 'live' ? 'dot-live' : 'source-explorer__dot'} aria-hidden="true" />{corpus.sections.toLocaleString()} sections · {corpus.sources.length} sources</span>
        <span className="chip">Indexed {corpus.updatedAt}</span>
        <span className="chip">SDK {corpus.sdkVersion} · Manual {corpus.manualVersion}</span>
      </div>
      <p className="source-explorer__note rise d4">{live === 'live' ? 'Coverage read from the live service. The index is a snapshot, not a guarantee that every source is current.' : live === 'snapshot' ? 'Live coverage is unavailable. Showing the snapshot bundled with this page.' : 'Checking live coverage…'}</p>
    </header>

    <form className="source-explorer__search glass-strong rise d5" role="search" onSubmit={(event) => {event.preventDefault(); void search(query, source);}}>
      <div className="source-explorer__field">
        <label htmlFor="source-query" className="sr-only">Search documentation</label>
        <svg className="source-explorer__glyph" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.75" cy="7.75" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="m11.75 11.75 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        <input id="source-query" type="search" maxLength={500} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Try motor direction, encoder reset, or a rule number" />
      </div>
      <div className="source-explorer__filter">
        <label htmlFor="source-filter" className="sr-only">Source</label>
        <select id="source-filter" value={source} onChange={(e) => {setSource(e.target.value); void search(query, e.target.value);}}><option value="">All indexed sources</option>{corpus.sources.map((s) => <option value={s.id} key={s.id}>{s.name}</option>)}</select>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>
      <button type="submit" className="btn btn--primary" disabled={!query.trim()}>{busy ? 'Search again' : 'Search sources'}</button>
    </form>

    {selected && <div className="source-explorer__selection glass">
      <div><strong>{selected.name}</strong><span>{selected.sections.toLocaleString()} indexed sections · {accessLabel(selected.mode)}</span></div>
      {safeSourceUrl(selected.homepage) && <a className="btn" href={selected.homepage} target="_blank" rel="noopener noreferrer">Open original site ↗</a>}
    </div>}
    {error && <p className="source-explorer__error glass" role="alert"><span>{error}</span> <button type="button" className="btn" onClick={() => void search(query, source)}>Retry search</button></p>}

    <div aria-live="polite" aria-busy={busy} className="source-explorer__results">
      {busy && <p className="source-explorer__note source-explorer__busy" role="status">Finding matching documentation sections…</p>}
      {keywordOnly && <p className="source-explorer__note">Semantic search is unavailable. These results are keyword matches from the selected source.</p>}
      {done && <h2>{results.length ? `${results.length} ${confident ? 'matching' : 'closest indexed'} sections` : 'No matching sections'}</h2>}
      {done && results.length > 0 && !confident && <p className="source-explorer__note">No confident match was found. These are the closest candidates, and may not answer your question.</p>}
      {done && !results.length && <p className="source-explorer__empty">Try fewer terms or choose all sources. A source can have link records without searchable body text.</p>}
      {!busy && results.map((r, i) => <article className="source-result glass" key={r.chunkId}>
        <div className="source-result__top"><span className="source-result__index">{String(i + 1).padStart(2, '0')}</span><p className="source-result__meta">{r.sourceName} · {r.version}</p></div>
        <h3>{r.sectionTitle || r.pageTitle}</h3>
        <p className="source-result__path">{r.headingPath}</p>
        {r.text ? <details><summary>Read indexed passage</summary><pre>{r.text}</pre></details> : <p className="source-result__restriction">{r.mode === 'summarize' ? 'Indexed for paraphrased answers. Original text is not reproduced here.' : 'Only page titles and links are indexed; this record does not contain the original body text.'}</p>}
        <p className="source-result__license">{r.license}</p>
        <div className="source-result__links">{r.url && <a className="btn" href={r.url} target="_blank" rel="noopener noreferrer">Read original section ↗</a>}<a className="btn" href={`/ask/?q=${encodeURIComponent(`Explain ${r.sectionTitle || r.pageTitle} in ${r.sourceName}.`)}`}>Ask about this topic</a></div>
      </article>)}
    </div>

    {!searched && <section className="source-directory">
      <div className="source-directory__head"><p className="eyebrow">Coverage directory</p><h2>What can Sharp AI read?</h2><p>Choose a source to narrow your search. Check rules and library APIs against the version on your robot and the latest official manual.</p></div>
      <div className="source-directory__list">{corpus.sources.map((s) => <button type="button" className="glass" key={s.id} aria-pressed={source === s.id} onClick={() => {setSource(s.id); document.getElementById('source-query')?.focus();}}><span>{s.name}<small>{accessLabel(s.mode)}</small></span><strong>{s.sections.toLocaleString()}<small>sections</small></strong></button>)}</div>
    </section>}
  </div>;
}
