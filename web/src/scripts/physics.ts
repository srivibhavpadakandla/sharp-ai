/** The maths behind the cursor and the glass. No DOM in here, so it can be tested. */
export interface Spring { x: number; v: number }

const STEP = 1 / 240;

/** Moves `s` towards `goal`. Small fixed steps: one big step on a slow frame makes a stiff spring explode. */
export function spring(s: Spring, goal: number, stiffness: number, damping: number, dt: number): Spring {
  const steps = Math.max(1, Math.ceil(dt / STEP)), h = dt / steps;
  let { x, v } = s;
  for (let i = 0; i < steps; i++) { v += (stiffness * (goal - x) - damping * v) * h; x += v * h; }
  return { x, v };
}

interface Box { left: number; top: number; right: number; bottom: number }

/** A link that wraps has one box per line: pick the line under the pointer, not the block around both. */
export const boxUnder = <T extends Box>(boxes: ArrayLike<T>, x: number, y: number): T | undefined =>
  Array.from(boxes).find((b) => x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2) ?? boxes[0];

/** How a pane bends what is behind it, drawn as an image: red pushes sideways, green pushes up
    and down, mid-grey leaves the middle alone. After React Bits' Glass Surface. */
export function lensMap(w: number, h: number, radius: number, rim: number): string {
  const r = Math.min(radius, h / 2, w / 2);
  const box = `width="${w}" height="${h}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${box} viewBox="0 0 ${w} ${h}"><defs>`
    + '<linearGradient id="x"><stop stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient>'
    + '<linearGradient id="y" x2="0" y2="1"><stop stop-color="#0f0"/><stop offset="1" stop-color="#000"/></linearGradient>'
    + `<filter id="b" filterUnits="userSpaceOnUse" x="0" y="0" ${box} color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${rim / 2}"/></filter></defs>`
    + `<rect ${box} fill="url(#x)"/><rect ${box} fill="url(#y)" style="mix-blend-mode:screen"/>`
    + `<rect x="${rim}" y="${rim}" width="${Math.max(0, w - 2 * rim)}" height="${Math.max(0, h - 2 * rim)}" rx="${Math.max(0, r - rim)}" fill="rgb(128,128,0)" filter="url(#b)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
