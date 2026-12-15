import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** A sample character built in code, so the previews have something real to
 *  show without a generated asset. Every part hangs off a bone, which makes it
 *  a genuine skeleton: the rig view moves the bones and the model follows. */

export type SampleRig = {
  root: THREE.Group;
  bones: THREE.Bone[];
  boneByName: Record<string, THREE.Bone>;
  meshes: THREE.Mesh[];
  meshByBone: Record<string, THREE.Mesh[]>;
  restRotation: Record<string, { x: number; y: number; z: number }>;
  restPosition: Record<string, { x: number; y: number; z: number }>;
};

export type ModelStats = {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  bones: number;
};

type BoneDef = { name: string; parent: string | null; pos: [number, number, number] };
type PartDef = {
  bone: string;
  size: [number, number, number];
  offset: [number, number, number];
  color: number;
  bevel?: number;
};

// The model faces +Z. Heights are in metres, feet on y = 0.
const BONES: BoneDef[] = [
  { name: 'hips', parent: null, pos: [0, 0.94, 0] },
  { name: 'spine', parent: 'hips', pos: [0, 0.12, 0] },
  { name: 'chest', parent: 'spine', pos: [0, 0.2, 0] },
  { name: 'head', parent: 'chest', pos: [0, 0.4, 0] },
  { name: 'armL', parent: 'chest', pos: [0.33, 0.3, 0] },
  { name: 'forearmL', parent: 'armL', pos: [0, -0.3, 0] },
  { name: 'armR', parent: 'chest', pos: [-0.33, 0.3, 0] },
  { name: 'forearmR', parent: 'armR', pos: [0, -0.3, 0] },
  { name: 'legL', parent: 'hips', pos: [0.13, -0.08, 0] },
  { name: 'shinL', parent: 'legL', pos: [0, -0.42, 0] },
  { name: 'legR', parent: 'hips', pos: [-0.13, -0.08, 0] },
  { name: 'shinR', parent: 'legR', pos: [0, -0.42, 0] },
];

// The same few finishes repeat across the shell, joints and illuminated pixels.
const shell = 0xe6e6ff, enamel = 0x8965fa, trim = 0x52577d, joint = 0x28283f;
const glass = 0x111429, glow = 0x64ffed, beacon = 0xff866d;
const PARTS: PartDef[] = [
  { bone: 'hips', size: [0.41, 0.19, 0.27], offset: [0, 0, 0], color: trim, bevel: 0.044 },
  { bone: 'hips', size: [0.18, 0.09, 0.04], offset: [0, 0.01, 0.135], color: joint, bevel: 0.01 },
  { bone: 'spine', size: [0.32, 0.25, 0.22], offset: [0, 0.09, 0], color: joint, bevel: 0.025 },
  { bone: 'spine', size: [0.33, 0.07, 0.24], offset: [0, 0.07, 0], color: trim, bevel: 0.014 },
  { bone: 'chest', size: [0.46, 0.38, 0.31], offset: [0, 0.18, 0], color: enamel, bevel: 0.055 },
  { bone: 'chest', size: [0.4, 0.18, 0.07], offset: [0, 0.22, 0.14], color: shell, bevel: 0.03 },
  { bone: 'chest', size: [0.14, 0.115, 0.035], offset: [0, 0.22, 0.18], color: glass, bevel: 0.013 },
  { bone: 'chest', size: [0.04, 0.08, 0.01], offset: [0, 0.22, 0.2], color: glow },
  { bone: 'chest', size: [0.08, 0.04, 0.01], offset: [0, 0.22, 0.2], color: glow },
  { bone: 'chest', size: [0.31, 0.27, 0.13], offset: [0, 0.18, -0.19], color: trim, bevel: 0.035 },
  { bone: 'chest', size: [0.18, 0.035, 0.012], offset: [0, 0.22, -0.256], color: glow },
  { bone: 'chest', size: [0.19, 0.12, 0.17], offset: [0, 0.39, 0], color: joint, bevel: 0.016 },
  { bone: 'head', size: [0.4, 0.29, 0.335], offset: [0, 0.155, 0], color: shell, bevel: 0.049 },
  { bone: 'head', size: [0.36, 0.18, 0.085], offset: [0, 0.155, 0.143], color: glass, bevel: 0.036 },
  { bone: 'head', size: [0.022, 0.116, 0.022], offset: [0.095, 0.35, -0.05], color: trim },
  { bone: 'head', size: [0.056, 0.056, 0.056], offset: [0.095, 0.415, -0.05], color: beacon, bevel: 0.01 },
];

for (const side of ['L', 'R']) {
  const sign = side === 'L' ? 1 : -1;
  const arm = 'arm' + side, forearm = 'forearm' + side, leg = 'leg' + side, shin = 'shin' + side;
  PARTS.push(
    { bone: 'head', size: [0.042, 0.082, 0.012], offset: [sign * 0.075, 0.16, 0.186], color: glow, bevel: 0.005 },
    { bone: 'head', size: [0.048, 0.135, 0.14], offset: [sign * 0.208, 0.15, -0.01], color: enamel, bevel: 0.017 },
    { bone: arm, size: [0.135, 0.33, 0.14], offset: [0, -0.143, 0], color: joint, bevel: 0.027 },
    { bone: arm, size: [0.21, 0.185, 0.24], offset: [0, -0.02, 0], color: shell, bevel: 0.043 },
    { bone: arm, size: [0.035, 0.07, 0.14], offset: [sign * 0.102, -0.02, 0], color: enamel, bevel: 0.012 },
    { bone: forearm, size: [0.123, 0.335, 0.128], offset: [0, -0.145, 0], color: trim, bevel: 0.022 },
    { bone: forearm, size: [0.177, 0.205, 0.195], offset: [0, -0.125, 0], color: enamel, bevel: 0.028 },
    { bone: forearm, size: [0.179, 0.035, 0.195], offset: [0, -0.17, 0], color: shell, bevel: 0.009 },
    { bone: forearm, size: [0.132, 0.132, 0.157], offset: [0, -0.303, 0.012], color: joint, bevel: 0.028 },
    { bone: leg, size: [0.16, 0.46, 0.16], offset: [0, -0.202, 0], color: joint, bevel: 0.028 },
    { bone: leg, size: [0.187, 0.235, 0.192], offset: [0, -0.16, 0], color: shell, bevel: 0.032 },
    { bone: shin, size: [0.14, 0.405, 0.15], offset: [0, -0.19, 0], color: joint, bevel: 0.02 },
    { bone: shin, size: [0.183, 0.29, 0.201], offset: [0, -0.166, 0], color: enamel, bevel: 0.032 },
    { bone: shin, size: [0.12, 0.122, 0.065], offset: [0, -0.025, 0.09], color: trim, bevel: 0.019 },
    { bone: shin, size: [0.204, 0.104, 0.306], offset: [0, -0.372, 0.04], color: shell, bevel: 0.03 },
    { bone: shin, size: [0.209, 0.05, 0.317], offset: [0, -0.415, 0.04], color: joint, bevel: 0.011 },
  );
}

// The rest pose is a relaxed A-pose: arms a little away from the body.
const REST_Z: Record<string, number> = { armL: 0.22, armR: -0.22 };

export function buildSampleRig(): SampleRig {
  const root = new THREE.Group();
  root.name = 'sample-character';

  const bones: THREE.Bone[] = [];
  const boneByName: Record<string, THREE.Bone> = {};
  const restRotation: SampleRig['restRotation'] = {};
  const restPosition: SampleRig['restPosition'] = {};

  for (const def of BONES) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.pos[0], def.pos[1], def.pos[2]);
    const z = REST_Z[def.name] ?? 0;
    bone.rotation.set(0, 0, z);
    const parent = def.parent ? boneByName[def.parent] : root;
    parent.add(bone);
    bones.push(bone);
    boneByName[def.name] = bone;
    restRotation[def.name] = { x: 0, y: 0, z };
    restPosition[def.name] = { x: def.pos[0], y: def.pos[1], z: def.pos[2] };
  }

  const meshes: THREE.Mesh[] = [];
  const meshByBone: Record<string, THREE.Mesh[]> = {};
  const materials = new Map<number, THREE.MeshStandardMaterial>();

  for (const part of PARTS) {
    let material = materials.get(part.color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: part.color,
        roughness: part.color === glass ? 0.22 : 0.48,
        metalness: part.color === trim ? 0.4 : 0.1,
        emissive: part.color === glow || part.color === beacon ? part.color : 0,
        emissiveIntensity: 0.9,
      });
      materials.set(part.color, material);
    }
    const geometry =
      part.bevel
        ? new RoundedBoxGeometry(...part.size, 1, part.bevel)
        : new THREE.BoxGeometry(...part.size);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(part.offset[0], part.offset[1], part.offset[2]);
    mesh.name = part.bone + '-part';
    boneByName[part.bone].add(mesh);
    meshes.push(mesh);
    (meshByBone[part.bone] ??= []).push(mesh);
  }

  return { root, bones, boneByName, meshes, meshByBone, restRotation, restPosition };
}

/** A walk cycle as a pure function of phase, so a scrubber can drive it. */
export function poseWalk(rig: SampleRig, phase: number) {
  const t = phase * Math.PI * 2;
  const swing = Math.sin(t);

  const rot = (name: string, x: number, y = 0) => {
    const bone = rig.boneByName[name];
    const rest = rig.restRotation[name];
    bone.rotation.set(rest.x + x, rest.y + y, rest.z);
  };

  const hips = rig.boneByName.hips;
  const restY = rig.restPosition.hips.y;
  hips.position.y = restY - 0.03 + Math.abs(Math.cos(t)) * 0.04;
  rot('hips', 0.05, swing * 0.06);
  rot('spine', 0.04, -swing * 0.05);
  rot('chest', 0.03, -swing * 0.08);
  rot('head', -0.06, swing * 0.04);

  // Legs swing opposite each other; the knee bends while the leg comes
  // forward, which is what makes it read as a walk and not a scissor.
  rot('legL', -swing * 0.55);
  rot('shinL', 0.1 + Math.max(0, -Math.sin(t - 0.7)) * 0.85);
  rot('legR', swing * 0.55);
  rot('shinR', 0.1 + Math.max(0, Math.sin(t - 0.7)) * 0.85);

  rot('armL', swing * 0.45);
  rot('forearmL', -0.25 - Math.max(0, -swing) * 0.3);
  rot('armR', -swing * 0.45);
  rot('forearmR', -0.25 - Math.max(0, swing) * 0.3);
}

export function resetPose(rig: SampleRig) {
  for (const bone of rig.bones) {
    const r = rig.restRotation[bone.name];
    const p = rig.restPosition[bone.name];
    bone.rotation.set(r.x, r.y, r.z);
    bone.position.set(p.x, p.y, p.z);
  }
}

export function modelStats(rig: SampleRig): ModelStats {
  let triangles = 0;
  let vertices = 0;
  const materials = new Set<THREE.Material>();
  for (const mesh of rig.meshes) {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    vertices += position.count;
    triangles += Math.round((index ? index.count : position.count) / 3);
    materials.add(mesh.material as THREE.Material);
  }
  return {
    triangles,
    vertices,
    meshes: rig.meshes.length,
    materials: materials.size,
    bones: rig.bones.length,
  };
}

export const SAMPLE_BONE_NAMES = BONES.map((b) => b.name);
