/* The mouse: a dot inside four fine brackets that glide after it, then close around whatever can be
   clicked, the way KG's camera locks onto a target. After React Bits' Target Cursor and
   Click Spark, without React so every page can have it. */
import { still } from './motion';
import { boxUnder, spring, type Spring } from './physics';

const CLICKABLE = 'a[href], button:not(:disabled), summary, label, [role="button"], [role="tab"]';
/** Places where the system pointer says more than ours would. Keep in step with cursor.css. */
const NATIVE = 'input, textarea, select, iframe, .sim__field, .cad__stage';
const SIZE = 30, CORNER = 9, PAD = 5, TURNS_PER_S = 0.04, REST_AFTER = 1500;
const QUARTER = Math.PI / 2;

if (!still && matchMedia('(hover: hover) and (pointer: fine)').matches) aim();

function aim() {
  const root = document.documentElement;
  const el = document.createElement('div');
  el.className = 'aim';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<i></i><i></i><i></i><i></i><b></b>';
  document.body.append(el);
  const corners = [...el.querySelectorAll('i')], dot = el.querySelector('b')!;

  const at = { x: 0, y: 0, shown: false, down: false, moved: 0 };
  let target: Element | null = null, quarter = 0, id = 0, last = 0;
  let cx: Spring = { x: 0, v: 0 }, cy = cx, hw = cx, hh = cx, rad = cx, turn = cx, press = cx;

  function frame(now: number) {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (target && !target.isConnected) target = null;
    const box = target && boxUnder(target.getClientRects(), at.x, at.y);
    let goal = { x: at.x, y: at.y, w: SIZE / 2, h: SIZE / 2, r: 3 };
    if (box && target) {
      const mx = (box.left + box.right) / 2, my = (box.top + box.bottom) / 2;
      const w = box.width / 2 + PAD, h = box.height / 2 + PAD, odd = quarter % 2 !== 0;
      const r = parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0;
      goal = { x: mx + (at.x - mx) * 0.06, y: my + (at.y - my) * 0.06, w: odd ? h : w, h: odd ? w : h, r: Math.min(r + PAD / 2, CORNER) };
    }
    const k = box ? 300 : 520, c = box ? 33 : 44;
    cx = spring(cx, goal.x, k, c, dt); cy = spring(cy, goal.y, k, c, dt);
    hw = spring(hw, goal.w, 300, 33, dt); hh = spring(hh, goal.h, 300, 33, dt);
    rad = spring(rad, goal.r, 420, 41, dt); press = spring(press, at.down ? 1 : 0, 900, 40, dt);
    turn = box ? spring(turn, quarter * QUARTER, 300, 33, dt) : { x: turn.x + TURNS_PER_S * Math.PI * 2 * dt, v: 0 };

    const squeeze = 1 - press.x * 0.16, cos = Math.cos(turn.x), sin = Math.sin(turn.x);
    const w = Math.max(0, hw.x) * squeeze, h = Math.max(0, hh.x) * squeeze;
    [[-w, -h], [w, -h], [w, h], [-w, h]].forEach(([x, y], i) => {
      corners[i].style.transform = `translate(${(cx.x + x * cos - y * sin).toFixed(2)}px, ${(cy.x + x * sin + y * cos).toFixed(2)}px) rotate(${(turn.x + i * QUARTER).toFixed(4)}rad)`;
      corners[i].style.borderTopLeftRadius = `${Math.max(0, rad.x).toFixed(1)}px`;
    });
    dot.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%) scale(${(1 - press.x * 0.4).toFixed(3)})`;
    el.toggleAttribute('data-locked', !!box);

    // Nothing has moved for a while: stop drawing until it does.
    const asleep = !at.shown || now - at.moved > REST_AFTER;
    id = asleep ? 0 : requestAnimationFrame(frame);
    if (asleep) last = 0;
  }
  const wake = () => { at.moved = performance.now(); if (!id) id = requestAnimationFrame(frame); };

  function show(on: boolean) {
    if (on === at.shown) return;
    at.shown = on;
    el.toggleAttribute('data-on', on);
    root.toggleAttribute('data-aim', on);
    if (on) { cx = { x: at.x, v: 0 }; cy = { x: at.y, v: 0 }; }
  }
  function look(over: Element | null) {
    show(!over?.closest(NATIVE));
    const next = over?.closest(CLICKABLE) ?? null;
    if (next && next !== target) quarter = Math.round(turn.x / QUARTER);
    target = next;
    wake();
  }

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') { show(false); return; }
    at.x = e.clientX; at.y = e.clientY;
    look(e.target as Element | null);
  }, { passive: true });
  addEventListener('scroll', () => { if (at.shown) look(document.elementFromPoint(at.x, at.y)); }, { passive: true, capture: true });
  addEventListener('pointerdown', (e) => { if (at.shown && e.pointerType === 'mouse') { at.down = true; spark(e.clientX, e.clientY); wake(); } }, { passive: true });
  addEventListener('pointerup', () => { at.down = false; wake(); }, { passive: true });
  root.addEventListener('pointerleave', () => show(false));
  addEventListener('blur', () => show(false));

  function spark(x: number, y: number) {
    const burst = document.createElement('span');
    burst.className = 'aim__spark';
    burst.style.translate = `${x}px ${y}px`;
    burst.innerHTML = Array.from({ length: 8 }, (_, i) => `<i style="rotate:${i * 45}deg"></i>`).join('');
    el.append(burst);
    setTimeout(() => burst.remove(), 500);
  }
}
