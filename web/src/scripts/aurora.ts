/* The moving light behind every page: two bands in the logo's blue and green.
   The shader is React Bits' Soft Aurora, cut down to what this site uses and drawn small,
   since it is blurry anyway. If WebGL2 is missing the static wash in global.css stays. */
import { $, still } from './motion';

const SCALE = 0.25, FRAME_MS = 1000 / 30, SPEED = 0.035;
const VERTEX = `#version 300 es
const vec2 c[3] = vec2[3](vec2(-1., -1.), vec2(3., -1.), vec2(-1., 3.));
void main() { gl_Position = vec4(c[gl_VertexID], 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uSize, uShift;
uniform float uTime, uLight;
out vec4 outColor;
vec3 grad(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 234.6)), dot(p, vec3(269.5, 183.3, 198.3)), dot(p, vec3(169.5, 283.3, 156.9)));
  vec3 h = fract(sin(p) * 43758.5453123);
  float phi = acos(2. * h.x - 1.), th = 6.28318 * h.y;
  return vec3(cos(th) * sin(phi), sin(th) * cos(phi), cos(phi));
}
float noise(vec3 p) {
  vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6. - 15.) + 10.);
  #define G(x, y, z) dot(grad(i + vec3(x, y, z)), f - vec3(x, y, z))
  return mix(mix(mix(G(0., 0., 0.), G(1., 0., 0.), u.x), mix(G(0., 1., 0.), G(1., 1., 0.), u.x), u.y),
             mix(mix(G(0., 0., 1.), G(1., 0., 1.), u.x), mix(G(0., 1., 1.), G(1., 1., 1.), u.x), u.y), u.z);
}
float band(vec2 p, float t, float at) {
  float n = noise(vec3(p * 2.1, t)) + 0.2 * noise(vec3(p * 4.2, t));
  return exp(1. - 1.1 * abs(n * 1.5 + (p.y - at) * 5.5));
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize.y + uShift;
  float blue = band(p, uTime, .92), green = band(p + vec2(3.7, 0.), uTime + 9., .78);
  vec3 col = blue * vec3(.29, .62, .93) + green * vec3(.43, .86, .6);
  float a = clamp(max(blue, green) * .115, 0., .36) * smoothstep(.28, .92, gl_FragCoord.y / uSize.y) * mix(1., .75, uLight);
  float grain = (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5) / 90.;
  outColor = vec4(clamp(col / max(blue + green, 1e-3) * a + grain * step(.001, a), 0., a), a);
}`;

const canvas = $<HTMLCanvasElement>('.aurora');
const gl = canvas?.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
if (canvas && gl) start(canvas, gl);

function start(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn('aurora:', gl.getProgramInfoLog(program)); return; }
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  const u = (name: string) => gl.getUniformLocation(program, name);
  const size = u('uSize'), shift = u('uShift'), time = u('uTime'), light = u('uLight');

  let id = 0, last = 0, t = 20, aimX = 0, x = 0, lost = false;
  const draw = () => {
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform2f(shift, x * 0.12, scrollY / innerHeight * 0.05);
    gl.uniform1f(time, t);
    gl.uniform1f(light, document.documentElement.dataset.theme === 'light' ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const loop = (now: number) => {
    id = requestAnimationFrame(loop);
    if (now - last < FRAME_MS) return;
    t += Math.min(now - last, 100) / 1000 * SPEED;
    last = now;
    x += (aimX - x) * 0.05;
    draw();
  };
  const run = () => { cancelAnimationFrame(id); if (!document.hidden && !lost && !still) id = requestAnimationFrame(loop); };
  const fit = () => {
    canvas.width = Math.max(1, Math.round(innerWidth * SCALE));
    canvas.height = Math.max(1, Math.round(innerHeight * SCALE));
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw();
  };
  fit();
  canvas.dataset.on = '';
  document.documentElement.dataset.aurora = '';
  run();
  addEventListener('resize', fit);
  addEventListener('themechange', draw);
  addEventListener('pointermove', (e) => { aimX = e.clientX / innerWidth - 0.5; }, { passive: true });
  document.addEventListener('visibilitychange', run);
  canvas.addEventListener('webglcontextlost', () => { lost = true; run(); delete canvas.dataset.on; delete document.documentElement.dataset.aurora; });
}
