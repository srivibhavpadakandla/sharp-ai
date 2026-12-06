import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SEASON_TAPE, FIELD_OPTIONS, type FieldMode } from '../lib/field';
import {
  FIELD_IN, TILE_IN, bezierAt, generateJava, legPoints, poseAtLength, robotCorners,
  sampleChain, starterPath, validate, clampField, round2, encodePath, decodePath, parseJava,
  schedule, distanceAtTime, hitsObstacle, DEFAULT_LIMITS,
  generateJavaChains, CHAIN_COLORS, type Chain,
  type Interp, type PathModel, type Pt, type Limits, type Obstacle,
} from '../lib/pedro';
import { generatePedro3, parsePedro3 } from '../lib/pedro3';
import './pathsim.css';

const DIMS_KEY = 'sharp-ai:robot-dims';
type Handle = { kind: 'point'; i: number } | { kind: 'control'; leg: number; i: number };

const readDims = () => {
  try {
    const r = JSON.parse(localStorage.getItem(DIMS_KEY) || '');
    if (r && r.w > 0 && r.l > 0) return { w: r.w, l: r.l };
  } catch { /* first visit */ }
  return { w: 18, l: 18 };
};

export default function PathSim() {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Remembered, because a team works one season at a time.
  const [field, setField] = useState<FieldMode>(() => {
    try { return (localStorage.getItem('field') as FieldMode) || 'grid'; } catch { return 'grid'; }
  });
  const [fieldImg, setFieldImg] = useState<HTMLImageElement | null>(null);
  const [fieldName, setFieldName] = useState<string>('');
  // Seasons that ship an image. Read from a manifest rather than compiled in,
  // so adding a season is dropping a file in web/public/fields/ and adding a
  // line — no rebuild of this component, and no code review to add a picture.
  const [seasons, setSeasons] = useState<{ id: string; label: string; file: string }[]>([]);
  useEffect(() => {
    fetch('/fields/manifest.json')
      .then((r) => r.json())
      .then((j) => setSeasons((j.seasons || []).filter((x: any) => x && x.file)))
      .catch(() => setSeasons([]));
  }, []);

  // A season image replaces the drawn tape for that season rather than sitting
  // under it: two versions of the same lines, slightly out of register, is
  // worse than either alone.
  const seasonImg = seasons.find((x) => x.id === field);
  const fromSeason = useRef(false);
  useEffect(() => {
    if (!seasonImg) {
      // Switching to a season with no image must clear the last one, or the
      // previous season's field stays under the new season's tape. A picture
      // the user opened themselves is left alone.
      if (fromSeason.current) { setFieldImg(null); setFieldName(''); fromSeason.current = false; }
      return;
    }
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (!live) return;
      setFieldImg(img); setFieldName(seasonImg.label); fromSeason.current = true;
    };
    img.src = `/fields/${seasonImg.file}`;
    return () => { live = false; };
  }, [seasonImg?.file]);
  useEffect(() => { try { localStorage.setItem('field', field); } catch { /* private mode */ } }, [field]);
  const [model, setModel] = useState<PathModel>(starterPath);
  /** Every chain, in run order. The edited `model` is whichever is active. */
  const [chains, setChains] = useState<Chain[]>(() => {
    const p = starterPath();
    return [{ id: 'c1', name: 'Main chain', color: CHAIN_COLORS[0], points: p.points, segments: p.segments }];
  });
  const [activeChain, setActiveChain] = useState(0);
  const [copied, setCopied] = useState('');
  const [pedroVersion, setPedroVersion] = useState<'3' | '2'>('3');
  const [paste, setPaste] = useState('');
  const [limits, setLimits] = useState<Limits>(DEFAULT_LIMITS);
  /** Trace the robot's footprint along the route — the Visualizer calls these onion layers. */
  const [ghosts, setGhosts] = useState(true);
  const [obstacles, setObstacles] = useState<Obstacle[]>([]);
  const [importNote, setImportNote] = useState('');

  /**
   * Only report success if the write actually succeeded. clipboard.writeText
   * rejects when the document is not focused or the permission is refused, and
   * claiming "Copied" regardless means the user pastes stale text.
   */
  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(`${what}:failed`);
    }
    setTimeout(() => setCopied(''), 2200);
  };
  const [sel, setSel] = useState<Handle | null>({ kind: 'point', i: 0 });
  const [dims, setDims] = useState({ w: 18, l: 18 });
  const [playing, setPlaying] = useState(true);
  const [u, setU] = useState(0);              // position along the chain, 0..1
  const drag = useRef<Handle | null>(null);
  const uRef = useRef(0);
  /** 0..1 — how much of the route has been drawn in. Animated on arrival. */
  const reveal = useRef(0);
  const moved = useRef(false);
  const past = useRef<PathModel[]>([]);

  /** Snapshot before a discrete edit, so Cmd-Z can step back through them. */
  const remember = (m: PathModel) => {
    past.current.push(m);
    if (past.current.length > 50) past.current.shift();
  };
  const undo = () => {
    const prev = past.current.pop();
    if (prev) setModel(prev);
  };

  useEffect(() => {
    setDims(readDims());
    try {
      const raw = JSON.parse(localStorage.getItem('sharp-ai:sim') || '');
      if (raw?.limits?.xVel > 0) setLimits({ ...DEFAULT_LIMITS, ...raw.limits });
      if (Array.isArray(raw?.obstacles)) setObstacles(raw.obstacles.slice(0, 12));
    } catch { /* first visit */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem('sharp-ai:sim', JSON.stringify({ limits, obstacles })); }
    catch { /* private browsing */ }
  }, [limits, obstacles]);

  // A path in the hash wins over the starter path.
  useEffect(() => {
    const shared = decodePath(window.location.hash);
    if (shared) setModel(shared);
  }, []);

  // Keep the hash current so the address bar is always shareable, without
  // pushing history entries for every pixel of a drag.
  useEffect(() => {
    const id = setTimeout(() => {
      history.replaceState(null, '', `#${encodePath(model)}`);
    }, 250);
    return () => clearTimeout(id);
  }, [model]);
  useEffect(() => { uRef.current = u; }, [u]);

  // The chain list is the source of truth for output; `model` is the working
  // copy of whichever one is selected.
  useEffect(() => {
    setChains((cs) => cs.map((c2, i) => (i === activeChain
      ? { ...c2, points: model.points, segments: model.segments } : c2)));
  }, [model, activeChain]);

  const { table, total } = useMemo(() => sampleChain(model), [model]);
  const sched = useMemo(() => schedule(model, limits), [model, limits]);
  // The playhead runs on time now, not distance, so a wait actually costs
  // something on the scrubber instead of being invisible.
  const atDistance = useMemo(
    () => distanceAtTime(sched, u * sched.totalSeconds),
    [sched, u],
  );
  const warnings = useMemo(() => {
    const out = validate(model, dims.w, dims.l);
    // Sample the route and report the first obstacle the footprint touches.
    for (const o of obstacles) {
      const hit = table.some((sp, i) => i % 4 === 0
        && hitsObstacle(robotCorners(poseAtLength(model, table, sp.s), dims.w, dims.l), o));
      if (hit) out.push({ level: 'error', text: `The robot passes through ${o.name}.` });
    }
    return out;
  }, [model, dims, obstacles, table]);
  const java = useMemo(() => pedroVersion === '3'
    ? generatePedro3(chains.length > 1 ? chains : [{ ...model, name: 'route' }])
    : chains.length > 1 ? generateJavaChains(chains) : generateJava(model), [chains, model, pedroVersion]);

  // Advance at a plausible cruise so the preview reads as motion, not a scrub.
  useEffect(() => {
    if (!playing || sched.totalSeconds < 0.05) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      // Real seconds against the estimated duration, so the preview runs at
      // the speed the schedule claims.
      const next = uRef.current + dt / sched.totalSeconds;
      setU(next >= 1 ? 0 : next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, sched.totalSeconds]);

  // Keyboard: nudge, delete, undo, play. A planner you can only drive with a
  // mouse makes fine positioning tedious.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      if (e.key === ' ') { e.preventDefault(); setPlaying((v) => !v); return; }
      if (!sel) return;
      const step = e.shiftKey ? 5 : 1;
      const nudge: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
      };
      if (nudge[e.key]) {
        e.preventDefault();
        const [dx, dy] = nudge[e.key];
        remember(model);
        setModel((m) => {
          if (sel.kind === 'point') {
            return { ...m, points: m.points.map((w, i) => (i === sel.i
              ? { ...w, x: round2(clampField(w.x + dx)), y: round2(clampField(w.y + dy)) } : w)) };
          }
          return { ...m, segments: m.segments.map((s, leg) => (leg !== sel.leg ? s
            : { ...s, control: s.control.map((cp, i) => (i === sel.i
              ? { x: round2(clampField(cp.x + dx)), y: round2(clampField(cp.y + dy)) } : cp)) })) };
        });
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.kind === 'point') {
        e.preventDefault(); remember(model); removePoint(sel.i);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const draw = useCallback(() => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const css = cv.clientWidth;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== css * dpr) { cv.width = css * dpr; cv.height = css * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const k = css / FIELD_IN;
    const X = (x: number) => x * k;
    const Y = (y: number) => css - y * k;      // y up, per Pedro's coordinates
    ctx.clearRect(0, 0, css, css);

    // Read from the canvas, which pins its own light-on-dark palette in CSS: the
    // field is a dark plate in both themes, so the white tape stays legible.
    const style = getComputedStyle(cv);
    const accent = style.getPropertyValue('--accent').trim() || '#6edb9a';
    const ink = style.getPropertyValue('--ink').trim() || '#e9edf2';

    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    ctx.fillRect(0, 0, css, css);

    // A field image sits under everything, scaled to the tile grid. Read from a
    // local file and never uploaded, so an unreleased field render stays put.
    if (fieldImg) {
      ctx.globalAlpha = 0.55;
      ctx.drawImage(fieldImg, 0, 0, css, css);
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= FIELD_IN / TILE_IN; i += 1) {
      const p = i * TILE_IN * k;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, css); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(css, p); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.strokeRect(0.5, 0.5, css - 1, css - 1);

    // --- alliance areas and perimeter -------------------------------------
    // Geometry the FTC Docs state: origin at centre, and the square or diamond
    // perimeter. No season's tape layout is drawn — see lib/field.ts.
    const tape = seasonImg ? undefined : SEASON_TAPE[field];
    if (tape) {
      // Tape, drawn at its real 1in width. Colours are the site's, not the
      // vinyl's, so it reads on both themes.
      const TAPE = { white: 'rgba(255,255,255,0.62)', red: 'rgba(224,90,74,0.75)', blue: 'rgba(74,144,226,0.75)' };
      ctx.lineCap = 'butt';
      ctx.lineWidth = Math.max(1.5, 1 * k);
      for (const t of tape) {
        ctx.strokeStyle = TAPE[t.c];
        ctx.beginPath(); ctx.moveTo(X(t.x1), Y(t.y1)); ctx.lineTo(X(t.x2), Y(t.y2)); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, css - 1, css - 1);
    } else if (field !== 'grid') {
      const RED = 'rgba(224,90,74,0.55)';
      const BLUE = 'rgba(74,144,226,0.55)';
      const wall = (x1: number, y1: number, x2: number, y2: number, c: string) => {
        ctx.strokeStyle = c; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(X(x1), Y(y1)); ctx.lineTo(X(x2), Y(y2)); ctx.stroke();
      };
      if (field === 'diamond') {
        const m = FIELD_IN / 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(X(m), Y(FIELD_IN)); ctx.lineTo(X(FIELD_IN), Y(m));
        ctx.lineTo(X(m), Y(0)); ctx.lineTo(X(0), Y(m)); ctx.closePath(); ctx.stroke();
        wall(0, m, m, 0, RED);
        wall(m, FIELD_IN, FIELD_IN, m, BLUE);
      } else {
        const inverted = field === 'square-inverted';
        wall(0, 0, FIELD_IN, 0, inverted ? BLUE : RED);
        wall(0, FIELD_IN, FIELD_IN, FIELD_IN, inverted ? RED : BLUE);
      }
      // The origin the field coordinate system is defined around.
      ctx.strokeStyle = 'rgba(255,255,255,0.34)'; ctx.lineWidth = 1;
      const c0 = FIELD_IN / 2;
      ctx.beginPath(); ctx.moveTo(X(c0 - 4), Y(c0)); ctx.lineTo(X(c0 + 4), Y(c0)); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(X(c0), Y(c0 - 4)); ctx.lineTo(X(c0), Y(c0 + 4)); ctx.stroke();
    }

    for (const o of obstacles) {
      ctx.fillStyle = 'rgba(255,143,107,0.14)';
      ctx.strokeStyle = 'rgba(255,143,107,0.7)';
      ctx.lineWidth = 1.5;
      const x = X(o.x);
      const y = Y(o.y + o.h);
      ctx.fillRect(x, y, o.w * k, o.h * k);
      ctx.strokeRect(x, y, o.w * k, o.h * k);
      ctx.fillStyle = 'rgba(255,190,167,0.85)';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(o.name, x + 4, y + 4);
    }

    // control polygon of the selected leg only — all of them at once is noise
    if (sel) {
      const leg = sel.kind === 'control' ? sel.leg : Math.min(sel.i, model.segments.length - 1);
      if (leg >= 0 && model.segments[leg]?.control.length) {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        legPoints(model, leg).forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Every other chain, dimmed, so a multi-part auto reads as one route.
    chains.forEach((ch, i) => {
      if (i === activeChain || ch.points.length < 2) return;
      ctx.strokeStyle = ch.color;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = 2;
      ctx.beginPath();
      const t2 = sampleChain({ points: ch.points, segments: ch.segments }, 40).table;
      t2.forEach((sp, k) => (k ? ctx.lineTo(X(sp.p.x), Y(sp.p.y)) : ctx.moveTo(X(sp.p.x), Y(sp.p.y))));
      ctx.stroke();
      ctx.globalAlpha = 1;
    });

    // Stroked from the arc-length table rather than per-leg bezier steps, so the
    // draw-in advances at a constant rate instead of racing through short legs.
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    const upto = total * reveal.current;
    let started = false;
    for (const sp of table) {
      if (sp.s > upto) break;
      if (!started) { ctx.moveTo(X(sp.p.x), Y(sp.p.y)); started = true; }
      else ctx.lineTo(X(sp.p.x), Y(sp.p.y));
    }
    ctx.stroke();

    model.segments.forEach((seg, leg) => {
      seg.control.forEach((c) => {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath(); ctx.arc(X(c.x), Y(c.y), 5, 0, Math.PI * 2); ctx.fill();
      });
    });

    model.points.forEach((p, i) => {
      const on = sel?.kind === 'point' && sel.i === i;
      ctx.fillStyle = on ? accent : ink;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), on ? 8 : 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b0e12';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), X(p.x), Y(p.y));
      // heading tick
      const h = (p.heading * Math.PI) / 180;
      ctx.strokeStyle = on ? accent : 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X(p.x), Y(p.y));
      ctx.lineTo(X(p.x + Math.cos(h) * 9), Y(p.y + Math.sin(h) * 9));
      ctx.stroke();
    });

    // The swept footprint, drawn under the robot. A route can look clear as a
    // line and still not fit an 18 inch robot through the gap, which is only
    // visible once the body is drawn along it.
    if (ghosts && total > 0.5 && reveal.current > 0.98) {
      const step = 9;                       // inches between traces
      ctx.lineWidth = 1;
      for (let s = 0; s <= total; s += step) {
        const gp = poseAtLength(model, table, s);
        const gc = robotCorners(gp, dims.w, dims.l);
        const hit = obstacles.some((o) => hitsObstacle(gc, o))
          || gc.some((q) => q.x < 0 || q.x > FIELD_IN || q.y < 0 || q.y > FIELD_IN);
        ctx.strokeStyle = hit ? 'rgba(255,143,107,0.55)' : 'rgba(110,219,154,0.16)';
        ctx.beginPath();
        gc.forEach((q, i) => (i ? ctx.lineTo(X(q.x), Y(q.y)) : ctx.moveTo(X(q.x), Y(q.y))));
        ctx.closePath();
        ctx.stroke();
      }
    }

    if (total > 0.5 && reveal.current > 0.98) {
      const pose = poseAtLength(model, table, atDistance);
      const corners = robotCorners(pose, dims.w, dims.l);
      ctx.fillStyle = 'rgba(110,219,154,0.16)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      corners.forEach((c, i) => (i ? ctx.lineTo(X(c.x), Y(c.y)) : ctx.moveTo(X(c.x), Y(c.y))));
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // front edge, so the heading is unambiguous
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(X(corners[0].x), Y(corners[0].y));
      ctx.lineTo(X(corners[1].x), Y(corners[1].y));
      ctx.stroke();
    }
  }, [model, sel, u, total, table, dims, obstacles, atDistance, ghosts, chains, activeChain, field, fieldImg]);

  useEffect(() => { draw(); }, [draw]);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  // Draw the route on once, when the planner first appears. One scalar tween,
  // so a requestAnimationFrame loop with a quadratic in-out ease is all it needs.
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { reveal.current = 1; drawRef.current(); return; }
    const REVEAL_MS = 1100;
    const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / REVEAL_MS);
      reveal.current = ease(t);
      drawRef.current();
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); reveal.current = 1; };
  }, []);
  useEffect(() => {
    const on = () => draw();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [draw]);

  const toField = (e: React.PointerEvent) => {
    const cv = canvas.current!;
    const r = cv.getBoundingClientRect();
    const k = r.width / FIELD_IN;
    return { x: (e.clientX - r.left) / k, y: (r.height - (e.clientY - r.top)) / k };
  };

  const hit = (p: Pt): Handle | null => {
    const tol = 5;
    for (let i = 0; i < model.points.length; i += 1) {
      if (Math.hypot(model.points[i].x - p.x, model.points[i].y - p.y) < tol) return { kind: 'point', i };
    }
    for (let leg = 0; leg < model.segments.length; leg += 1) {
      const cs = model.segments[leg].control;
      for (let i = 0; i < cs.length; i += 1) {
        if (Math.hypot(cs[i].x - p.x, cs[i].y - p.y) < tol) return { kind: 'control', leg, i };
      }
    }
    return null;
  };

  const onDown = (e: React.PointerEvent) => {
    const p = toField(e);
    const h = hit(p);
    moved.current = false;
    if (h) {
      drag.current = h; setSel(h);
      remember(model);
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    moved.current = true;
    const p = toField(e);
    const x = round2(clampField(p.x));
    const y = round2(clampField(p.y));
    const d = drag.current;
    setModel((m) => {
      if (d.kind === 'point') {
        const points = m.points.map((w, i) => (i === d.i ? { ...w, x, y } : w));
        return { ...m, points };
      }
      const segments = m.segments.map((s, leg) => (leg !== d.leg ? s
        : { ...s, control: s.control.map((c, i) => (i === d.i ? { x, y } : c)) }));
      return { ...m, segments };
    });
  };

  const onUp = (e: React.PointerEvent) => {
    // A press on empty field that never moved is a click: drop a waypoint
    // there. Appending at a fixed offset from the last one, which is what this
    // did before, means every new point lands somewhere you did not ask for.
    if (!drag.current && !moved.current) {
      const p = toField(e);
      if (p.x >= 0 && p.x <= FIELD_IN && p.y >= 0 && p.y <= FIELD_IN) {
        remember(model);
        setModel((m) => ({
          points: [...m.points, { x: round2(p.x), y: round2(p.y), heading: m.points[m.points.length - 1].heading }],
          segments: [...m.segments, { control: [], interp: 'linear' as Interp, endTime: 0.8 }],
        }));
        setSel({ kind: 'point', i: model.points.length });
      }
    }
    if (drag.current && !moved.current) past.current.pop();   // nothing changed
    drag.current = null;
  };

  const addPoint = () => { remember(model); setModel((m) => {
    const last = m.points[m.points.length - 1];
    const p = { x: round2(clampField(last.x + 18)), y: round2(clampField(last.y - 18)), heading: last.heading };
    return {
      points: [...m.points, p],
      segments: [...m.segments, { control: [], interp: 'linear' as Interp, endTime: 0.8 }],
    };
  }); };

  const removePoint = (i: number) => setModel((m) => {
    if (m.points.length <= 2) return m;
    const segIdx = i === 0 ? 0 : i - 1;
    return {
      points: m.points.filter((_, k) => k !== i),
      segments: m.segments.filter((_, k) => k !== segIdx),
    };
  });

  const setLegRaw = (leg: number, patch: Partial<{ interp: Interp; endTime: number; curved: boolean; waitAfter: number }>) =>
    setModel((m) => ({
      ...m,
      segments: m.segments.map((s, i) => {
        if (i !== leg) return s;
        const next = { ...s };
        if (patch.interp) next.interp = patch.interp;
        if (patch.endTime !== undefined) next.endTime = patch.endTime;
        if (patch.waitAfter !== undefined) next.waitAfter = patch.waitAfter;
        if (patch.curved !== undefined) {
          if (patch.curved && !s.control.length) {
            const a = m.points[i];
            const b = m.points[i + 1];
            // Offset perpendicular to the chord: a control point on the chord
            // itself is the degenerate case Pedro's docs warn about.
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.hypot(dx, dy) || 1;
            next.control = [{
              x: round2(clampField((a.x + b.x) / 2 - (dy / len) * 16)),
              y: round2(clampField((a.y + b.y) / 2 + (dx / len) * 16)),
            }];
          } else if (!patch.curved) next.control = [];
        }
        return next;
      }),
    }));

  const setLeg = (leg: number, patch: Partial<{ interp: Interp; endTime: number; curved: boolean; waitAfter: number }>) => {
    remember(model); setLegRaw(leg, patch);
  };

  const setPoint = (i: number, patch: Partial<{ x: number; y: number; heading: number; name: string }>) =>
    setModel((m) => ({ ...m, points: m.points.map((p, k) => (k === i ? { ...p, ...patch } : p)) }));

  const saveDims = (w: number, l: number) => {
    setDims({ w, l });
    try { localStorage.setItem(DIMS_KEY, JSON.stringify({ w, l })); } catch { /* private mode */ }
  };

  const activePoint = sel?.kind === 'point' ? sel.i : null;
  const activeLeg = sel?.kind === 'control' ? sel.leg
    : activePoint !== null ? Math.min(activePoint, model.segments.length - 1) : 0;
  const pose = total > 0.5 ? poseAtLength(model, table, atDistance) : null;

  return (
    <div className="sim glass">
      <div className="sim__stage">
        <div className="sim__toolbar">
          <div className="sim__fieldgroup">
            <label className="sim__field" title="What the path is drawn over">
              <span className="sr-only">Field</span>
              <select value={field} onChange={(e) => setField(e.target.value as FieldMode)}>
                {FIELD_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id} title={o.note}>
                    {o.label}{seasons.some((x) => x.id === o.id) ? ' \u00b7 image' : ''}
                  </option>
                ))}
                {/* Seasons that exist only as an image, with no drawing behind them. */}
                {seasons.filter((x) => !FIELD_OPTIONS.some((o) => o.id === x.id)).map((x) => (
                  <option key={x.id} value={x.id} title="Field image">{`${x.label} \u00b7 image`}</option>
                ))}
              </select>
            </label>
            <label className={`sim__fieldimg${fieldImg ? ' is-on' : ''}`}
              title={fieldImg ? `Showing ${fieldName}` : 'Use your own field image; it stays on this machine'}>
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                <rect x="1.4" y="2.6" width="13.2" height="10.8" rx="1.8"
                  fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M1.8 11.2 5.6 7.6l2.6 2.4 2.6-2.9 3.4 3.6" fill="none"
                  stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{fieldImg ? 'Image' : 'Field image'}</span>
              <input
                type="file" accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const url = URL.createObjectURL(f);
                  const img = new Image();
                  img.onload = () => { setFieldImg(img); setFieldName(f.name); URL.revokeObjectURL(url); };
                  img.onerror = () => URL.revokeObjectURL(url);
                  img.src = url;
                }}
              />
            </label>
            {fieldImg && (
              <button type="button" className="sim__fieldclear"
                onClick={() => { setFieldImg(null); setFieldName(''); }}
                title={`Remove ${fieldName}`} aria-label="Remove the field image">×</button>
            )}
          </div>
          <span className="sim__status" role="status" aria-live="polite">
            {copied === 'link' ? 'Link copied'
              : copied === 'link:failed' ? 'Copy the address bar instead'
              : copied === 'code' ? 'Java copied'
              : copied === 'code:failed' ? 'Select the code manually' : ''}
          </span>
          <span className="sim__tools">
            <button type="button" onClick={undo} title="Undo (Cmd Z)" aria-label="Undo">
              <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7.5 4.5 4 8l3.5 3.5" /><path d="M4.5 8H12a4 4 0 0 1 0 8H9" />
              </svg>
            </button>
            <button type="button" className={ghosts ? 'is-on' : ''} onClick={() => setGhosts((g) => !g)}
              aria-pressed={ghosts} title="Trace the robot along the route" aria-label="Toggle robot trace">
              <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinejoin="round">
                <rect x="2.5" y="8.5" width="7" height="7" rx="1.4" opacity=".45" />
                <rect x="6.5" y="6.5" width="7" height="7" rx="1.4" opacity=".7" />
                <rect x="10.5" y="4.5" width="7" height="7" rx="1.4" />
              </svg>
            </button>
            <button type="button" onClick={() =>
              copy('link', `${location.origin}${location.pathname}#${encodePath(model)}`)}
              title="Copy a link to this path" aria-label="Copy link">
              <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round">
                <path d="M8.5 11.5a3.2 3.2 0 0 0 4.6 0l2.6-2.6a3.2 3.2 0 0 0-4.6-4.6l-.9.9" />
                <path d="M11.5 8.5a3.2 3.2 0 0 0-4.6 0l-2.6 2.6a3.2 3.2 0 0 0 4.6 4.6l.9-.9" />
              </svg>
            </button>
            <button type="button" onClick={() => copy('code', java)}
              title="Copy the Java" aria-label="Copy code">
              <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="m7 6-4 4 4 4" /><path d="m13 6 4 4-4 4" />
              </svg>
            </button>
          </span>
        </div>
        <canvas
          ref={canvas}
          className="sim__canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        <div className="sim__transport">
          <button type="button" className="sim__play" onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor">
                <rect x="2.5" y="1.5" width="3" height="11" rx="1" /><rect x="8.5" y="1.5" width="3" height="11" rx="1" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor">
                <path d="M3.5 2.2v9.6a.8.8 0 0 0 1.2.7l7.6-4.8a.8.8 0 0 0 0-1.4L4.7 1.5a.8.8 0 0 0-1.2.7Z" />
              </svg>
            )}
          </button>
          <input
            type="range" min={0} max={1} step={0.001} value={u}
            onChange={(e) => { setPlaying(false); setU(Number(e.target.value)); }}
            aria-label="Position along path"
          />
          <span className="sim__clock">
            <strong>{(u * sched.totalSeconds).toFixed(1)}s</strong>
            <span>/ {sched.totalSeconds.toFixed(1)}s</span>
            <em>{sched.totalInches.toFixed(0)} in</em>
          </span>
        </div>
        <p className="sim__hint sim__keys">
          Click the field to add a point · arrows nudge, shift for 5&Prime; ·
          delete removes · space plays · {navigator.platform.includes('Mac') ? '\u2318' : 'Ctrl'}Z undoes
        </p>
      </div>

      <div className="sim__side">
        <section className="sim__card sim__pos">
          <h2>Robot position</h2>
          <div className="sim__posrow">
            <span>X <strong>{pose ? pose.x.toFixed(2) : '—'}</strong></span>
            <span>Y <strong>{pose ? pose.y.toFixed(2) : '—'}</strong></span>
            <span>Heading <strong>{pose ? `${((pose.heading * 180) / Math.PI).toFixed(0)}°` : '—'}</strong></span>
          </div>
          <h2 className="sim__sub">Starting point</h2>
          <div className="sim__row">
            <label>X
              <input type="number" value={model.points[0].x} step={0.5}
                onChange={(e) => setPoint(0, { x: clampField(Number(e.target.value)) })} />
            </label>
            <label>Y
              <input type="number" value={model.points[0].y} step={0.5}
                onChange={(e) => setPoint(0, { y: clampField(Number(e.target.value)) })} />
            </label>
            <label>Heading
              <input type="number" value={model.points[0].heading} step={5}
                onChange={(e) => setPoint(0, { heading: Number(e.target.value) })} />
            </label>
          </div>
        </section>

        <section className="sim__card">
          <h2>Robot</h2>
          <div className="sim__row">
            <label>Width in
              <input type="number" min={1} max={40} value={dims.w}
                onChange={(e) => saveDims(Number(e.target.value) || 1, dims.l)} />
            </label>
            <label>Length in
              <input type="number" min={1} max={40} value={dims.l}
                onChange={(e) => saveDims(dims.w, Number(e.target.value) || 1)} />
            </label>
          </div>
          <div className="sim__row">
            <label>Forward in/s
              <input type="number" min={1} max={200} value={limits.xVel}
                onChange={(e) => setLimits({ ...limits, xVel: Math.max(1, Number(e.target.value) || 1) })} />
            </label>
            <label>Strafe in/s
              <input type="number" min={1} max={200} value={limits.yVel}
                onChange={(e) => setLimits({ ...limits, yVel: Math.max(1, Number(e.target.value) || 1) })} />
            </label>
          </div>
          <div className="sim__row">
            <label>Accel in/s²
              <input type="number" min={1} max={400} value={limits.maxAccel}
                onChange={(e) => setLimits({ ...limits, maxAccel: Math.max(1, Number(e.target.value) || 1) })} />
            </label>
            <label>Brake in/s²
              <input type="number" min={1} max={400} value={limits.maxDecel}
                onChange={(e) => setLimits({ ...limits, maxDecel: Math.max(1, Number(e.target.value) || 1) })} />
            </label>
          </div>
          <p className="sim__hint">
            The {sched.totalSeconds.toFixed(1)}s estimate uses only geometry and these limits —
            no traction, weight or heading cost — so a real robot will be slower.
          </p>
        </section>

        <section className="sim__card">
          <h2>Path chains <em>({chains.length})</em></h2>
          <div className="sim__chainrow">
            <select value={activeChain} aria-label="Active chain"
              onChange={(e) => {
                const i = Number(e.target.value);
                setActiveChain(i);
                setModel({ points: chains[i].points, segments: chains[i].segments });
                setSel({ kind: 'point', i: 0 });
              }}>
              {chains.map((ch, i) => <option key={ch.id} value={i}>{ch.name}</option>)}
            </select>
            <input type="color" value={chains[activeChain]?.color || CHAIN_COLORS[0]}
              aria-label="Chain colour"
              onChange={(e) => setChains(cs => cs.map((c2, i) => i === activeChain ? { ...c2, color: e.target.value } : c2))} />
          </div>
          <input className="sim__chainname" value={chains[activeChain]?.name || ''}
            aria-label="Chain name" placeholder="Chain name"
            onChange={(e) => setChains(cs => cs.map((c2, i) => i === activeChain ? { ...c2, name: e.target.value.slice(0, 40) } : c2))} />
          <div className="sim__chainbtns">
            <button type="button" onClick={() => {
              const p2 = starterPath();
              const ch: Chain = { id: `c${Date.now().toString(36)}`, name: `Chain ${chains.length + 1}`,
                color: CHAIN_COLORS[chains.length % CHAIN_COLORS.length], points: p2.points, segments: p2.segments };
              setChains([...chains, ch]);
              setActiveChain(chains.length);
              setModel({ points: ch.points, segments: ch.segments });
            }}>New</button>
            <button type="button" onClick={() => {
              const src = chains[activeChain];
              const ch: Chain = { ...src, id: `c${Date.now().toString(36)}`, name: `${src.name} copy`,
                points: src.points.map(q => ({ ...q })), segments: src.segments.map(q => ({ ...q, control: q.control.map(k => ({ ...k })) })) };
              setChains([...chains, ch]);
              setActiveChain(chains.length);
              setModel({ points: ch.points, segments: ch.segments });
            }}>Duplicate</button>
            <button type="button" disabled={chains.length <= 1} onClick={() => {
              const next = chains.filter((_, i) => i !== activeChain);
              const i2 = Math.max(0, activeChain - 1);
              setChains(next); setActiveChain(i2);
              setModel({ points: next[i2].points, segments: next[i2].segments });
            }}>Remove</button>
          </div>
          <label className="sim__action">
            After this chain
            <input value={chains[activeChain]?.action || ''} placeholder="e.g. drop the sample"
              aria-label="Action after this chain"
              onChange={(e) => setChains(cs => cs.map((c2, i) => i === activeChain
                ? { ...c2, action: e.target.value.slice(0, 60) } : c2))} />
          </label>
          <p className="sim__hint">
            Each chain becomes its own PathChain, run in order; the action is called when it
            finishes. Split a chain to act partway along.
          </p>
        </section>

        <section className="sim__card">
          <h2>Waypoints <em>({model.points.length})</em></h2>
          <div className="sim__labels" aria-hidden="true"><span>name</span><span>x</span><span>y</span><span>heading°</span></div>
          <ol className="sim__list">
            {model.points.map((p, i) => (
              <li key={i} className={activePoint === i ? 'is-on' : ''}>
                <button type="button" onClick={() => setSel({ kind: 'point', i })}>{i + 1}</button>
                <input className="sim__name" value={p.name ?? ''} placeholder={`pose${i + 1}`}
                  aria-label={`Name of waypoint ${i + 1}`}
                  onChange={(e) => setPoint(i, { name: e.target.value })} />
                <input type="number" value={p.x} step={0.5}
                  onChange={(e) => setPoint(i, { x: clampField(Number(e.target.value)) })} aria-label={`x of waypoint ${i + 1}`} />
                <input type="number" value={p.y} step={0.5}
                  onChange={(e) => setPoint(i, { y: clampField(Number(e.target.value)) })} aria-label={`y of waypoint ${i + 1}`} />
                <input type="number" value={p.heading} step={5}
                  onChange={(e) => setPoint(i, { heading: Number(e.target.value) })} aria-label={`heading of waypoint ${i + 1}`} />
                <button type="button" className="sim__del" onClick={() => removePoint(i)}
                  disabled={model.points.length <= 2} aria-label={`Delete waypoint ${i + 1}`}>×</button>
              </li>
            ))}
          </ol>
          <button type="button" className="sim__add" onClick={addPoint}>Add waypoint</button>
        </section>

        {model.segments[activeLeg] && (
          <section className="sim__card">
            <h2>Leg {activeLeg + 1} → {activeLeg + 2}</h2>
            <div className="sim__seg">
              <label className="sim__check">
                <input type="checkbox" checked={model.segments[activeLeg].control.length > 0}
                  onChange={(e) => setLeg(activeLeg, { curved: e.target.checked })} />
                Curved (BezierCurve)
              </label>
              <select value={model.segments[activeLeg].interp}
                onChange={(e) => setLeg(activeLeg, { interp: e.target.value as Interp })}
                aria-label="Heading interpolation">
                <option value="linear">Linear heading</option>
                <option value="constant">Constant heading</option>
                <option value="tangent">Tangent heading</option>
              </select>
              <label className="sim__wait">
                Wait after this leg
                <span>
                  <input type="number" min={0} max={30} step={0.5}
                    value={model.segments[activeLeg].waitAfter ?? 0}
                    onChange={(e) => setLeg(activeLeg, { waitAfter: Math.max(0, Number(e.target.value) || 0) })} />
                  s
                </span>
              </label>
              {model.segments[activeLeg].interp === 'linear' && (
                <label className="sim__end">
                  Turn done by {model.segments[activeLeg].endTime.toFixed(2)}
                  <input type="range" min={0.1} max={1} step={0.05}
                    value={model.segments[activeLeg].endTime}
                    onChange={(e) => setLeg(activeLeg, { endTime: Number(e.target.value) })} />
                </label>
              )}
            </div>
          </section>
        )}

        <section className="sim__card">
          <h2>Obstacles <em>({obstacles.length})</em></h2>
          {obstacles.length > 0 && (
            <div className="sim__labels sim__labels--obs" aria-hidden="true"><span>name</span><span>x</span><span>y</span><span>w</span><span>h</span></div>
          )}
          <ol className="sim__obs">
            {obstacles.map((o, i) => (
              <li key={o.id}>
                <input value={o.name} aria-label={`Name of obstacle ${i + 1}`}
                  onChange={(e) => setObstacles(obstacles.map((q, k) => k === i ? { ...q, name: e.target.value.slice(0, 24) } : q))} />
                {(['x', 'y', 'w', 'h'] as const).map((f) => (
                  <input key={f} type="number" value={o[f]} step={2} aria-label={`${f} of obstacle ${i + 1}`}
                    onChange={(e) => setObstacles(obstacles.map((q, k) => k === i
                      ? { ...q, [f]: clampField(Number(e.target.value) || 0) } : q))} />
                ))}
                <button type="button" className="sim__del" aria-label={`Delete obstacle ${i + 1}`}
                  onClick={() => setObstacles(obstacles.filter((_, k) => k !== i))}>×</button>
              </li>
            ))}
          </ol>
          <button type="button" className="sim__add" disabled={obstacles.length >= 12}
            onClick={() => setObstacles([...obstacles, {
              id: `o${Date.now().toString(36)}`, name: `Obstacle ${obstacles.length + 1}`,
              x: 60, y: 60, w: 24, h: 24,
            }])}>Add obstacle</button>
          <p className="sim__hint">Checked against the robot's footprint along the whole route.</p>
        </section>

        {warnings.length > 0 && (
          <section className="sim__card sim__warn">
            <h2>Checks <em>({warnings.length})</em></h2>
            <ul>
              {warnings.map((w, i) => (
                <li key={i} className={w.level === 'error' ? 'is-err' : ''}>{w.text}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="sim__card">
          <h2>Import existing Java</h2>
          <textarea
            className="sim__paste"
            value={paste}
            placeholder={'Paste a buildPaths method or a pathBuilder chain\u2026'}
            spellCheck={false}
            onChange={(e) => setPaste(e.target.value)}
          />
          <button type="button" className="btn sim__wide" onClick={() => {
            const res = /PoseFactory|\bp\.of\(/.test(paste) ? parsePedro3(paste) : parseJava(paste);
            setImportNote(res.note);
            if (res.model) { remember(model); setModel(res.model); setSel({ kind: 'point', i: 0 }); }
          }}>Read it onto the field</button>
          {importNote && <p className="sim__hint">{importNote}</p>}
        </section>

        <section className="sim__card">
          <div className="sim__codehead">
            <h2>Pedro Pathing code</h2>
            <select aria-label="Pedro Pathing version" value={pedroVersion} onChange={(e) => setPedroVersion(e.target.value as '3' | '2')}>
              <option value="3">Pedro 3</option><option value="2">Pedro 2</option>
            </select>
            <button type="button" className="btn btn--primary" onClick={() => copy('code', java)}>
              {copied === 'code' ? 'Copied' : copied === 'code:failed' ? 'Select it manually' : 'Copy'}
            </button>
          </div>
          <p className="sim__hint">Pick your installed Pedro version. Set up your Constants class and fill in any TODO actions before running.</p>
          <pre className="sim__code"><code>{java}</code></pre>
        </section>
      </div>
    </div>
  );
}
