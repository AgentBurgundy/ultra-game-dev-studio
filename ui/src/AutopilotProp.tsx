import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createProp } from '../../autopilot/game/prop.mjs';

type Design = Record<string, string | number>;

export function AutopilotProp({ design }: { design: Design }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // Status polling gives us a fresh object even when the prop hasn't changed.
  const key = JSON.stringify(design, Object.keys(design).sort());

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    function releaseRenderer() {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    }
    let prop: THREE.Group;
    try {
      prop = createProp(JSON.parse(key));
    } catch {
      releaseRenderer();
      setFailed(true);
      return;
    }
    setFailed(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(140, 114, false);
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    node.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const box = new THREE.Box3().setFromObject(prop);
    const height = box.max.y - box.min.y;
    prop.position.y -= (box.min.y + box.max.y) / 2;
    prop.rotation.y = 0.45;
    const keyLight = new THREE.DirectionalLight(0xfff4ed, 2.5);
    keyLight.position.set(3, 5, 4);
    const rim = new THREE.DirectionalLight(0x86afff, 3.5);
    rim.position.set(-4, 2, -3);
    scene.add(prop, new THREE.HemisphereLight(0xf1ebff, 0x7867a7, 1.6), keyLight, rim);

    const y = height * 0.62;
    const x = y * 140 / 114;
    const camera = new THREE.OrthographicCamera(-x, x, y, -y, 0.1, 20);
    camera.position.set(0, 2, 9);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);

    let last = 0;
    function draw(now: number) {
      if (now - last < 1000 / 30) return;
      prop.rotation.y += Math.min(now - last, 80) * 0.00085;
      renderer.render(scene, camera);
      last = now;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const observer = new IntersectionObserver(([entry]) => {
      renderer.setAnimationLoop(entry.isIntersecting && !reduced.matches ? draw : null);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      renderer.setAnimationLoop(null);
      prop.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
        part.geometry.dispose();
        const materials = Array.isArray(part.material) ? part.material : [part.material];
        for (const material of materials) material.dispose();
      });
      releaseRenderer();
    };
  }, [key]);

  return <div ref={host} role="img" aria-label={failed ? 'Preview unavailable' : `${design.color} ${design.style}`}
    style={{
      width: 140, maxWidth: '100%', aspectRatio: '140 / 114', borderRadius: 10,
      position: 'relative', display: 'grid', placeItems: 'center', alignSelf: 'center',
      color: 'var(--muted)', fontSize: 12,
      background: 'radial-gradient(ellipse 35% 7% at 50% 89%, #070617, transparent), radial-gradient(ellipse at 50% 78%, #382f5b, #100f23)',
    }}>
    {failed && 'Preview unavailable'}
  </div>;
}
