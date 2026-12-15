import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { fmt, Icon, ICONS, Segmented } from './kit';
import { buildSampleRig, modelStats, poseWalk, resetPose, SAMPLE_BONE_NAMES } from './samples';
import './sample-viewport.css';

const angles = {front: 0, side: Math.PI / 2, back: Math.PI, reset: 0.48};
type View = keyof typeof angles;

/** One viewport, two readings of the same sample asset: the model on its own,
 *  and the model with its skeleton and a walk cycle you can scrub. */
export function View3D({ mode }: { mode: 'model' | 'rig' }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const phaseRef = useRef(0);
  const cameraView = useRef<(view: View) => void>();
  const [view, setView] = useState<View | null>(null);
  const [grid, setGrid] = useState(true);
  const [skeleton, setSkeleton] = useState(true);

  const [failed, setFailed] = useState<string | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [turntable, setTurntable] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);

  const rig = useMemo(() => buildSampleRig(), []);
  const stats = useMemo(() => modelStats(rig), [rig]);
  const baseMaterials = useMemo(
    () => Array.from(new Set(rig.meshes.map((m) => m.material as THREE.MeshStandardMaterial))),
    [rig]
  );

  // The animation loop reads this every frame; React state would re-render
  // the panel sixty times a second for nothing.
  const live = useRef({ playing, speed, turntable, selected, mode, grid, skeleton });
  live.current = { playing, speed, turntable, selected, mode, grid, skeleton };

  useEffect(() => {
    for (const material of baseMaterials) material.wireframe = wireframe;
  }, [baseMaterials, wireframe]);

  useEffect(() => {
    if (!selected) return;
    // Tint only the selected part, keeping the panel lines and lit details.
    const changes = rig.meshByBone[selected].map(mesh => {
      const base = mesh.material as THREE.MeshStandardMaterial;
      const highlight = base.clone();
      highlight.emissive.setHex(0xff9040);
      highlight.emissiveIntensity = 0.68;
      mesh.material = highlight;
      return {mesh, base, highlight};
    });
    return () => {
      for (const {mesh, base, highlight} of changes) {
        mesh.material = base;
        highlight.dispose();
      }
    };
  }, [rig, selected]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    } catch (e) {
      setFailed('This window has no WebGL, so the 3D preview cannot draw: ' + String(e));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    scene.add(new THREE.HemisphereLight(0xe8eaff, 0x8270ae, 1.55));
    const key = new THREE.DirectionalLight(0xfff7f1, 2.1);
    key.position.set(3, 5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9b75ff, 3.2);
    rim.position.set(-4, 2, -3);
    scene.add(rim);
    const floor = new THREE.GridHelper(10, 20, 0x7166a1, 0x554d77);
    floor.material.transparent = true;
    floor.material.opacity = 0.42;
    scene.add(floor);

    // A soft contact patch keeps the feet grounded, even without a grid.
    const surface = document.createElement('canvas');
    surface.width = surface.height = 128;
    const ink = surface.getContext('2d')!;
    const shade = ink.createRadialGradient(64, 64, 0, 64, 64, 64);
    shade.addColorStop(0, '#030115ee');
    shade.addColorStop(0.48, '#08051896');
    shade.addColorStop(1, '#08051800');
    ink.fillStyle = shade;
    ink.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(surface);
    texture.colorSpace = THREE.SRGBColorSpace;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 1.15),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.001;
    shadow.renderOrder = 1;
    scene.add(shadow);

    resetPose(rig);
    scene.add(rig.root);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.minDistance = 0.65;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.499;
    controls.addEventListener('change', () => setView(null));
    const frame = (preset: View) => {
      const angle = angles[preset];
      const elevation = preset === 'reset' ? 0.16 : 0.045;
      controls.target.set(0, 1.04, 0);
      camera.position.setFromSphericalCoords(4.45, Math.PI / 2 - elevation, angle).add(controls.target);
      rig.root.rotation.y = 0;
      controls.update();
    };
    frame('reset');
    cameraView.current = preset => {
      setTurntable(false);
      frame(preset);
      setView(preset);
    };

    // Distinguish an orbit gesture from picking the mesh under the pointer.
    const ray = new THREE.Raycaster();
    const start = new THREE.Vector2();
    const remember = (e: PointerEvent) => start.set(e.clientX, e.clientY);
    const pick = (e: MouseEvent) => {
      if (mode !== 'rig' || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) return;
      const box = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(
        (e.clientX - box.left) / box.width * 2 - 1,
        1 - (e.clientY - box.top) / box.height * 2
      ), camera);
      const name = ray.intersectObjects(rig.meshes, false)[0]?.object.parent?.name;
      setSelected(previous => name && name !== previous ? name : null);
    };
    renderer.domElement.addEventListener('pointerdown', remember);
    renderer.domElement.addEventListener('click', pick);

    // The skeleton is drawn by hand rather than with SkeletonHelper: a few
    // lines and one joint per bone is all it takes, and it never depends on
    // how the helper reads a rig it did not build.
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x62ffee, depthTest: false, transparent: true })
    );
    lines.frustumCulled = false;
    lines.renderOrder = 10;
    scene.add(lines);

    const joints = rig.bones.map((bone) => {
      const joint = new THREE.Mesh(
        new THREE.SphereGeometry(0.025, 14, 10),
        new THREE.MeshBasicMaterial({ color: 0x4ec9a5, depthTest: false, transparent: true })
      );
      joint.renderOrder = 11;
      joint.name = 'joint-' + bone.name;
      scene.add(joint);
      return joint;
    });

    const to = new THREE.Vector3();
    const parentPos = new THREE.Vector3();
    const points = new THREE.BufferAttribute(new Float32Array((rig.bones.length - 1) * 6), 3);
    lines.geometry.setAttribute('position', points);

    const updateOverlay = () => {
      let index = 0;
      rig.bones.forEach((bone, i) => {
        bone.getWorldPosition(to);
        joints[i].position.copy(to);
        const parent = bone.parent;
        if (parent && (parent as THREE.Bone).isBone) {
          (parent as THREE.Bone).getWorldPosition(parentPos);
          points.setXYZ(index++, parentPos.x, parentPos.y, parentPos.z);
          points.setXYZ(index++, to.x, to.y, to.z);
        }
      });
      points.needsUpdate = true;
    };

    const resize = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    host.dataset.mode = mode;
    host.dataset.tris = String(stats.triangles);
    host.dataset.verts = String(stats.vertices);
    host.dataset.bones = String(stats.bones);

    let raf = 0;
    let last = performance.now();
    let first = true;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = live.current;
      floor.visible = s.grid;
      lines.visible = s.mode === 'rig' && s.skeleton;
      for (const joint of joints) joint.visible = lines.visible;

      if (s.mode === 'model') {
        if (s.turntable) rig.root.rotation.y += dt * 0.5;
      } else {
        rig.root.rotation.y = 0;
        if (s.playing) {
          phaseRef.current = (phaseRef.current + dt * s.speed * 1.1) % 1;
          if (scrubRef.current) scrubRef.current.value = String(phaseRef.current);
        }
        poseWalk(rig, phaseRef.current);
        if (s.skeleton) updateOverlay();
        rig.bones.forEach((bone, i) => {
          const hit = s.selected === bone.name;
          joints[i].scale.setScalar(hit ? 1.5 : 1);
          joints[i].material.color.set(hit ? 0xffce82 : 0x36dfc5);
        });
      }
      host.dataset.phase = phaseRef.current.toFixed(3);

      controls.update();
      renderer.render(scene, camera);
      if (first) {
        first = false;
        host.dataset.ready = '1';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      cameraView.current = undefined;
      renderer.domElement.removeEventListener('pointerdown', remember);
      renderer.domElement.removeEventListener('click', pick);
      controls.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      texture.dispose();
      for (const mesh of rig.meshes) mesh.geometry.dispose();
      for (const material of baseMaterials) material.dispose();
      for (const joint of joints) {
        joint.geometry.dispose();
        (joint.material as THREE.Material).dispose();
      }
      lines.geometry.dispose();
      (lines.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, [rig, baseMaterials, mode, stats]);

  return (
    <div className="view3d">
      <section className="sample-stage" aria-label="Sample robot">
        <div className="sample-camera" role="group" aria-label="Camera views">
          {(['front','side','back','reset'] as const).map(preset =>
            <button key={preset} type="button" data-view={preset} disabled={!!failed}
              aria-pressed={preset === 'reset' ? undefined : preset === view}
              onClick={() => cameraView.current?.(preset)}>
              {preset === 'reset' ? <><Icon d={ICONS.refresh} size={14}/>Recenter</> : preset}
            </button>
          )}
        </div>
        <div className="view3dstage" ref={hostRef} />
        {failed && <div className="view3dfail">{failed}</div>}
        <div className="sample-hint">
          {mode === 'rig' && selected && <button type="button" onClick={()=>setSelected(null)}
            aria-label={'Clear selection of '+selected}>{selected} <Icon d={ICONS.x} size={13}/></button>}
          Drag to orbit · Scroll to zoom
        </div>
      </section>
      <aside className="view3dside" aria-label="Sample inspector">
        {mode === 'model' ? (
          <section>
            <h3>Display</h3>
            <label className="checkrow turntable">
              <input
                type="checkbox"
                checked={turntable}
                onChange={(e) => {setTurntable(e.target.checked); setView(null)}}
              />
              <span>Turntable</span>
            </label>
            <label className="checkrow">
              <input
                type="checkbox"
                checked={wireframe}
                onChange={(e) => setWireframe(e.target.checked)}
              />
              <span>Wireframe</span>
            </label>
            <label className="checkrow">
              <input type="checkbox" checked={grid} onChange={e=>setGrid(e.target.checked)}/>
              <span>Ground grid</span>
            </label>
          </section>
        ) : (
          <>
            <section>
              <div className="row">
                <h3>Walk cycle</h3>
                <button className="btn subtle" type="button" onClick={() => setPlaying((v) => !v)}>
                  <Icon d={playing?'M8 5v14M16 5v14':'M7 4v16l12-8z'} size={14}/>
                  {playing ? 'Pause' : 'Play'}
                </button>
              </div>
              <input
                className="scrub"
                aria-label="Walk cycle position"
                type="range"
                min="0"
                max="1"
                step="0.001"
                defaultValue="0"
                ref={scrubRef}
                onChange={(e) => {
                  phaseRef.current = Number(e.target.value);
                  setPlaying(false);
                }}
              />
              <Segmented
                label="speed"
                value={String(speed)}
                options={[
                  { id: '0.25', label: '0.25x' },
                  { id: '0.5', label: '0.5x' },
                  { id: '1', label: '1x' },
                  { id: '2', label: '2x' },
                ]}
                onPick={(v) => setSpeed(Number(v))}
              />
            </section>
            <section>
              <h3>Skeleton</h3>
              <label className="checkrow">
                <input type="checkbox" checked={skeleton} onChange={e=>setSkeleton(e.target.checked)}/>
                <span>Show joints</span>
              </label>
              <div className="bonelist">
                {SAMPLE_BONE_NAMES.map((name) => (
                  <button
                    key={name}
                    type="button" aria-pressed={selected===name}
                    className={'bonebtn' + (selected === name ? ' on' : '')}
                    onClick={() => setSelected(selected === name ? null : name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <p className="footnote">
                Click a part on the robot or select its bone here to highlight it.
              </p>
            </section>
          </>
        )}
        <section>
          <h3>Geometry</h3>
          <dl className="meta">
            {Object.entries(stats).map(([label,value])=>
              <div key={label}><dt>{label}</dt><dd>{fmt(value)}</dd></div>
            )}
          </dl>
        </section>
      </aside>
    </div>
  );
}
