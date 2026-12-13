/** Small helpers shared by the page scripts. */
export const $ = <T extends Element>(s: string) => document.querySelector<T>(s);
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const onScreen = (el: Element, fn: (inView: boolean) => void, threshold = 0) =>
  new IntersectionObserver((es) => es.forEach((e) => fn(e.isIntersecting)), { threshold }).observe(el);

/** Runs `tick` every frame, but only while `el` is in view. */
export function whileVisible(el: Element, tick: () => void) {
  let id = 0;
  const loop = () => { tick(); id = requestAnimationFrame(loop); };
  onScreen(el, (inView) => { cancelAnimationFrame(id); if (inView) loop(); });
}

/** Resolves when the loading screen (if there is one this time) starts to open. */
export const arrived = new Promise<void>((go) => {
  if (document.documentElement.dataset.loading === '') addEventListener('arrived', () => go(), { once: true });
  else go();
});
