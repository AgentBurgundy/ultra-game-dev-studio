import * as THREE from 'three';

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
  shape?: 'box' | 'cyl';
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

const PARTS: PartDef[] = [
  { bone: 'hips', size: [0.4, 0.2, 0.26], offset: [0, 0, 0], color: 0x3b4252 },
  { bone: 'spine', size: [0.32, 0.2, 0.22], offset: [0, 0.1, 0], color: 0x4c566a },
  { bone: 'chest', size: [0.5, 0.38, 0.3], offset: [0, 0.19, 0], color: 0x6ea8ff },
  { bone: 'chest', size: [0.3, 0.12, 0.04], offset: [0, 0.22, 0.16], color: 0x1b2430 },
  { bone: 'head', size: [0.3, 0.26, 0.28], offset: [0, 0.13, 0], color: 0xe5e9f0 },
  { bone: 'head', size: [0.24, 0.08, 0.02], offset: [0, 0.15, 0.15], color: 0x1b2430 },
  { bone: 'head', size: [0.03, 0.16, 0.03], offset: [0, 0.33, 0], color: 0xf0705f, shape: 'cyl' },
  { bone: 'armL', size: [0.12, 0.3, 0.12], offset: [0, -0.15, 0], color: 0x4c566a },
  { bone: 'forearmL', size: [0.1, 0.28, 0.1], offset: [0, -0.14, 0], color: 0x8b5cf6 },
  { bone: 'armR', size: [0.12, 0.3, 0.12], offset: [0, -0.15, 0], color: 0x4c566a },
  { bone: 'forearmR', size: [0.1, 0.28, 0.1], offset: [0, -0.14, 0], color: 0x8b5cf6 },
  { bone: 'legL', size: [0.15, 0.42, 0.15], offset: [0, -0.21, 0], color: 0x4c566a },
  { bone: 'shinL', size: [0.13, 0.4, 0.13], offset: [0, -0.2, 0], color: 0x6ea8ff },
  { bone: 'shinL', size: [0.16, 0.07, 0.26], offset: [0, -0.4, 0.05], color: 0x2e3440 },
  { bone: 'legR', size: [0.15, 0.42, 0.15], offset: [0, -0.21, 0], color: 0x4c566a },
  { bone: 'shinR', size: [0.13, 0.4, 0.13], offset: [0, -0.2, 0], color: 0x6ea8ff },
  { bone: 'shinR', size: [0.16, 0.07, 0.26], offset: [0, -0.4, 0.05], color: 0x2e3440 },
];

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
        roughness: 0.55,
        metalness: 0.15,
        flatShading: true,
      });
      materials.set(part.color, material);
    }
    const geometry =
      part.shape === 'cyl'
        ? new THREE.CylinderGeometry(part.size[0] / 2, part.size[0] / 2, part.size[1], 8)
        : new THREE.BoxGeometry(part.size[0], part.size[1], part.size[2]);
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
