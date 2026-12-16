import test from 'node:test'
import assert from 'node:assert/strict'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createProp, defaultProp, glb, propSchema, validateProp } from '../game/prop.mjs'

test('prop designs accept only the five bounded model inputs', () => {
  assert.deepEqual(validateProp(defaultProp), defaultProp)
  assert.deepEqual(propSchema.required, Object.keys(defaultProp))
  for (const color of propSchema.properties.color.enum) {
    assert.equal(validateProp({ ...defaultProp, color }).color, color)
  }
  for (const input of [null, [], {}, Object.create(defaultProp)]) {
    assert.throws(() => validateProp(input), TypeError)
  }
  for (const patch of [
    { style: 'constructor' }, { color: '__proto__' }, { url: 'mesh.glb' }, { rings: -1 },
    { height: NaN }, { height: Infinity }, { height: '3' }, { height: 3.6 },
    { segments: 4.5 }, { segments: 999 }, { rings: 4 }, { rings: undefined },
  ]) {
    assert.throws(() => createProp({ ...defaultProp, ...patch }), TypeError)
  }
})

test('all silhouettes stay grounded, within the roadside footprint and low poly', () => {
  for (const style of propSchema.properties.style.enum) {
    for (const [segments, rings, height] of [[4, 0, 2.5], [6, 2, 3], [8, 3, 3.5]]) {
      const group = createProp({ ...defaultProp, style, segments, rings, height })
      assert.ok(group.isGroup)
      assert.equal(group.children.length, 3)
      let low = Infinity, high = -Infinity, triangles = 0
      for (const { geometry } of group.children) {
        const { position, normal, color } = geometry.attributes
        triangles += position.count / 3
        if (color) assert.equal(position.count, color.count)
        for (let i = 0; i < position.count; i++) {
          const y = position.getY(i)
          low = Math.min(low, y)
          high = Math.max(high, y)
          assert.ok(Math.hypot(position.getX(i), position.getZ(i)) <= 1)
          assert.ok(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) > .999)
        }
      }
      assert.equal(low, 0)
      assert.equal(high, height)
      assert.ok(triangles < 1500)
    }
  }
})

test('a self-contained GLB loads with the same geometry and colors as the game', async () => {
  const design = { ...defaultProp, style: 'orb', color: 'gold', rings: 1 }
  const bytes = await glb(design)
  assert.deepEqual(bytes, await glb(design))
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '')
  const meshes = []
  scene.traverse(node => { if (node.isMesh) meshes.push(node) })
  assert.equal(meshes.length, 3)
  for (const { material, geometry } of createProp(design).children) {
    const loaded = meshes.find(mesh => mesh.material.name === material.name)
    assert.deepEqual(loaded.material.emissive, material.emissive)
    for (const [key, attr] of Object.entries(geometry.attributes)) {
      assert.deepEqual(loaded.geometry.attributes[key].array, attr.array)
    }
  }
})
