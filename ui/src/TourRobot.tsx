import { useContext, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Icon } from './kit';
import { Motion, Portrait } from './pixel';
import { buildSampleRig, poseWalk } from './samples';
import './tour-robot.css';

const views = {
  gameplay: { angle: 0.5, speed: 1, label: 'Walk', portrait: 'code' },
  animator: { angle: -0.42, speed: 0.25, label: 'Skeleton', portrait: 'animation' },
  tester: { angle: Math.PI / 2, speed: 1, label: 'Side view', portrait: 'review' },
};
type Role = keyof typeof views;

export default function TourRobot({ role }: { role: Role }) {
  const motion = useContext(Motion);
  const [playing, setPlaying] = useState(motion);
  const [unavailable, setUnavailable] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const update = useRef<(role: Role, play: boolean) => void>();
  useEffect(() => setPlaying(motion), [motion]);

  useEffect(() => {
    const holder = host.current;
    if (!holder || unavailable) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
    if (!context) { setUnavailable(true); return; }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    } catch {
      setUnavailable(true);
      return;
    }
    const lost = () => setUnavailable(true);
    canvas.addEventListener('webglcontextlost', lost);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    holder.appendChild(canvas);

    const scene = new THREE.Scene();
    const rig = buildSampleRig();
    const light = new THREE.DirectionalLight(0xfff7f1, 2.1);
    const rim = new THREE.DirectionalLight(0x9b75ff, 3.2);
    light.position.set(3, 5, 4);
    rim.position.set(-4, 2, -3);
    const floor = new THREE.GridHelper(10, 20, 0x9386d5, 0x675a99);
    floor.material.transparent = true;
    floor.material.opacity = 0.45;
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.25), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 p; void main(){p=uv-0.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'varying vec2 p; void main(){gl_FragColor=vec4(0.02,0.01,0.08,0.86*(1.0-smoothstep(0.04,0.5,length(p))));}',
    }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.001;
    shadow.renderOrder = 1;
    scene.add(rig.root, new THREE.HemisphereLight(0xe8eaff, 0x8270ae, 1.55), light, rim, floor, shadow);

    const skeleton = new THREE.SkeletonHelper(rig.root);
    skeleton.setColors(new THREE.Color(0x91fff0), new THREE.Color(0x40ffdc));
    skeleton.renderOrder = 2;
    scene.add(skeleton);
    const marker = new THREE.SphereGeometry(0.031, 10, 8);
    const mint = new THREE.MeshBasicMaterial({ color: 0x31e2be, depthTest: false, transparent: true });
    const joints = rig.bones.map(bone => {
      const dot = new THREE.Mesh(marker, mint);
      dot.renderOrder = 3;
      bone.add(dot);
      return dot;
    });
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 30);
    const orbit = new OrbitControls(camera, canvas);
    orbit.enablePan = orbit.enableZoom = false;
    orbit.minPolarAngle = Math.PI * 0.32;
    orbit.maxPolarAngle = Math.PI * 0.49;
    orbit.target.set(0, 1.03, 0);
    const draw = () => renderer.render(scene, camera);
    const fit = () => {
      const w = Math.max(1, holder.clientWidth), h = Math.max(1, holder.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    fit();
    const observer = new ResizeObserver(() => { fit(); draw(); });
    observer.observe(holder);
    orbit.addEventListener('change', draw);

    // A single rig and phase survive role switches, even when inspecting a paused pose.
    let frame = 0, last = 0, phase = 0.16, active: Role | undefined;
    const tick = (now: number) => {
      if (!active) return;
      const dt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.1);
      phase = (phase + dt * 1.1 * views[active].speed) % 1;
      last = now;
      poseWalk(rig, phase);
      draw();
      frame = requestAnimationFrame(tick);
    };
    update.current = (next, play) => {
      cancelAnimationFrame(frame);
      if (next !== active) {
        active = next;
        skeleton.visible = next === 'animator';
        for (const dot of joints) dot.visible = skeleton.visible;
        camera.position.setFromSphericalCoords(4.7, next === 'tester' ? 1.47 : 1.4, views[next].angle).add(orbit.target);
        orbit.update();
      }
      poseWalk(rig, phase);
      draw();
      last = performance.now();
      if (play) frame = requestAnimationFrame(tick);
    };
    return () => {
      update.current = undefined;
      cancelAnimationFrame(frame);
      observer.disconnect();
      orbit.removeEventListener('change', draw);
      orbit.dispose();
      canvas.removeEventListener('webglcontextlost', lost);
      for (const mesh of rig.meshes) mesh.geometry.dispose();
      for (const material of new Set(rig.meshes.map(m => m.material as THREE.Material))) material.dispose();
      skeleton.dispose();
      marker.dispose();
      mint.dispose();
      floor.geometry.dispose();
      floor.material.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [unavailable]);

  useEffect(() => update.current?.(role, playing), [role, playing]);
  const view = views[role];
  if (unavailable) return <div className="tour-robot tour-robot-fallback">
    <Portrait role={view.portrait} size={72}/>
    <strong>{view.label} · {view.speed}×</strong>
    <span>The 3D sample needs WebGL 2. You can keep exploring the tour.</span>
  </div>;
  return <div className="tour-robot" data-role={role} data-playing={playing}>
    <div ref={host} className="tour-robot-stage" role="img" aria-label={'Sample robot · '+view.label+' at '+view.speed+'×'}/>
    <div className="tour-robot-legend">
      <span><strong>{view.label} · {view.speed}×</strong>Drag to orbit</span>
      <button type="button" className="tour-robot-play" aria-label={playing?'Pause walk':'Play walk'}
        title={playing?'Pause walk':'Play walk'} onClick={()=>setPlaying(v=>!v)}>
        <Icon d={playing?'M8 5v14M16 5v14':'M7 4v16l12-8z'} size={16}/>{playing?'Pause':'Play'}
      </button>
    </div>
  </div>;
}
