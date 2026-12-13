import { createDrawable, createMotionPath, createTimeline, stagger, utils } from 'animejs';
import { drawFrame, loadFrames, poseAt, type Key } from './kg';
import { $, arrived, clamp, onScreen, still, whileVisible } from './motion';
import type { Show } from './pollen';

/* --- the scene: KG waits under the headline, then drives as you scroll ------ */
const KEYS: Key[] = [
  { at: 0, x: 0, y: 0.31, s: 0.92, frame: 65 },
  { at: 0.15, x: 1, y: 0.02, s: 1, frame: 51 }, { at: 0.32, x: 1, y: 0.02, s: 1, frame: 51 },
  { at: 0.37, x: 0.5, y: 0.02, s: 1, frame: 46 }, { at: 0.46, x: -1, y: 0.02, s: 1, frame: 69 }, { at: 0.62, x: -1, y: 0.02, s: 1, frame: 69 },
  { at: 0.67, x: -0.5, y: 0.02, s: 1, frame: 74 }, { at: 0.78, x: 1, y: 0.02, s: 1, frame: 110 }, { at: 1, x: 1, y: 0.02, s: 1, frame: 112 },
];
const SPANS = [[0.12, 0.37], [0.43, 0.67], [0.74, 1.06]];
const COPY_GONE = 0.09;

function runScene(scene: HTMLElement) {
  const canvas = scene.querySelector('canvas')!, bot = canvas.parentElement!;
  const copy = scene.querySelector<HTMLElement>('.hero')!;
  const says = [...scene.querySelectorAll<HTMLElement>('.say')].map((el) => ({ el, letters: [...el.querySelectorAll<HTMLElement>('i')] }));
  const tiles = [...scene.querySelectorAll<HTMLElement>('.tile')];
  let began = Infinity, last = performance.now(), show: Show | undefined;
  arrived.then(async () => {
    began = performance.now();
    // Needs WebGL. Without it KG still drives, just with nothing to throw.
    try { show = (await import('./pollen')).playSeason(scene.querySelector('.scene__stage')!, bot); } catch (e) { console.warn('pollen:', e); }
  });
  scene.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a, button, input, form')) return;
    const r = scene.querySelector('.scene__stage')!.getBoundingClientRect();
    show?.shootAt(e.clientX - r.left, e.clientY - r.top);
  });
  // KG parks just under the headline block, or on the bottom edge if there is room to spare.
  let keys = KEYS, narrow = false;
  const park = () => {
    narrow = innerWidth <= 832;
    const s = narrow ? 1.08 : KEYS[0].s, h = bot.offsetHeight * s, rest = bot.offsetTop;
    const centre = Math.max(copy.offsetTop + copy.offsetHeight + h * 0.48, innerHeight * 0.98 - h / 2);
    keys = [{ ...KEYS[0], s, y: (centre - rest) / innerHeight }, ...KEYS.slice(1)];
  };
  park();
  new ResizeObserver(park).observe(copy);
  addEventListener('resize', park);
  let p = -1, aim = 0, turn = 0;
  scene.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') aim = (e.clientX / innerWidth - 0.5) * 12; });

  whileVisible(scene, () => {
    const now = performance.now(), r = scene.getBoundingClientRect();
    const goal = clamp(-r.top / (r.height - innerHeight));
    p = p < 0 ? goal : p + (goal - p) * 0.14;
    turn += (aim * (1 - clamp(p / 0.15)) - turn) * 0.07;

    const t = clamp((now - began - 250) / 1900), away = (1 - t) ** 4;
    const pose = poseAt(keys, p);
    if (drawFrame(canvas, pose.frame + turn + away * 12)) scene.dataset.drawn = '';
    bot.style.setProperty('--x', (pose.x - away * 3.4 * (1 - p)).toFixed(4));
    bot.style.setProperty('--y', pose.y.toFixed(4));
    bot.style.setProperty('--s', pose.s.toFixed(4));

    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (show && t > 0.9) bot.style.setProperty('--kick', show.tick(p, { ...pose, frame: pose.frame + turn }, dt).toFixed(3));

    const gone = clamp(p / COPY_GONE);
    copy.style.opacity = String(1 - gone);
    copy.style.transform = `translateY(${-gone * 18}vh)`;
    copy.toggleAttribute('inert', gone > 0.6);

    // The plates circle the headline, and fly outwards as it leaves.
    const out = clamp(p / 0.16), lap = now / 42000;
    tiles.forEach((tile, i) => {
      const a = (i / tiles.length + lap) * Math.PI * 2, ring = i % 2;
      const x = Math.cos(a) * (37 + ring * 9 + out * 40), y = Math.sin(a) * (33 + ring * 11 + out * 40) * (narrow ? 0.45 : 1);
      tile.style.transform = `translate(-50%, -50%) translate(${x}vw, ${y}vh) rotate(${a * 60 + i * 40}deg)`;
      tile.style.opacity = String((1 - out) * 0.8 * clamp(Math.abs(Math.cos(a)) * 2 - 0.5));
    });

    says.forEach(({ el, letters }, n) => {
      const [from, to] = SPANS[n], into = (p - from) / 0.09, left = (p - to + 0.05) / 0.05;
      el.style.opacity = String(clamp(into * 4) * (1 - clamp(left)));
      el.style.visibility = into <= 0 || left >= 1 ? 'hidden' : 'visible';
      letters.forEach((l, i) => l.style.setProperty('--t', clamp(into * (letters.length + 7) / 7 - i / 7).toFixed(3)));
    });
  });
}
const scene = $<HTMLElement>('.scene');
if (scene && !still) { loadFrames(innerWidth < 700 ? 2 : 1); scene.dataset.live = ''; runScene(scene); }

/* --- planner: the route draws itself, then the robot drives it -------------- */
const field = $('.route__field');
if (field && !still) {
  utils.set('.pf-bot', { opacity: 0 });
  const tl = createTimeline({ loop: true, autoplay: false, defaults: { ease: 'inOut(2)' } })
    .add(createDrawable('.pf-path'), { draw: ['0 0', '0 1'], duration: 1100, ease: 'out(2)' }, 0)
    .add('.pf-pt circle', { opacity: [0, 1], delay: stagger(120), duration: 300 }, 100)
    .add('.pf-bot', { opacity: [0, 1], duration: 240 }, 1000)
    .add('.pf-bot', { ...createMotionPath('.pf-path'), duration: 3400 }, 1000)
    .add('.pf-bot', { opacity: [1, 0], duration: 400 }, 5200)
    .add(createDrawable('.pf-path'), { draw: ['1 1'], duration: 500, ease: 'in(2)' }, 5300);
  onScreen(field, (inView) => { if (inView) tl.play(); else tl.pause(); }, 0.2);
}

/* --- the row of sources: scrolling pushes it along ---------------------------- */
const belt = $('.belt');
if (belt && !still) {
  let was = scrollY, rate = 1;
  whileVisible(belt, () => {
    const push = Math.min(6, Math.abs(scrollY - was) / 8);
    was = scrollY;
    rate += (1 + push - rate) * 0.08;
    belt.getAnimations({ subtree: true }).forEach((a) => { a.playbackRate = rate; });
  });
}
