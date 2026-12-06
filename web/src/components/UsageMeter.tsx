import { useEffect, useState } from 'react';
import { API_BASE } from '../lib/config';
import './usage.css';

interface Usage {
  you: { used: number; limit: number; remaining: number };
  pool: { used: number; ceiling: number; remaining: number };
}

/**
 * What is left of today's questions.
 *
 * There are two ceilings and they fail differently: a personal daily cap, and
 * a shared pool that keeps the whole site inside the free tier. Showing only
 * the personal one would leave someone confused when the site says no while
 * their own bar still looks healthy, so the pool appears once it is the
 * tighter of the two.
 */
const LOW_LEFT = 5;
const RETRY_MS = 4000;
const TIMEOUT_MS = 6000;

export default function UsageMeter({ refreshKey = 0, onRemaining }: { refreshKey?: number; onRemaining?: (left: number) => void }) {
  const [u, setU] = useState<Usage | null>(null);

  useEffect(() => {
    let alive = true;
    let retry: number | undefined;
    // One retry: a single slow response used to hide the meter for the whole
    // visit, which read as "the limit disappeared".
    const load = (attempt: number) => fetch(`${API_BASE}/api/usage`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d?.you) { setU(d); onRemaining?.(Math.min(d.you.remaining, d.pool?.remaining ?? Infinity)); }
        else if (attempt === 0) retry = window.setTimeout(() => load(1), RETRY_MS);
      })
      .catch(() => { if (alive && attempt === 0) retry = window.setTimeout(() => load(1), RETRY_MS); });
    load(0);
    return () => { alive = false; window.clearTimeout(retry); };
  }, [refreshKey]);

  if (!u) return null;

  const pct = Math.min(100, Math.round((u.you.used / Math.max(1, u.you.limit)) * 100));
  const poolPct = Math.min(100, Math.round((u.pool.used / Math.max(1, u.pool.ceiling)) * 100));
  // The pool only matters to a reader once it is the binding constraint.
  const poolTighter = u.pool.remaining <= u.you.remaining;
  const level = u.you.remaining <= 0 ? 'is-out' : u.you.remaining <= LOW_LEFT ? 'is-low' : '';

  return (
    <div className={`usage ${level}`}>
      <div className="usage__bar" role="img"
        aria-label={`${u.you.remaining} of ${u.you.limit} questions left today`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="usage__text">
        {u.you.remaining > 0
          ? <><strong>{u.you.remaining}</strong> of {u.you.limit} questions left today</>
          : <>You have used today&rsquo;s {u.you.limit} questions. They reset at midnight UTC.</>}
        {poolTighter && u.pool.remaining <= 40 && (
          <span className="usage__pool"> · shared pool {u.pool.remaining} left ({poolPct}% used)</span>
        )}
      </p>
    </div>
  );
}
