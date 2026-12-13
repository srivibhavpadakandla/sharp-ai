/* The loading screen: a honeycomb over the whole page with a ball of pollen turning in the middle.
   Cells light up outwards as things really load, then turn over and fall away from the centre to
   open the page, as KG's first ball is launched. */
import { Color, CylinderGeometry, InstancedMesh, Matrix4, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Vector3, WebGLRenderer } from 'three';
import { makeBalls } from './ball';
import { framesIn } from './kg';
import { honeycomb } from './physics';

const SHOWN_FOR = 1500, OPENS_IN = 1250, EYE = 10, FOV = 40;
const root = document.documentElement;
const box = document.querySelector<HTMLElement>('.loader')!;
const label = box.querySelector('span')!;

const finish = () => { delete root.dataset.loading; box.remove(); };
const open = () => { root.dataset.loading = 'out'; dispatchEvent(new Event('arrived')); };

/** What has really arrived: the fonts, the page, and on the home page KG's frames. */
function watchLoad(): () => number {
  let fonts = 0, page = document.readyState === 'complete' ? 1 : 0;
  document.fonts.ready.then(() => { fonts = 1; });
  addEventListener('load', () => { page = 1; });
  const hasKg = !!document.querySelector('.scene');
  return () => (hasKg ? fonts * 0.2 + page * 0.2 + framesIn() * 0.6 : fonts * 0.5 + page * 0.5);
}

function run() {
  const renderer = new WebGLRenderer({ canvas: box.querySelector('canvas')!, alpha: true, antialias: true });
  const scene = new Scene(), camera = new PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 40);
  camera.position.z = EYE;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(innerWidth, innerHeight, false);
  const tall = 2 * EYE * Math.tan(FOV * Math.PI / 360), wide = tall * camera.aspect;

  const r = Math.max(0.42, Math.min(0.6, wide / 14)), spots = honeycomb(wide * 1.1, tall * 1.1, r), far = Math.hypot(wide, tall) / 2;
  const paper = new Color().setStyle(getComputedStyle(root).getPropertyValue('--paper').trim(), '');
  const light = root.dataset.theme === 'light';
  const skin = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLoad: { value: 0 }, uOpen: { value: 0 }, uFar: { value: far }, uPaper: { value: paper }, uLight: { value: light ? 1 : 0 } },
    vertexShader: /* glsl */`
      uniform float uTime, uLoad, uOpen, uFar;
      varying vec3 vW, vN; varying vec2 vC, vAt; varying float vLit;
      void main() {
        vec3 c = instanceMatrix[3].xyz; vC = c.xy; vAt = position.xy;
        float d = length(c.xy) / uFar;
        // Lit up to the edge of what has loaded, with the ring just reached standing proud.
        vLit = smoothstep(uLoad * 1.15, uLoad * 1.15 - .3, d);
        float crest = exp(-pow((d - uLoad * 1.1) * 7., 2.)) * step(.001, uLoad);
        float z = crest * .34 + sin(uTime * 1.3 - d * 7.) * .05;
        float go = clamp(uOpen * 1.9 - d * .9, 0., 1.), e = go * go * (3. - 2. * go);
        vec2 out2 = length(c.xy) > .01 ? normalize(c.xy) : vec2(0., 1.);
        vec3 axis = vec3(-out2.y, out2.x, 0.);
        float a = e * 2.4, s = sin(a), k = cos(a);
        mat3 turn = mat3(k) + (1. - k) * outerProduct(axis, axis) + s * mat3(0., axis.z, -axis.y, -axis.z, 0., axis.x, axis.y, -axis.x, 0.);
        vec3 p = turn * (position * (1. - e)) + c;
        p.z += z * (1. - e) + e * 1.6; p.xy += out2 * e * .7;
        vN = turn * normal; vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uPaper; uniform float uLight, uFar;
      varying vec3 vW, vN; varying vec2 vC, vAt; varying float vLit;
      void main() {
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW), key = normalize(vec3(-.4, .7, .6));
        vec2 q = abs(vAt) / ${r.toFixed(4)};
        float edge = max(q.x * 1.1547, q.x * .57735 + q.y);
        float line = smoothstep(.93, .985, edge) * step(.5, abs(n.z));
        float t = clamp((vC.x / uFar + vC.y / uFar * .4) * .5 + .5, 0., 1.);
        vec3 brand = mix(mix(vec3(.29, .56, .89), vec3(.31, .76, .91), smoothstep(0., .45, t)), vec3(.43, .86, .6), smoothstep(.4, 1., t));
        float d = dot(n, key);
        vec3 col = uPaper * mix(1., .93 + .12 * d, uLight) + (1. - uLight) * vec3(.03, .04, .05) * max(d, 0.);
        col = mix(col, brand, vLit * mix(.13, .2, uLight) * (.5 + .5 * d));
        col += (brand - col) * line * mix(.1, .75, vLit) ;
        gl_FragColor = vec4(col, 1.);
      }`,
  });
  const prism = new CylinderGeometry(r, r, 0.5, 6);
  prism.rotateX(Math.PI / 2);
  const comb = new InstancedMesh(prism, skin, spots.length);
  const m = new Matrix4();
  spots.forEach(([x, y], i) => comb.setMatrixAt(i, m.makeTranslation(x, y, -0.25)));
  comb.frustumCulled = false;
  scene.add(comb);

  const ball = makeBalls(1), turn = new Quaternion(), spin = new Quaternion(), at = new Vector3(), size = new Vector3();
  const R = Math.min(tall, wide) * 0.115, axis = new Vector3(0.35, 1, 0.12).normalize();
  scene.add(ball);

  const loaded = watchLoad(), began = performance.now();
  let last = began, load = 0, opened = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000), age = now - began;
    last = now;
    const goal = Math.min(loaded(), age / SHOWN_FOR);
    load += (goal - load) * (1 - Math.exp(-dt * 10));
    if (goal === 1 && load > 0.985) load = 1;
    label.textContent = String(Math.round(load * 100));
    if (load === 1 && !opened && root.dataset.loading === '') { opened = now; open(); }
    if (root.dataset.loading === undefined) { finish(); renderer.dispose(); return; } // the 7 second limit let the page through

    const out = opened ? (now - opened) / OPENS_IN : 0;
    const u = skin.uniforms;
    u.uTime.value = age / 1000; u.uLoad.value = load; u.uOpen.value = out;
    const grow = 1 - (1 - Math.min(1, age / 600)) ** 4, up = out * out;
    spin.setFromAxisAngle(axis, dt * (1.6 + out * 14));
    turn.premultiply(spin);
    at.set(0, R * 0.35 + Math.sin(age / 520) * R * 0.1 + up * tall * 1.1, 1.1 + out * 2.2);
    ball.setMatrixAt(0, m.compose(at, turn, size.setScalar(R * grow)));
    ball.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
    box.dataset.drawn = '';
    if (out < 1) requestAnimationFrame(frame);
    else { finish(); renderer.dispose(); }
  };
  requestAnimationFrame(frame);
}

try { run(); } catch (e) { console.warn('loader:', e); open(); finish(); }
