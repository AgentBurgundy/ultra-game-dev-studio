import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { buildSampleRig, resetPose } from './samples';
import { glsl, studioHighlight, theme } from './cmtheme';
import {
  DEFAULT_VERTEX,
  SHADER_TEMPLATES,
  lintShader,
  validateProgram,
  type Lint,
  type MeshKind,
  type ShaderIssue,
  type Stage,
} from './shaderdata';
import { Segmented } from './kit';

const invoke = (cmd: string, args?: Record<string, unknown>) =>
  window.__TAURI__!.core.invoke(cmd, args);

/** A live shader workbench: edit GLSL, see the compiler's verdict with real
 *  line numbers, and watch the result on a mesh, a plane or the sample
 *  character. The shader on screen is always the last one that compiled. */
export function ShaderPreview({
  projectId,
  projectName,
}: {
  projectId: number | null;
  projectName: string | null;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const holderRef = useRef<THREE.Group | null>(null);
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const stageRef = useRef<Stage>('fragment');
  const timer = useRef<number | null>(null);
  const applyRef = useRef<() => void>(() => {});
  const sources = useRef<{ vertex: string; fragment: string }>({
    vertex: DEFAULT_VERTEX,
    fragment: SHADER_TEMPLATES[0].fragment,
  });

  const [tpl, setTpl] = useState(SHADER_TEMPLATES[0].id);
  const [stage, setStage] = useState<Stage>('fragment');
  const [mesh, setMesh] = useState<MeshKind>(SHADER_TEMPLATES[0].mesh);
  const [param, setParam] = useState(0.5);
  const [colorA, setColorA] = useState(SHADER_TEMPLATES[0].colorA);
  const [colorB, setColorB] = useState(SHADER_TEMPLATES[0].colorB);
  const [playing, setPlaying] = useState(true);
  const [issues, setIssues] = useState<ShaderIssue[]>([]);
  const [lints, setLints] = useState<Lint[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [compiled, setCompiled] = useState(false);
  const [status, setStatus] = useState('');
  const [needsReplace, setNeedsReplace] = useState(false);
  const [saving, setSaving] = useState(false);

  // The render loop reads these every frame; React state would re-render the
  // whole panel sixty times a second for nothing.
  const live = useRef({ playing, param, colorA, colorB });
  live.current = { playing, param, colorA, colorB };
  stageRef.current = stage;

  const template = SHADER_TEMPLATES.find((t) => t.id === tpl) ?? SHADER_TEMPLATES[0];

  const applySources = () => {
    const gl = glRef.current;
    const material = materialRef.current;
    if (!gl || !material) return;
    const found = validateProgram(gl, sources.current.vertex, sources.current.fragment, true);
    setIssues(found);
    const blocking = found.some((i) => i.blocking);
    if (!blocking) {
      material.vertexShader = sources.current.vertex;
      material.fragmentShader = sources.current.fragment;
      material.needsUpdate = true;
    }
    setCompiled(!blocking);
    setLints([
      ...lintShader('vertex', sources.current.vertex),
      ...lintShader('fragment', sources.current.fragment),
    ]);
  };
  applyRef.current = applySources;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (e) {
      setFailed('This window has no WebGL, so the shader preview cannot draw: ' + String(e));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);
    glRef.current = renderer.getContext() as unknown as WebGL2RenderingContext;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0d12);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(2.5, 1.8, 3.3);
    scene.add(new THREE.GridHelper(8, 16, 0x2b3445, 0x1a2030));

    const holder = new THREE.Group();
    scene.add(holder);
    holderRef.current = holder;

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uParam: { value: live.current.param },
        uColorA: { value: new THREE.Color(live.current.colorA) },
        uColorB: { value: new THREE.Color(live.current.colorB) },
        uResolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: sources.current.vertex,
      fragmentShader: sources.current.fragment,
      transparent: true,
    });
    materialRef.current = material;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, 0);
    controls.enableDamping = true;
    controls.update();

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      (material.uniforms.uResolution.value as THREE.Vector2).set(w, h);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    let raf = 0;
    let last = performance.now();
    let first = true;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = live.current;
      if (s.playing) material.uniforms.uTime.value += dt;
      material.uniforms.uParam.value = s.param;
      (material.uniforms.uColorA.value as THREE.Color).set(s.colorA);
      (material.uniforms.uColorB.value as THREE.Color).set(s.colorB);
      controls.update();
      renderer.render(scene, camera);
      host.dataset.time = material.uniforms.uTime.value.toFixed(3);
      if (first) {
        first = false;
        host.dataset.ready = '1';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    applyRef.current();

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      material.dispose();
      renderer.dispose();
      holderRef.current = null;
      materialRef.current = null;
      glRef.current = null;
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, []);

  // The object the shader is drawn on. Everything here is rebuilt when the
  // mesh changes; the material itself is shared, so the shader survives.
  useEffect(() => {
    const holder = holderRef.current;
    const material = materialRef.current;
    const host = hostRef.current;
    if (!holder || !material || !host) return;

    const geometry: THREE.BufferGeometry[] = [];
    const replaced: THREE.Material[] = [];
    let object: THREE.Object3D;

    if (mesh === 'sphere') {
      const g = new THREE.SphereGeometry(0.75, 64, 48);
      geometry.push(g);
      const m = new THREE.Mesh(g, material);
      m.position.y = 0.95;
      object = m;
    } else if (mesh === 'cube') {
      const g = new THREE.BoxGeometry(1.2, 1.2, 1.2, 8, 8, 8);
      geometry.push(g);
      const m = new THREE.Mesh(g, material);
      m.position.y = 0.9;
      object = m;
    } else if (mesh === 'plane') {
      const g = new THREE.PlaneGeometry(2, 2, 64, 64);
      geometry.push(g);
      const m = new THREE.Mesh(g, material);
      m.position.y = 1.0;
      object = m;
    } else {
      const rig = buildSampleRig();
      resetPose(rig);
      for (const m of rig.meshes) {
        replaced.push(m.material as THREE.Material);
        m.material = material;
        geometry.push(m.geometry);
      }
      object = rig.root;
    }

    holder.clear();
    holder.add(object);
    host.dataset.mesh = mesh;

    return () => {
      holder.remove(object);
      for (const g of geometry) g.dispose();
      for (const m of replaced) m.dispose();
    };
  }, [mesh]);

  // One editor for both stages; switching stage swaps the document.
  useEffect(() => {
    const host = editorRef.current;
    if (!host) return;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: sources.current[stage],
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          glsl,
          studioHighlight,
          theme,
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            sources.current[stageRef.current] = u.state.doc.toString();
            if (timer.current !== null) window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => applyRef.current(), 300);
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor is created once; the stage is read through stageRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const doc = sources.current[stage];
    if (view.state.doc.toString() !== doc) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
    }
  }, [stage]);

  const replaceDoc = (text: string) => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  };

  const pickTemplate = (id: string) => {
    const t = SHADER_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    sources.current = { vertex: t.vertex ?? DEFAULT_VERTEX, fragment: t.fragment };
    setTpl(id);
    setMesh(t.mesh);
    setParam(0.5);
    setColorA(t.colorA);
    setColorB(t.colorB);
    setStatus('');
    setNeedsReplace(false);
    replaceDoc(sources.current[stageRef.current]);
    applyRef.current();
  };

  const save = async (overwrite: boolean) => {
    if (projectId === null) {
      setStatus('Select a project first: shaders are saved into its folder.');
      return;
    }
    setSaving(true);
    try {
      const base = 'shaders/' + tpl;
      const v: { path: string } = await invoke('write_project_file', {
        projectId,
        relPath: base + '.vert.glsl',
        contents: sources.current.vertex,
        overwrite,
      });
      const f: { path: string } = await invoke('write_project_file', {
        projectId,
        relPath: base + '.frag.glsl',
        contents: sources.current.fragment,
        overwrite,
      });
      setNeedsReplace(false);
      setStatus('Saved ' + v.path + ' and ' + f.path + '.');
    } catch (e) {
      const msg = String(e);
      if (/already exists/.test(msg)) {
        setNeedsReplace(true);
        setStatus(msg);
      } else {
        setNeedsReplace(false);
        setStatus(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const blocking = issues.filter((i) => i.blocking).length;

  return (
    <div
      className="shpv"
      data-template={tpl}
      data-stage={stage}
      data-mesh={mesh}
      data-compiled={compiled ? '1' : '0'}
      data-issues={blocking}
      data-lint={lints.length}
      data-param={param.toFixed(2)}
    >
      <div className="shpvedit">
        <div className="shpvtabs">
          <Segmented
            label="stage"
            value={stage}
            options={[
              { id: 'fragment', label: 'Fragment' },
              { id: 'vertex', label: 'Vertex' },
            ]}
            onPick={(v) => setStage(v as Stage)}
          />
          <span className={'shpvstate ' + (compiled ? 'ok' : 'bad')}>
            {compiled ? 'compiles' : 'does not compile'}
          </span>
        </div>
        <div className="codehost" ref={editorRef} />
        <div className="shpvissues">
          {issues.length === 0 ? (
            <span className="shpvclean">The compiler has nothing to report.</span>
          ) : (
            issues.map((i, n) => (
              <div key={n} className={'shpvissue' + (i.blocking ? ' bad' : '')}>
                <b>{i.where}</b> {i.message}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="shpvstage" ref={hostRef} />
      {failed && <div className="view3dfail">{failed}</div>}

      <aside className="shpvside">
        <span className="flabel">templates</span>
        <div className="tpllist">
          {SHADER_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              data-id={t.id}
              className={'tplbtn' + (t.id === tpl ? ' on' : '')}
              onClick={() => pickTemplate(t.id)}
            >
              {t.title}
            </button>
          ))}
        </div>
        <p className="footnote">{template.note}</p>

        <Segmented
          label="mesh"
          value={mesh}
          options={[
            { id: 'sphere', label: 'Sphere' },
            { id: 'cube', label: 'Cube' },
            { id: 'plane', label: 'Plane' },
            { id: 'character', label: 'Character' },
          ]}
          onPick={(v) => setMesh(v as MeshKind)}
        />

        <span className="flabel">uniforms</span>
        <label className="urow">
          <span>uParam</span>
          <input
            className="scrub"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={param}
            onChange={(e) => setParam(Number(e.target.value))}
          />
        </label>
        <label className="urow">
          <span>uColorA</span>
          <input type="color" value={colorA} onChange={(e) => setColorA(e.target.value)} />
        </label>
        <label className="urow">
          <span>uColorB</span>
          <input type="color" value={colorB} onChange={(e) => setColorB(e.target.value)} />
        </label>
        <label className="checkrow">
          <input
            type="checkbox"
            checked={playing}
            onChange={(e) => setPlaying(e.target.checked)}
          />
          <span>Run uTime</span>
        </label>
        <p className="footnote">
          uTime and uResolution are set every frame as well. Declare the ones you use.
        </p>

        <span className="flabel">lint</span>
        <ul className="shpvlints">
          {lints.length === 0 ? (
            <li className="shpvclean">Nothing to flag.</li>
          ) : (
            lints.map((l, i) => (
              <li key={i} className={l.level}>
                {l.text}
              </li>
            ))
          )}
        </ul>

        <div className="shpvfoot">
          <div className="pactions">
            <button
              type="button"
              className="btn subtle"
              onClick={() => save(false)}
              disabled={saving}
              title={projectName ? 'Saves into ' + projectName : 'Select a project first'}
            >
              {saving ? 'Saving…' : 'Save to project'}
            </button>
            {needsReplace && (
              <button type="button" className="btn subtle" onClick={() => save(true)}>
                Replace existing files
              </button>
            )}
          </div>
          {status && <p className="pstatus">{status}</p>}
        </div>
      </aside>
    </div>
  );
}
