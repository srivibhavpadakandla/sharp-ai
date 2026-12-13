/* KG plays the season on the home page. While it drives it takes in pollen from the floor and shoots
   on the move; where it stops it launches three into a cell, which tips when it is full and lets a nectar go.
   Drawn over KG's rendered frames with the camera those frames were rendered with, so a ball leaves
   from where the launcher really is. */
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera,
  Quaternion, Scene, ShaderMaterial, TorusGeometry, Vector3, WebGLRenderer,
} from 'three';
import { LIGHT, makeBalls, NECTAR, POLLEN } from './ball';
import type { Pose } from './kg';
import { flight, launch, type Vec } from './physics';

/* The render camera, in metres from the middle of KG: y up, z towards you. */
const DIST = 3.15, TILT = 13 * Math.PI / 180, VIEW = 0.2077, ASPECT = 5 / 4;
const LAUNCHER = new Vector3(0.107, 0.15, -0.07), INTAKE = new Vector3(0, -0.1, 0.2);
const R = 0.038, R_NECTAR = 0.052, FLOOR = -0.177 + R;
const G = 1.7, AIR = 0.88, LOAD = 3;
const CELL_R = 0.122;
const SLOTS = [[-0.041, -0.05, 0.02], [0.041, -0.05, 0.015], [0, -0.05, -0.045]].map(([x, y, z]) => new Vector3(x, y, z));
const GAP = 0.5, RELOAD = 2.2, LOB_EVERY = 2.8, DRIVE_EVERY = 0.38, TIP_S = 1.9;
/** How fast KG has to go, in its own steps a second, to count as driving. */
const DRIVING = 0.12;
/** Scroll ranges in which KG is parked and shooting, and where the cell hangs (share of the stage). */
const STOPS = [{ from: 0.16, to: 0.345, x: 0.25 }, { from: 0.465, to: 0.645, x: 0.75 }, { from: 0.785, to: 1.01, x: 0.25 }];
/** Scroll ranges in which pollen lies on the floor, and where, in KG's own steps across the page. */
const DRIVES = [{ from: 0.3, to: 0.485, at: [0.6, 0.25, -0.1, -0.45, -0.75] }, { from: 0.63, to: 0.8, at: [-0.5, -0.15, 0.2, 0.55, 0.85] }];
const UP = new Vector3(0, 1, 0), BACK = new Vector3(0, Math.sin(TILT), Math.cos(TILT)), CAM_UP = new Vector3(0, Math.cos(TILT), -Math.sin(TILT));
const FACING = new Vector3(0, 0, 1);

type Mode = 'off' | 'air' | 'cell' | 'fall' | 'floor' | 'in';
interface Ball { mode: Mode; t: number; from: Vec; v: Vec; at: Vector3; turn: Quaternion; axis: Vector3; speed: number; r: number; size: number; slot: number; end: number; place: number }

const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const vec = (v: Vector3): Vec => [v.x, v.y, v.z];

export interface Show { tick(p: number, pose: Pose, dt: number): number; shootAt(x: number, y: number): void }

export function playSeason(stage: HTMLElement, bot: HTMLElement): Show {
  const canvas = document.createElement('canvas');
  canvas.className = 'pollen';
  canvas.setAttribute('aria-hidden', 'true');
  bot.after(canvas);
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  const scene = new Scene();
  const camera = new PerspectiveCamera(2 * Math.atan(VIEW / 2 / ASPECT) * 180 / Math.PI, ASPECT, 0.1, 8);
  camera.position.copy(BACK).multiplyScalar(DIST);
  camera.lookAt(0, 0, 0);

  let w = 1, h = 1, step = 1, metre = 1, narrow = false;
  const fit = () => {
    w = stage.clientWidth; h = stage.clientHeight; narrow = innerWidth <= 832;
    const bw = bot.offsetWidth, bh = bot.offsetHeight;
    step = parseFloat(getComputedStyle(bot).getPropertyValue('--step')) / 100 * innerWidth;
    metre = bw / (VIEW * DIST);
    const drop = parseFloat(getComputedStyle(bot).marginTop) || 0;
    camera.setViewOffset(bw, bh, bw / 2 - w / 2, bh / 2 - h / 2 - drop, w, h);
    renderer.setSize(w, h, false);
  };
  fit();
  new ResizeObserver(fit).observe(stage);

  /* KG is a picture, so a plain copy of its shape hides the balls that go behind it. */
  const ghost = new Group(), hidden = new MeshBasicMaterial({ colorWrite: false });
  const block = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const m = new Mesh(new BoxGeometry(x1 - x0, y1 - y0, z1 - z0), hidden);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.renderOrder = -1;
    ghost.add(m);
  };
  block(-0.2, 0.2, -0.17, 0.0, -0.17, 0.16); block(-0.2, 0.02, 0, 0.1, -0.17, 0.03);
  block(0.018, 0.03, 0, 0.165, -0.18, 0.02); block(0.185, 0.2, 0, 0.165, -0.18, 0.02); block(0.02, 0.19, 0, 0.165, -0.19, -0.17);
  scene.add(ghost);

  const balls = makeBalls(18);
  const pool: Ball[] = Array.from({ length: 18 }, () => ({ mode: 'off', t: 0, from: [0, 0, 0], v: [0, 0, 0], at: new Vector3(), turn: new Quaternion().random(), axis: new Vector3().randomDirection(), speed: 5, r: R, size: 0, slot: 0, end: 0, place: 0 }));
  scene.add(balls);
  const cell = makeCell();
  scene.add(cell);

  let pose: Pose = { x: 0, y: 0, s: 1, frame: 0 }, kick = 0, wait = 0.8, shots = 0, seat = 0, settle = 0, tip = -1, shown = 0, bob = 0, bobV = 0, stop = STOPS[0], drive = -1, blank = false, parked = false, speed = 0;
  const turnOf = (frame: number) => frame * 6 * Math.PI / 180;

  /** A point on KG, moved to where KG is on the page. */
  const onKg = (local: Vector3) => {
    const v = local.clone().multiplyScalar(pose.s).applyAxisAngle(UP, turnOf(pose.frame));
    const k = (DIST - v.dot(BACK)) / DIST / metre;
    v.x += pose.x * step * k;
    return v.addScaledVector(CAM_UP, -pose.y * h * k);
  };
  /** The point `depth` metres from the camera that shows at x, y pixels on the stage. */
  const onStage = (x: number, y: number, depth: number) => {
    const k = depth / DIST / metre;
    return new Vector3((x - w / 2) * k, 0, 0).addScaledVector(CAM_UP, (h / 2 - y) * k).addScaledVector(BACK, DIST - depth);
  };
  const free = () => pool.find((b) => b.mode === 'off');
  const paint = (b: Ball, c: Color) => { balls.setColorAt(pool.indexOf(b), c); balls.instanceColor!.needsUpdate = true; };

  function fire(to: Vector3, time: number, slot = -1): boolean {
    const b = free();
    if (!b) return false;
    const from = onKg(LAUNCHER);
    Object.assign(b, { mode: 'air', t: 0, from: vec(from), v: launch(vec(from), vec(to), time, G), r: R, size: 1, slot, end: slot < 0 ? 2.4 : time, speed: 9 });
    b.axis.randomDirection();
    paint(b, POLLEN);
    kick = 1;
    return true;
  }
  function lob() {
    const ahead = FACING.clone().applyAxisAngle(UP, turnOf(pose.frame) + (Math.random() - 0.5) * 0.7);
    fire(onKg(LAUNCHER).addScaledVector(ahead, 1.5).add(new Vector3(0, -0.45, 0)), 1.35);
  }

  function moveCell(p: number, dt: number) {
    const here = narrow ? undefined : STOPS.find((s) => p >= s.from && p <= s.to);
    if (here && here !== stop && shown < 0.02) { stop = here; clearCell(); }
    if (here && !parked) wait = 0.1; // the first shot goes as soon as the cell is down
    parked = !!here;
    const on = here === stop;
    shown += ((on ? 1 : 0) - shown) * (1 - Math.exp(-dt * (on ? 5 : 9)));
    if (!on && shown < 0.02) clearCell();
    bobV += (-bob * 120 - bobV * 9) * dt; bob += bobV * dt;
    cell.visible = shown > 0.02;
    cell.position.copy(onStage(stop.x * w, h * 0.215 - (1 - shown) * h * 0.5, DIST - 0.22)).add(new Vector3(0, bob, 0));
    let lean = 0;
    if (tip >= 0) {
      tip += dt;
      lean = ease(tip / 0.6) - ease((tip - 1.15) / 0.7);
      if (tip > 0.42 && seat) spill();
      if (tip > TIP_S) { tip = -1; wait = RELOAD; }
    }
    const side = stop.x < 0.5 ? 1 : -1;
    cell.rotation.set(0.1, 0.35 * side, lean * 2.1 * side);
    cell.updateMatrixWorld();
    return on && shown > 0.9;
  }
  function clearCell() { seat = 0; shots = 0; tip = -1; pool.forEach((b) => { if (b.mode === 'cell') b.mode = 'off'; }); }
  function spill() {
    seat = 0; shots = 0;
    const out = stop.x < 0.5 ? -1 : 1;
    const go = (b: Ball, push: number) => Object.assign(b, { mode: 'fall', t: 0, from: vec(b.at), v: [out * push, 0.1, 0.12], end: 2.2, speed: 6 });
    pool.filter((b) => b.mode === 'cell').forEach((b, i) => go(b, 0.26 + i * 0.09));
    const n = free();
    if (n) { n.at.copy(cell.position); n.r = R_NECTAR; n.size = 1; paint(n, NECTAR); go(n, 0.42); }
  }

  function layFloor(p: number) {
    const now = DRIVES.findIndex((d) => p >= d.from && p <= d.to);
    if (now === drive) return;
    drive = now;
    pool.forEach((b) => { if (b.mode === 'floor') b.mode = 'off'; });
    if (now < 0 || narrow) return; // on a phone KG covers the whole floor
    DRIVES[now].at.forEach((x) => { const b = free(); if (b) { Object.assign(b, { mode: 'floor', t: 0, r: R, size: 0, place: x, slot: -1, speed: 0 }); paint(b, POLLEN); } });
  }
  const gone = (b: Ball) => { b.mode = 'off'; b.size = 0; };

  function move(b: Ball, dt: number) {
    b.t += dt;
    if (b.mode === 'air' || b.mode === 'fall') {
      b.at.set(...flight(b.from, b.v, b.t, G));
      if (b.t < b.end) return;
      if (b.slot >= 0 && b.mode === 'air' && tip < 0 && shown > 0.5) { b.mode = 'cell'; b.t = 0; b.from = vec(b.at); seat++; bobV -= 0.5; if (seat === LOAD) settle = 0.35; } else gone(b);
    } else if (b.mode === 'cell') {
      const k = ease(b.t / 0.16), rest = SLOTS[b.slot].clone().applyMatrix4(cell.matrixWorld);
      b.at.set(...b.from).lerp(rest, k); b.speed *= 0.9;
    } else if (b.mode === 'floor') {
      b.size = Math.min(1, b.size + dt * 5);
      const k = (DIST - 0.3) / DIST / metre;
      b.at.set(b.place * step * k, FLOOR, 0.27).addScaledVector(CAM_UP, -0.02 * h * k);
      const mouth = onKg(INTAKE);
      if (Math.abs(mouth.x - b.at.x) < 0.1 || Math.abs(pose.x - b.place) < 0.06) { b.mode = 'in'; b.t = 0; b.from = vec(b.at); b.speed = 12; }
    } else if (b.mode === 'in') {
      const k = b.t / 0.34, mouth = onKg(INTAKE);
      b.at.set(...b.from).lerp(mouth, ease(k)).y += Math.max(0, k - 0.5) * 0.12;
      b.size = 1 - ease((k - 0.6) / 0.4);
      if (k >= 1) gone(b);
    }
  }

  const m = new Matrix4(), q = new Quaternion(), size = new Vector3();
  return {
    shootAt(x, y) { fire(onStage(x, y, DIST - 0.5), 0.8); },
    /** Returns how hard KG is being pushed back by a shot, 0 to 1. */
    tick(p, next, dt) {
      speed += (Math.abs(next.x - pose.x) / Math.max(dt, 0.001) - speed) * (1 - Math.exp(-dt * 10));
      pose = next;
      kick *= Math.exp(-dt * 11);
      layFloor(p);
      const ready = moveCell(p, dt);
      wait -= dt;
      if (wait <= 0) {
        if (speed > DRIVING) { lob(); wait = DRIVE_EVERY; }
        else if (ready && tip < 0 && shots < LOAD) { if (fire(cell.position, AIR, shots)) shots++; wait = shots < LOAD ? GAP : RELOAD; }
        else if (p < 0.07) { lob(); wait = LOB_EVERY; }
      }
      if (settle > 0 && (settle -= dt) <= 0 && seat === LOAD) tip = 0;
      let busy = cell.visible;
      pool.forEach((b, i) => {
        if (b.mode !== 'off') { move(b, dt); b.turn.premultiply(q.setFromAxisAngle(b.axis, b.speed * dt)); busy = true; }
        balls.setMatrixAt(i, m.compose(b.at, b.turn, size.setScalar(b.mode === 'off' ? 0 : b.r * b.size)));
      });
      balls.instanceMatrix.needsUpdate = true;
      if (busy || !blank) {
        ghost.position.set(0, 0, 0).addScaledVector(CAM_UP, -pose.y * h / metre).x += pose.x * step / metre;
        ghost.rotation.y = turnOf(pose.frame); ghost.scale.setScalar(pose.s);
        renderer.render(scene, camera);
      }
      blank = !busy;
      return kick;
    },
  };
}

/** One cell of the hive: a six-sided tube frame narrowing to a smaller one. */
function makeCell(): Group {
  const group = new Group();
  const skin = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; ${LIGHT}
      void main() { vec3 v = normalize(cameraPosition - vW), n = normalize(cross(dFdx(vW), dFdy(vW)));
        gl_FragColor = vec4(min(lit(vec3(.24, .52, .95), n, v, .4), 1.), 1.); }`,
  });
  const add = (g: BufferGeometry) => { const mesh = new Mesh(g, skin); group.add(mesh); return mesh; };
  const ring = (r: number, y: number, tube: number) => { const o = add(new TorusGeometry(r, tube, 10, 6)); o.rotation.x = Math.PI / 2; o.position.y = y; };
  const LOW = 0.62, DEPTH = 0.1;
  ring(CELL_R, 0, 0.0065); ring(CELL_R * LOW, -DEPTH, 0.0045);
  const rod = (a: Vector3, b: Vector3, r: number) => {
    const o = add(new CylinderGeometry(r, r, a.distanceTo(b), 8));
    o.position.copy(a).lerp(b, 0.5);
    o.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  };
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3, dir = new Vector3(Math.cos(a), 0, Math.sin(a));
    rod(dir.clone().multiplyScalar(CELL_R), dir.clone().multiplyScalar(CELL_R * LOW).setY(-DEPTH), 0.0035);
    if (i < 3) rod(dir.clone().multiplyScalar(CELL_R * LOW).setY(-DEPTH), dir.clone().multiplyScalar(-CELL_R * LOW).setY(-DEPTH), 0.0022);
  }
  return group;
}
