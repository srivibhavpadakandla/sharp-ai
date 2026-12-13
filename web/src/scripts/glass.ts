/* Liquid glass: panes that really bend what passes behind them, with the colours splitting
   slightly at the rim. After React Bits' Glass Surface. Only Chromium can run an SVG filter on a
   backdrop; elsewhere nothing here runs and glass.css keeps the plain blur. */
import { $, still } from './motion';
import { lensMap } from './physics';

const PANES = '.nav, .hero__badge, .ask';
const BEND = 46, SPLIT = 2, RIM = 13;
const NS = 'http://www.w3.org/2000/svg';
/** Keeps one colour channel, so each can be bent by a different amount. */
const CHANNELS = [['r', '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['g', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'], ['b', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']];
const chromium = /Chrome\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#lens)');

if (chromium && !matchMedia('(prefers-reduced-transparency: reduce)').matches) {
  document.querySelectorAll<HTMLElement>(PANES).forEach((pane, n) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'lens');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `<filter id="lens-${n}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feImage x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map"/>
      ${CHANNELS.map(([c, values], i) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${BEND - i * SPLIT}" xChannelSelector="R" yChannelSelector="G"/><feColorMatrix values="${values}" result="${c}"/>`).join('')}
      <feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/></filter>`;
    document.body.append(svg);
    const image = svg.querySelector('feImage')!;
    let wait = 0;
    const fit = () => {
      const { offsetWidth: w, offsetHeight: h } = pane;
      if (w && h) image.setAttribute('href', lensMap(w, h, parseFloat(getComputedStyle(pane).borderTopLeftRadius) || 0, RIM));
    };
    fit();
    pane.style.setProperty('--lens', `url(#lens-${n})`);
    new ResizeObserver(() => { clearTimeout(wait); wait = window.setTimeout(fit, 120); }).observe(pane);
  });
  document.documentElement.dataset.lens = '';
}

/* --- the rim nearest the pointer lights up (after React Bits' Border Glow) -------------- */
const LIT = '.glass, .soft-card, .demo, .spotlight-card, .composer__field';
const REACH = 160;
if (matchMedia('(hover: hover)').matches) {
  let x = 0, y = 0, id = 0;
  const light = () => {
    id = 0;
    const panes = [...document.querySelectorAll<HTMLElement>(LIT)];
    const boxes = panes.map((p) => p.getBoundingClientRect());
    panes.forEach((p, i) => {
      const b = boxes[i];
      const near = x > b.left - REACH && x < b.right + REACH && y > b.top - REACH && y < b.bottom + REACH;
      if (near) { p.style.setProperty('--sx', `${(x - b.left).toFixed(0)}px`); p.style.setProperty('--sy', `${(y - b.top).toFixed(0)}px`); }
      p.toggleAttribute('data-lit', near);
    });
  };
  addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; if (!id) id = requestAnimationFrame(light); }, { passive: true });
}

/* --- a drop of glass slides along the header to the link you are on ---------------------- */
const links = $<HTMLElement>('.nav__links');
if (links) {
  const home = links.querySelector<HTMLElement>('[aria-current]');
  const slide = (to: HTMLElement | null) => {
    links.toggleAttribute('data-drop', !!to);
    if (!to) return;
    links.style.setProperty('--hx', `${to.offsetLeft}px`);
    links.style.setProperty('--hw', `${to.offsetWidth}px`);
  };
  const follow = (e: Event) => slide((e.target as Element).closest('a') ?? home);
  links.addEventListener('pointerover', follow);
  links.addEventListener('focusin', follow);
  links.addEventListener('pointerleave', () => slide(home));
  links.addEventListener('focusout', () => slide(home));
  slide(home);
  document.fonts.ready.then(() => slide(home));
}

/* --- main buttons lean towards the pointer (after React Bits' Magnet) --------------------- */
if (!still && matchMedia('(hover: hover) and (pointer: fine)').matches) {
  document.querySelectorAll<HTMLElement>('.btn--primary, .ask button, .nav__round').forEach((b) => {
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      b.style.translate = `${((e.clientX - r.left - r.width / 2) * 0.14).toFixed(1)}px ${((e.clientY - r.top - r.height / 2) * 0.18).toFixed(1)}px`;
    });
    b.addEventListener('pointerleave', () => { b.style.translate = ''; });
  });
}
