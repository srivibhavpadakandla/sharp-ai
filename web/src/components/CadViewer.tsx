import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  DEFAULT_LIMIT, LIMIT_SOURCE, EXPANSION_SOURCE, checkSize, checkExpansion,
  type AxisCheck, type Limit,
} from '../lib/inspect';
import './cadviewer.css';

/**
 * A CAD viewer for the team's own exports.
 *
 * Deliberately not an embedded Onshape: Onshape is proprietary and supports
 * putting an app *inside* Onshape, not the reverse. What is ours to show is the
 * geometry, so a model is exported to glTF and viewed here under our own
 * branding. See docs/cad.md.
 *
 * Everything runs in the browser. A dropped file is never uploaded — there is
 * no storage to pay for and no way for a private design to leave the machine.
 */

interface ModelRef { name: string; file: string; note?: string }

const UNITS_PER_INCH = 0.0254;      // glTF is metres; FTC thinks in inches
const SAMPLE_LABEL = 'Sample chassis (placeholder, not your robot)';

export default function CadViewer() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<THREE.Scene | null>(null);
  const camera = useRef<THREE.PerspectiveCamera | null>(null);
  const controls = useRef<OrbitControls | null>(null);
  const current = useRef<THREE.Object3D | null>(null);
  const renderer = useRef<THREE.WebGLRenderer | null>(null);
  const cage = useRef<THREE.LineSegments | null>(null);
  const raw = useRef<THREE.Vector3 | null>(null);   // model size in inches

  const [models, setModels] = useState<ModelRef[]>([]);
  const [label, setLabel] = useState('Sample chassis');
  const [dims, setDims] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [limit, setLimit] = useState<Limit>(DEFAULT_LIMIT);
  // Which rule the loaded model is being judged against. A robot has two legal
  // sizes now that R105 has numbers, and the same mesh is compliant under one
  // and not the other, so the viewer has to ask which one it is looking at.
  const [phase, setPhase] = useState<'start' | 'expanded'>('start');
  const [checks, setChecks] = useState<AxisCheck[] | null>(null);
  const [zUp, setZUp] = useState(false);

  // ---- scene ---------------------------------------------------------------
  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const sc = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(42, 1, 0.01, 200);
    cam.position.set(0.9, 0.7, 1.1);
    // preserveDrawingBuffer so the view can be saved as a PNG for the
    // engineering notebook; without it toDataURL comes back blank.
    const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    gl.setPixelRatio(Math.min(devicePixelRatio, 2));
    gl.setClearColor(0x000000, 0);           // transparent: the glass is the backdrop
    gl.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(gl.domElement);

    // Three lights, not one: a single source makes every face the same value
    // and the geometry stops reading as solid.
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(2, 3, 2);
    sc.add(key);
    // Rim and fill take the brand's green and blue, so the model is lit by the
    // same light field as the glass around it.
    const rim = new THREE.DirectionalLight(0x6edb9a, 0.7);
    rim.position.set(-2, 1, -2);
    sc.add(rim);
    const fill = new THREE.DirectionalLight(0x4fc3e8, 0.35);
    fill.position.set(-2.5, 0.6, 2);
    sc.add(fill);

    // A 12ft field tile grid, so the model has a sense of scale.
    //
    // WebGL cannot read a CSS variable, so the scene is told about the theme
    // instead of being left as the one dark hole in a light page. The canvas
    // is transparent (alpha, no clear colour), so the glass panel behind it is
    // the background and the scene only has to supply the floor and the light.
    let grid: THREE.GridHelper | null = null;
    const paintGrid = () => {
      if (grid) { sc.remove(grid); grid.dispose(); }
      const light = document.documentElement.dataset.theme === 'light';
      grid = new THREE.GridHelper(3.6576, 12,
        light ? 0xa9b5c3 : 0x2c4256, light ? 0xd2dae3 : 0x172331);
      (grid.material as THREE.Material).transparent = true;
      (grid.material as THREE.Material).opacity = light ? 0.85 : 0.6;
      sc.add(grid);
      hemi.groundColor.set(light ? 0xdde3ea : 0x05070b);
    };
    const hemi = new THREE.HemisphereLight(0xdfeaff, 0x05070b, 1.5);
    sc.add(hemi);
    paintGrid();
    addEventListener('themechange', paintGrid);

    const orbit = new OrbitControls(cam, gl.domElement);
    orbit.enableDamping = true;
    orbit.dampingFactor = 0.08;
    orbit.maxPolarAngle = Math.PI * 0.495;   // never orbit under the floor

    scene.current = sc; camera.current = cam; controls.current = orbit; renderer.current = gl;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      cam.aspect = w / h; cam.updateProjectionMatrix();
      gl.setSize(w, h, false);
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(el);

    let raf = 0;
    const tick = () => { orbit.update(); gl.render(sc, cam); raf = requestAnimationFrame(tick); };
    tick();

    return () => {
      removeEventListener('themechange', paintGrid);
      cancelAnimationFrame(raf); ro.disconnect(); orbit.dispose();
      gl.dispose(); el.removeChild(gl.domElement);
    };
  }, []);

  // ---- placing a model -----------------------------------------------------
  const frame = useCallback((obj: THREE.Object3D, name: string) => {
    const sc = scene.current, cam = camera.current, orbit = controls.current;
    if (!sc || !cam || !orbit) return;

    if (current.current) {
      sc.remove(current.current);
      current.current.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
      });
    }

    // Sit it on the floor, centred, whatever units it arrived in.
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    obj.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
    sc.add(obj);
    current.current = obj;

    const reach = Math.max(size.x, size.y, size.z) || 1;
    cam.position.set(reach * 1.15, reach * 0.85, reach * 1.4);
    orbit.target.set(0, size.y / 2, 0);
    orbit.update();

    setLabel(name);
    const inches = new THREE.Vector3(size.x / UNITS_PER_INCH, size.y / UNITS_PER_INCH, size.z / UNITS_PER_INCH);
    raw.current = inches;
    setDims(`${inches.x.toFixed(1)} × ${inches.z.toFixed(1)} × ${inches.y.toFixed(1)} in`);
  }, []);

  // ---- the sizing cage -----------------------------------------------------
  //
  // Drawn as well as reported: a number tells you that you failed, the box
  // shows you which corner is sticking out.
  useEffect(() => {
    const sc = scene.current;
    if (!sc) return;
    if (cage.current) { sc.remove(cage.current); cage.current.geometry.dispose(); }
    const box = new THREE.BoxGeometry(
      limit.x * UNITS_PER_INCH, limit.y * UNITS_PER_INCH, limit.z * UNITS_PER_INCH,
    );
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color: 0x6edb9a, transparent: true, opacity: 0.5 }),
    );
    box.dispose();
    lines.position.y = (limit.y * UNITS_PER_INCH) / 2;
    sc.add(lines);
    cage.current = lines;
  }, [limit]);

  // Re-run whenever either side of the comparison changes.
  useEffect(() => {
    if (!raw.current) { setChecks(null); return; }
    setChecks(phase === 'start' ? checkSize(raw.current, limit) : checkExpansion(raw.current));
  }, [limit, dims, phase]);

  /** Onshape exports Z-up; three.js is Y-up, so a robot can arrive on its side. */
  const flipUp = useCallback(() => {
    const obj = current.current;
    if (!obj) return;
    const next = !zUp;
    obj.rotation.x = next ? -Math.PI / 2 : 0;
    setZUp(next);
    frame(obj, label);
  }, [zUp, label, frame]);

  /** A PNG of the current view, for the engineering notebook. */
  const capture = useCallback(() => {
    const gl = renderer.current, sc = scene.current, cam = camera.current;
    if (!gl || !sc || !cam) return;
    gl.render(sc, cam);                       // guarantee a fresh frame
    const a = document.createElement('a');
    a.href = gl.domElement.toDataURL('image/png');
    // Drop any parenthetical and trim stray hyphens, or the sample exports as
    // "sample-chassis-placeholder-not-your-robot-.png", which is not a filename
    // anyone wants in an engineering notebook.
    const stem = label.replace(/\s*\([^)]*\)/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'model';
    a.download = `${stem}.png`;
    a.click();
  }, [label]);

  /** An 18in chassis, so the page is not empty before a real export exists. */
  const sample = useCallback(() => {
    const g = new THREE.Group();
    const railMat = new THREE.MeshStandardMaterial({ color: 0x4a90e2, metalness: 0.35, roughness: 0.45 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1d2b33, metalness: 0.2, roughness: 0.8 });
    // 14in frame with 2in wheels at the corners, which puts the real bounding
    // box just inside 18. The first version used an 18in frame and I labelled
    // it "18.0 x 18.0" by hand — the wheels stuck out to 20.1 x 22.0 and the
    // check caught it, which is the whole point of the check.
    const s = 14 * UNITS_PER_INCH, t = 1.5 * UNITS_PER_INCH, h = 4 * UNITS_PER_INCH;
    for (const [x, z, w, d] of [[0, -s / 2, s, t], [0, s / 2, s, t], [-s / 2, 0, t, s], [s / 2, 0, t, s]]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), railMat);
      rail.position.set(x, h, z); g.add(rail);
    }
    const plate = new THREE.Mesh(new THREE.BoxGeometry(s - t, t * 0.4, s - t), railMat);
    plate.position.set(0, h - t * 0.7, 0); g.add(plate);
    const r = 2 * UNITS_PER_INCH;
    for (const [x, z] of [[-s / 2, -s / 2], [s / 2, -s / 2], [-s / 2, s / 2], [s / 2, s / 2]]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(r, r, t * 1.4, 20), wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, r, z); g.add(wheel);
    }
    frame(g, SAMPLE_LABEL);
  }, [frame]);

  useEffect(() => {
    fetch('/cad/manifest.json')
      .then((r) => r.json())
      .then((j) => setModels(Array.isArray(j.models) ? j.models : []))
      .catch(() => setModels([]));
    sample();
  }, [sample]);

  const load = useCallback(async (url: string, name: string, isStl: boolean, revoke = false) => {
    setBusy(true); setError(null);
    try {
      if (isStl) {
        const geo = await new STLLoader().loadAsync(url);
        geo.computeVertexNormals();
        frame(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
          color: 0x9fb3c0, metalness: 0.25, roughness: 0.6,
        })), name);
      } else {
        const gltf = await new GLTFLoader().loadAsync(url);
        frame(gltf.scene, name);
      }
    } catch (e: any) {
      setError(`Could not read ${name}. ${e?.message?.slice(0, 90) || ''}`);
    } finally {
      setBusy(false);
      if (revoke) URL.revokeObjectURL(url);
    }
  }, [frame]);

  const take = useCallback((file: File) => {
    const n = file.name.toLowerCase();
    if (!/\.(glb|gltf|stl)$/.test(n)) { setError('Needs a .glb, .gltf or .stl file.'); return; }
    load(URL.createObjectURL(file), file.name, n.endsWith('.stl'), true);
  }, [load]);

  const showingSample = label === SAMPLE_LABEL;
  const fits = checks?.every((c) => c.pass) ?? false;

  return (
    <div className="cad">
      <div
        className={`cad__stage glass${dragging ? ' cad__stage--drop' : ''}`}
        ref={host}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) take(f); }}
      >
        <div className="cad__hud">
          <strong>{label}</strong>
          {dims && <span>{dims}</span>}
        </div>
        {busy && <p className="cad__busy" role="status"><span className="dot-live" aria-hidden="true" />Reading the model…</p>}
        {showingSample && !busy && !dragging && (
          <p className="cad__dropcue">Drop a <code>.glb</code>, <code>.gltf</code> or <code>.stl</code> anywhere on the view</p>
        )}
        <div className="cad__dropzone" aria-hidden={!dragging}>
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M5 19h14" />
          </svg>
          <strong>Drop to view</strong>
          <span>Read in this browser. Nothing is uploaded.</span>
        </div>
      </div>

      {error && <p className="cad__error" role="alert">{error}</p>}

      <div className="cad__bar glass" role="toolbar" aria-label="Viewer controls">
        <label className="btn btn--primary cad__pick">
          <input
            type="file" accept=".glb,.gltf,.stl"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) take(f); e.target.value = ''; }}
          />
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V8" /><path d="m7 13 5-5 5 5" /><path d="M5 5h14" />
          </svg>
          Open a model
        </label>
        <span className="cad__sep" aria-hidden="true" />
        <button type="button" className="cad__tool" onClick={sample}>Sample chassis</button>
        <button type="button" className="cad__tool" onClick={flipUp} aria-pressed={zUp}
          title="Onshape exports Z-up; three.js is Y-up. Use this if the robot arrives on its side.">
          Z-up
        </button>
        <button type="button" className="cad__tool" onClick={capture}>Save PNG</button>
        {models.length > 0 && <span className="cad__sep" aria-hidden="true" />}
        {models.map((m) => (
          <button key={m.file} type="button" className="cad__tool"
            onClick={() => load(`/cad/${m.file}`, m.name, m.file.toLowerCase().endsWith('.stl'))}
            title={m.note}>
            {m.name}
          </button>
        ))}
      </div>

      <div className="cad__lower">
        {checks && (
          <section className="cad__check glass" aria-live="polite">
            <header>
              <h2>Sizing check</h2>
              <span className={`cad__verdict ${fits ? 'cad__verdict--ok' : 'cad__verdict--bad'}`}>
                {fits ? 'Fits' : 'Over'}
              </span>
              <div className="cad__phase" role="group" aria-label="Which sizing rule to check against">
                <button type="button" aria-pressed={phase === 'start'}
                  onClick={() => setPhase('start')}>Starting (R102)</button>
                <button type="button" aria-pressed={phase === 'expanded'}
                  onClick={() => setPhase('expanded')}>Expanded (R105)</button>
              </div>
            </header>

            <div className="cad__tablewrap">
              <table>
                <thead><tr><th>Axis</th><th>Model</th><th>Limit</th><th>Margin</th></tr></thead>
                <tbody>
                  {checks.map((c) => (
                    <tr key={c.axis} className={c.pass ? '' : 'cad__row--bad'}>
                      <td>{c.label}</td>
                      <td>{c.actual.toFixed(2)} in</td>
                      <td>
                        {phase === 'start' ? (
                          <input
                            type="number" min={1} max={200} step={0.5} value={c.limit}
                            aria-label={`${c.label} limit in inches`}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v) && v > 0) setLimit((l) => ({ ...l, [c.axis]: v }));
                            }}
                          />
                        ) : (
                          /* Not editable: R105's footprint is one box either way round,
                             so a per-axis field would misstate the rule. */
                          <span>{c.limit} in</span>
                        )}
                      </td>
                      <td>{c.pass ? `${(c.limit - c.actual).toFixed(2)} in spare` : `${c.over.toFixed(2)} in over`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Never let this be mistaken for the rule itself. */}
            <p className="cad__prov">
              {phase === 'start' ? (
                <>Rule: <strong>{LIMIT_SOURCE.label}</strong>, editable above. {LIMIT_SOURCE.note}{' '}</>
              ) : (
                <>Rule: <strong>{EXPANSION_SOURCE.label}</strong>. The footprint is checked either
                  way round, because the rule fixes only the height as vertical.
                  {' '}{EXPANSION_SOURCE.note}{' '}</>
              )}
              <a href="/ask?q=what%20are%20the%20robot%20sizing%20rules%20for%20inspection">
                Ask Sharp AI what the manual says →
              </a>
            </p>
          </section>
        )}

        <aside className="cad__help glass">
          <h2>Getting a model in</h2>
          <ol>
            <li>In Onshape, right-click the Part Studio or Assembly tab and choose <strong>Export</strong>.</li>
            <li>Pick <strong>glTF</strong> to keep parts and colours, or <strong>STL</strong> for a single plain mesh.</li>
            <li>Drag the file onto the view, or use <strong>Open a model</strong>. If it lands on its side, press <strong>Z-up</strong>.</li>
          </ol>
          <p>
            Nothing is uploaded. The file is read in this browser and never leaves it, so an
            unreleased design stays private. To publish one for the team, commit it to{' '}
            <code>web/public/cad/</code> and add it to the manifest.
          </p>
        </aside>
      </div>
    </div>
  );
}
