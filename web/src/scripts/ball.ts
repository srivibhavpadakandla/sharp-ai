/* This season's game pieces: hollow plastic balls full of holes. Pollen is the small yellow one,
   nectar the larger blue one. Shared by the loader and by KG on the home page. Lit in the shader,
   so a scene needs no lights. */
import { Color, DoubleSide, InstancedMesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';

/** Display colours, used as they are: the shader does no colour conversion. */
export const POLLEN = new Color().setRGB(0.98, 0.76, 0.16);
export const NECTAR = new Color().setRGB(0.2, 0.46, 0.95);

const HOLES = 26;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const holes = Array.from({ length: HOLES }, (_, i) => {
  const y = 1 - (2 * i + 1) / HOLES, r = Math.sqrt(1 - y * y);
  return new Vector3(Math.cos(i * GOLDEN) * r, y, Math.sin(i * GOLDEN) * r);
});

export const LIGHT = /* glsl */`
vec3 lit(vec3 base, vec3 n, vec3 v, float gloss) {
  vec3 key = normalize(vec3(-.45, .8, .55));
  float d = max(dot(n, key) * .62 + .38, 0.);
  float spec = pow(max(dot(reflect(-key, n), v), 0.), 42.) * gloss;
  float rim = pow(1. - max(dot(n, v), 0.), 3.);
  return base * (.4 + .72 * d) + spec + rim * vec3(.2, .34, .36) * .6;
}`;

/** `count` balls of radius 1, placed with setMatrixAt and coloured with setColorAt. */
export function makeBalls(count: number): InstancedMesh {
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { uHoles: { value: holes } },
    vertexShader: /* glsl */`
      varying vec3 vP, vN, vV, vC;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.);
        vP = position; vC = instanceColor;
        vN = mat3(modelMatrix) * mat3(instanceMatrix) * position;
        vV = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uHoles[${HOLES}];
      varying vec3 vP, vN, vV, vC;
      ${LIGHT}
      void main() {
        vec3 p = normalize(vP);
        float near = 0.;
        for (int i = 0; i < ${HOLES}; i++) near = max(near, dot(p, uHoles[i]));
        float hole = acos(min(near, 1.));
        if (hole < .185) discard;
        vec3 n = normalize(vN), v = normalize(vV);
        float lip = smoothstep(.185, .235, hole);
        vec3 col = gl_FrontFacing ? lit(vC, n, v, .55) * mix(.72, 1., lip) : vC * vC * .42;
        gl_FragColor = vec4(min(col, 1.), 1.);
      }`,
  });
  const mesh = new InstancedMesh(new SphereGeometry(1, 40, 28), material, count);
  mesh.frustumCulled = false;
  for (let i = 0; i < count; i++) mesh.setColorAt(i, POLLEN);
  return mesh;
}
