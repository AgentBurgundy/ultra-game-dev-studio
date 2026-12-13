import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { fmt, Segmented } from './kit';
import { buildSampleRig, modelStats, poseWalk, resetPose, SAMPLE_BONE_NAMES } from './samples';

/** One viewport, two readings of the same sample asset: the model on its own,
 *  and the model with its skeleton and a walk cycle you can scrub. */
export function View3D({ mode }: { mode: 'model' | 'rig' }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const phaseRef = useRef(0);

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
  const live = useRef({ playing, speed, turntable, selected, mode });
  live.current = { playing, speed, turntable, selected, mode };

  useEffect(() => {
    for (const material of baseMaterials) material.wireframe = wireframe;
  }, [baseMaterials, wireframe]);

  useEffect(() => {
    const highlight = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x6ea8ff,
      emissiveIntensity: 0.9,
      roughness: 0.4,
      flatShading: true,
    });
    for (const mesh of rig.meshes) {
      if (!mesh.userData.base) mesh.userData.base = mesh.material;
      const parent = mesh.parent as THREE.Bone | null;
      const hit = !!parent && parent.name === selected;
      mesh.material = hit ? highlight : (mesh.userData.base as THREE.Material);
    }
    return () => {
      highlight.dispose();
    };
  }, [rig, selected]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    } catch (e) {
      setFailed('This window has no WebGL, so the 3D preview cannot draw: ' + String(e));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0d12);

    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(2.5, 1.8, 3.3);

    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1b1f2a, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(3, 5, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8b5cf6, 0.8);
    rim.position.set(-4, 2, -3);
    scene.add(rim);
    scene.add(new THREE.GridHelper(8, 16, 0x2b3445, 0x1a2030));

    resetPose(rig);
    scene.add(rig.root);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, 0);
    controls.enableDamping = true;
    controls.update();

    // The skeleton is drawn by hand rather than with SkeletonHelper: a few
    // lines and one joint per bone is all it takes, and it never depends on
    // how the helper reads a rig it did not build.
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x4ec9a5, depthTest: false, transparent: true })
    );
    lines.frustumCulled = false;
    lines.renderOrder = 10;
    scene.add(lines);

    const joints = rig.bones.map((bone) => {
      const joint = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 14, 10),
        new THREE.MeshBasicMaterial({ color: 0x4ec9a5, depthTest: false, transparent: true })
      );
      joint.renderOrder = 11;
      joint.name = 'joint-' + bone.name;
      scene.add(joint);
      return joint;
    });

    const to = new THREE.Vector3();
    const parentPos = new THREE.Vector3();

    const updateOverlay = () => {
      const points: number[] = [];
      rig.bones.forEach((bone, i) => {
        bone.getWorldPosition(to);
        joints[i].position.copy(to);
        const parent = bone.parent;
        if (parent && (parent as THREE.Bone).isBone) {
          (parent as THREE.Bone).getWorldPosition(parentPos);
          points.push(parentPos.x, parentPos.y, parentPos.z, to.x, to.y, to.z);
        }
      });
      lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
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

      if (s.mode === 'model') {
        lines.visible = false;
        for (const joint of joints) joint.visible = false;
        if (s.turntable) rig.root.rotation.y += dt * 0.5;
      } else {
        lines.visible = true;
        for (const joint of joints) joint.visible = true;
        rig.root.rotation.y = 0;
        if (s.playing) {
          phaseRef.current = (phaseRef.current + dt * s.speed * 1.1) % 1;
          if (scrubRef.current) scrubRef.current.value = String(phaseRef.current);
        }
        poseWalk(rig, phaseRef.current);
        updateOverlay();
        rig.bones.forEach((bone, i) => {
          const hit = s.selected === bone.name;
          joints[i].scale.setScalar(hit ? 1.9 : 1);
          (joints[i].material as THREE.MeshBasicMaterial).color.set(hit ? 0xffffff : 0x4ec9a5);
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
      controls.dispose();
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
      <div className="view3dstage" ref={hostRef} />
      {failed && <div className="view3dfail">{failed}</div>}

      <aside className="view3dside">
        <span className="flabel">sample model</span>
        <dl className="meta">
          <div>
            <dt>triangles</dt>
            <dd>{fmt(stats.triangles)}</dd>
          </div>
          <div>
            <dt>vertices</dt>
            <dd>{fmt(stats.vertices)}</dd>
          </div>
          <div>
            <dt>meshes</dt>
            <dd>{fmt(stats.meshes)}</dd>
          </div>
          <div>
            <dt>materials</dt>
            <dd>{fmt(stats.materials)}</dd>
          </div>
          <div>
            <dt>bones</dt>
            <dd>{fmt(stats.bones)}</dd>
          </div>
        </dl>

        {mode === 'model' ? (
          <>
            <label className="checkrow">
              <input
                type="checkbox"
                checked={turntable}
                onChange={(e) => setTurntable(e.target.checked)}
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
            <p className="footnote">Drag to orbit, scroll to zoom. Built in code: no file is loaded.</p>
          </>
        ) : (
          <>
            <span className="flabel">walk cycle</span>
            <input
              className="scrub"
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
            <div className="row">
              <button className="btn subtle" onClick={() => setPlaying((v) => !v)}>
                {playing ? 'Pause' : 'Play'}
              </button>
            </div>
            <Segmented
              label="speed"
              value={String(speed)}
              options={[
                { id: '0.5', label: '0.5x' },
                { id: '1', label: '1x' },
                { id: '2', label: '2x' },
              ]}
              onPick={(v) => setSpeed(Number(v))}
            />
            <span className="flabel">bones</span>
            <div className="bonelist">
              {SAMPLE_BONE_NAMES.map((name) => (
                <button
                  key={name}
                  className={'bonebtn' + (selected === name ? ' on' : '')}
                  onClick={() => setSelected(selected === name ? null : name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <p className="footnote">
              Every part follows one bone. Pick a bone to light it up.
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
