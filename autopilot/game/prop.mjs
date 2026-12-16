import * as THREE from 'three'

const palette = {
  cyan: 0x35efff, mint: 0x49ffae, coral: 0xff4670, violet: 0xac78ff, gold: 0xffbd38,
}
export const defaultProp = Object.freeze({
  style: 'spire', color: 'cyan', height: 3, segments: 6, rings: 2,
})
export const propSchema = {
  type: 'object', additionalProperties: false, required: Object.keys(defaultProp),
  properties: {
    style: { type: 'string', enum: ['spire', 'crown', 'orb'] },
    color: { type: 'string', enum: Object.keys(palette) },
    height: { type: 'number', minimum: 2.5, maximum: 3.5 },
    segments: { type: 'integer', minimum: 4, maximum: 8 },
    rings: { type: 'integer', minimum: 0, maximum: 3 },
  },
}

// Only the five bounded JSON values enter the geometry builder.
export function validateProp(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Reflect.ownKeys(input).length !== propSchema.required.length) {
    throw new TypeError('Expected a prop with style, color, height, segments and rings')
  }
  const design = {}
  for (const [key, rule] of Object.entries(propSchema.properties)) {
    const value = Object.getOwnPropertyDescriptor(input, key)?.value
    if (rule.enum ? !rule.enum.includes(value) :
      !Number.isFinite(value) || value < rule.minimum || value > rule.maximum ||
      (rule.type === 'integer' && !Number.isInteger(value))) {
      throw new TypeError('Invalid prop ' + key)
    }
    design[key] = value
  }
  return design
}

// Bake the tower into three batches, so every instance has the same draw cost.
export function createProp(design = defaultProp) {
  const { style, color, height, segments, rings } = validateProp(design)
  const body = [], lights = [], markers = [], paint = []
  const navy = new THREE.Color(0x202449), steel = new THREE.Color(0x556696)
  const silver = new THREE.Color(0xa4bedf)
  const step = Math.PI * 2 / segments

  function triangle(finish, a, b, c) {
    const target = finish.isColor ? body : finish
    target.push(...a, ...b, ...c)
    if (target === body) {
      for (let i = 0; i < 3; i++) paint.push(finish.r, finish.g, finish.b)
    }
  }

  // Revolve each [radius, elevation, finish] section around Y. A zero
  // radius closes the profile without leaving a degenerate triangle.
  function lathe(...profile) {
    for (let i = 0; i < segments; i++) {
      const point = (angle, r, y) => [r * Math.sin(angle), y, r * Math.cos(angle)]
      const a = step * (i - .5), b = a + step
      for (let j = 1; j < profile.length; j++) {
        const [r, y] = profile[j - 1], [s, z, finish] = profile[j]
        const p = point(a, r, y), q = point(b, s, z)
        if (r) triangle(finish, p, point(b, r, y), q)
        if (s) triangle(finish, p, q, point(a, s, z))
      }
    }
  }

  // One strut per side. Its end radii set the lean of the strut.
  function struts(finish, width, depth, r0, y0, r1, y1) {
    for (let i = 0; i < segments; i++) {
      const c = Math.cos(i * step), s = Math.sin(i * step)
      function corners(r, y) {
        return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([u, v]) => {
          const x = u * width / 2, z = r + v * depth / 2
          return [c*x + s*z, y, c*z - s*x]
        })
      }
      const bottom = corners(r0, y0), top = corners(r1, y1)
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4
        triangle(finish, bottom[j], bottom[k], top[k])
        triangle(finish, bottom[j], top[k], top[j])
      }
      triangle(finish, bottom[0], bottom[2], bottom[1])
      triangle(finish, bottom[0], bottom[3], bottom[2])
      triangle(finish, top[0], top[1], top[2])
      triangle(finish, top[0], top[2], top[3])
    }
  }

  // Chamfered footing, recessed energy column and shoulder.
  lathe([0, 0], [.72, 0, navy], [.72, .09, steel], [.64, .15, silver],
    [.64, .19, lights], [.64, .23, navy], [.45, .39, steel], [.36, .39, navy],
    [.36, .51, markers], [.31, .56, silver], [.24, 1.64, navy],
    [.34, 1.72, steel], [.34, 1.78, lights], [.44, 1.82, navy],
    [.44, 1.93, steel], [.33, 1.99, silver], [0, 1.99, navy])
  struts(steel, .24, .19, .60, .10, .31, .68)
  struts(lights, .065, .03, .63, .26, .47, .58)
  const face = Math.cos(step / 2)
  struts(silver, .135, .055, .31*face, .56, .24*face, 1.64)
  struts(lights, .076, .025, .31*face + .03, .56, .24*face + .03, 1.64)
  for (let i = 0; i < rings; i++) {
    const y = 1.13 + (i - (rings - 1) / 2) * .26
    const r = .68 - i * .07
    lathe([r-.08, y], [r, y, steel], [r, y+.045, lights],
      [r-.08, y+.045, silver], [r-.08, y, navy])
  }

  if (style === 'spire') {
    lathe([.28, 1.97], [.30, 2.27, lights], [.16, 2.67, lights],
      [.12, 2.71, silver], [0, 3, markers])
    struts(steel, .15, .12, .31, 1.90, .46, 2.22)
    struts(silver, .15, .12, .46, 2.22, .18, 2.74)
    struts(lights, .064, .025, .51, 2.24, .28, 2.67)
  } else if (style === 'crown') {
    lathe([0, 2.07], [.34, 2.50, lights], [.34, 2.56, markers], [0, 3, lights])
    struts(steel, .2, .155, .28, 1.88, .66, 2.58)
    struts(lights, .09, .04, .44, 2.02, .73, 2.56)
    struts(silver, .2, .155, .66, 2.58, .68, 2.75)
    struts(markers, .18, .131, .68, 2.75, .69, 2.83)
  } else {
    lathe([0, 2.04], [.28, 2.12, steel], [.45, 2.33, lights],
      [.48, 2.50, lights], [.45, 2.71, lights], [.28, 2.92, lights], [0, 3, silver])
    lathe([.59, 2.46], [.82, 2.46, navy], [.82, 2.52, markers],
      [.72, 2.56, steel], [.59, 2.56, silver], [.59, 2.46, lights])
  }

  const group = new THREE.Group()
  group.name = 'Relay ' + style
  function batch(name, positions, options) {
    const geometry = new THREE.BufferGeometry()
    for (let i = 1; i < positions.length; i += 3) positions[i] *= height / 3
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    if (positions === body) geometry.setAttribute('color', new THREE.Float32BufferAttribute(paint, 3))
    geometry.computeVertexNormals()
    const material = new THREE.MeshStandardMaterial({ name, ...options })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    group.add(mesh)
  }
  batch('Alloy', body, { vertexColors: true, metalness: .32, roughness: .48, emissive: 0x0c1430 })
  batch('Pulse', lights, { color: 0x223444, emissive: palette[color], toneMapped: false })
  batch('Signal', markers, {
    color: 0x241523, emissive: color === 'coral' ? palette.cyan : palette.coral, toneMapped: false,
  })
  return group
}

// Our meshes only have unindexed float triples and opaque PBR materials.
// Encode those directly so the same export works in Node and a browser.
export async function glb(design = defaultProp) {
  const group = createProp(design)
  const primitives = [], materials = [], bufferViews = [], accessors = [], chunks = []
  let byteLength = 0
  for (const { geometry, material } of group.children) {
    geometry.computeBoundingBox()
    const attributes = {}
    for (const [name, attr] of Object.entries(geometry.attributes)) {
      const array = attr.array
      const index = accessors.length
      attributes[name === 'color' ? 'COLOR_0' : name.toUpperCase()] = index
      const accessor = { bufferView: index, componentType: 5126, count: attr.count, type: 'VEC3' }
      if (name === 'position') {
        accessor.min = geometry.boundingBox.min.toArray()
        accessor.max = geometry.boundingBox.max.toArray()
      }
      accessors.push(accessor)
      bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: array.byteLength, target: 34962 })
      chunks.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))
      byteLength += array.byteLength
    }
    primitives.push({ attributes, material: materials.length })
    materials.push({
      name: material.name,
      pbrMetallicRoughness: {
        baseColorFactor: [...material.color.toArray(), 1],
        metallicFactor: material.metalness, roughnessFactor: material.roughness,
      },
      emissiveFactor: material.emissive.toArray(),
    })
    geometry.dispose()
    material.dispose()
  }
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: group.name }], meshes: [{ primitives }],
    materials, accessors, bufferViews, buffers: [{ byteLength }],
  }))
  const padded = Math.ceil(json.length / 4) * 4
  const bytes = new Uint8Array(28 + padded + byteLength)
  const header = new DataView(bytes.buffer)
  header.setUint32(0, 0x46546c67, true) // glTF
  header.setUint32(4, 2, true)
  header.setUint32(8, bytes.length, true)
  header.setUint32(12, padded, true)
  header.setUint32(16, 0x4e4f534a, true) // JSON
  bytes.set(json, 20)
  bytes.fill(32, 20 + json.length, 20 + padded)
  header.setUint32(20 + padded, byteLength, true)
  header.setUint32(24 + padded, 0x004e4942, true) // BIN
  let offset = 28 + padded
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}
