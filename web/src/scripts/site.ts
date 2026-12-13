import './aurora';
import './cursor';
import './glass';
import { $, arrived, clamp, onScreen, still, whileVisible } from './motion';

if (document.documentElement.dataset.loading === '') import('./loader').catch((e) => { console.warn('loader:', e); delete document.documentElement.dataset.loading; dispatchEvent(new Event('arrived')); });

/* --- header: out of the way going down, back as soon as you scroll up ------ */
// The chat and the planner pin their toolbars under the header, so there it stays.
const pinned = 'bare' in document.documentElement.dataset;
let lastY = scrollY;
addEventListener('scroll', () => {
  const down = !pinned && scrollY > lastY && scrollY > innerHeight * 0.3;
  document.documentElement.toggleAttribute('data-scrolled', scrollY > 40);
  if (Math.abs(scrollY - lastY) > 6) { document.documentElement.toggleAttribute('data-nav-away', down); lastY = scrollY; }
}, { passive: true });

/* --- light and dark: the new theme opens out from the button ------------------ */
function setTheme(next: string) {
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch { /* private window: the choice just is not kept */ }
  window.dispatchEvent(new CustomEvent('themechange', { detail: next }));
}
$('#theme-toggle')?.addEventListener('click', (e) => {
  const root = document.documentElement, next = root.dataset.theme === 'light' ? 'dark' : 'light';
  if (still || !document.startViewTransition) { setTheme(next); return; }
  const r = (e.currentTarget as Element).getBoundingClientRect();
  root.style.setProperty('--tx', `${r.left + r.width / 2}px`);
  root.style.setProperty('--ty', `${r.top + r.height / 2}px`);
  root.dataset.theming = '';
  document.startViewTransition(() => setTheme(next)).finished.finally(() => { delete root.dataset.theming; });
});

const menu = $<HTMLDetailsElement>('.nav__menu');
addEventListener('pointerdown', (e) => { if (menu?.open && !menu.contains(e.target as Node)) menu.open = false; });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu?.open) { menu.open = false; menu.querySelector('summary')?.focus(); } });

/* --- headings colour in once, as they arrive -------------------------------- */
document.querySelectorAll('[data-sweep], [data-roll]').forEach((h) => {
  if (still) return;
  h.classList.add('is-waiting');
  onScreen(h, (inView) => { if (inView) h.classList.replace('is-waiting', 'is-in'); }, 0.6);
});

/* --- KG on an inner page: drives in, then turns to face the pointer ------------ */
const kg = $<HTMLElement>('[data-kg]');
if (kg && !still) {
  const canvas = kg.querySelector('canvas')!;
  const { drawFrame, loadFrames } = await import('./kg');
  loadFrames(2);
  await arrived;
  const began = performance.now();
  let aim = 0, turn = 0;
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') aim = (e.clientX / innerWidth - 0.5) * 16; });
  whileVisible(kg, () => {
    const away = (1 - clamp((performance.now() - began) / 1700)) ** 4;
    turn += (aim - turn) * 0.07;
    kg.style.setProperty('--in', away.toFixed(4));
    if (drawFrame(canvas, 53 + turn - away * 8 + scrollY / 60)) kg.dataset.drawn = '';
  });
}
