/**
 * KG, drawn from 60 rendered frames of one full turn. Frame 0 faces you, and
 * each step turns it 6 degrees, so ~11 has the intake facing right and ~49 has
 * it facing left. Frames may run past 60 or below 0; they wrap.
 */
export const FRAMES = 60;
const src = (i: number) => `/kg/${String(i).padStart(3, '0')}.webp`;
const images: HTMLImageElement[] = [];

/** Coarse frames first, so a fast scroll has something near to show. */
export function loadFrames(step = 1): void {
  for (const stride of [10, 5, step]) {
    for (let i = 0; i < FRAMES; i += stride) {
      if (images[i]) continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = src(i);
      images[i] = img;
    }
  }
}

/** Share of the coarse frames that are in: enough to turn KG without gaps. */
export const framesIn = () => images.filter((img, i) => i % 5 === 0 && img?.complete).length / (FRAMES / 5);

const ready = (i: number) => images[i]?.complete && images[i].naturalWidth > 0;
const wrap = (f: number) => ((Math.round(f) % FRAMES) + FRAMES) % FRAMES;

/** Draws the loaded frame nearest to `frame`. False if none is in yet. */
export function drawFrame(canvas: HTMLCanvasElement, frame: number): boolean {
  const want = wrap(frame);
  for (let d = 0; d < FRAMES / 2; d++) {
    for (const i of [wrap(want + d), wrap(want - d)]) {
      if (!ready(i)) continue;
      if (canvas.dataset.frame === String(i)) return true;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(images[i], 0, 0, canvas.width, canvas.height);
      canvas.dataset.frame = String(i);
      return true;
    }
  }
  return false;
}

/** x is in steps of --step across the page, y in window heights, s a scale. */
export interface Pose { x: number; y: number; s: number; frame: number }
export interface Key extends Pose { at: number }

/** Where KG is, how big, and which way it faces, at scroll progress `p`. */
export function poseAt(keys: Key[], p: number): Pose {
  const next = keys.findIndex((k) => k.at >= p);
  if (next === 0) return keys[0];
  if (next === -1) return keys[keys.length - 1];
  const a = keys[next - 1], b = keys[next];
  const t = (p - a.at) / (b.at - a.at), e = t * t * (3 - 2 * t);
  const mix = (k: keyof Pose) => a[k] + (b[k] - a[k]) * e;
  return { x: mix('x'), y: mix('y'), s: mix('s'), frame: mix('frame') };
}
