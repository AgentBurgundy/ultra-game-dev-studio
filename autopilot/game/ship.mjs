import * as THREE from 'three'

// Cross sections run from nose to tail (+Z). Pack the mirrored parts and
// their trim into three meshes so the number of panels doesn't cost draws.
export function createShip() {
  const ship = new THREE.Group()
  const hull = [], lights = [], plume = []
  const white = 0xfff6e6, ice = 0xb8d7f5, red = 0xff4025, vermilion = 0xff722e
  const steel = 0x5961a5, navy = 0x222554, carbon = 0x0b0c25
  const pearl = [white, ice, steel, navy, carbon, navy, steel, ice]
  const graphite = [steel, navy, navy, carbon, carbon, carbon, navy, navy]
  const flare = [vermilion, red, red, navy, carbon, navy, red, red]

  function slice([z, x, w, low, high], mirror) {
    const cut = (high - low) * 0.26
    return [
      [w*.64, high], [-w*.64, high], [-w, high-cut], [-w, low+cut],
      [-w*.64, low], [w*.64, low], [w, low+cut], [w, high-cut]
    ].map(([dx,y]) => [(x+dx)*mirror, y, z])
  }

  function loft(target, mirror, paint, sections, opacity = []) {
    const rings = sections.map(s => slice(s, mirror))
    const tri = (a,b,c,color) => target.push([a, mirror > 0 ? b : c, mirror > 0 ? c : b, color])
    for (let r=0; r<rings.length; r++) {
      const ring = rings[r].map(p => [...p, opacity[r] ?? 1])
      if (r === 0 || r === rings.length-1) {
        for (let i=1; i<7; i++) {
          tri(ring[0], ring[r ? i : i+1], ring[r ? i+1 : i], paint[0] ?? paint)
        }
      }
      if (!r) continue
      const prev = rings[r-1].map(p => [...p, opacity[r-1] ?? 1])
      for (let i=0; i<8; i++) {
        const j = (i+1)%8, color = paint[i] ?? paint
        tri(prev[i], prev[j], ring[j], color)
        tri(prev[i], ring[j], ring[i], color)
      }
    }
  }

  // Each station is [z, lateral center, half width, base, crown].
  loft(hull, 1, pearl, [
    [-1.14,0,.025,-.08,-.035], [-.38,0,.225,-.145,.092],
    [.05,0,.273,-.18,.134], [.55,0,.219,-.125,.091], [.76,0,.142,-.09,.026]
  ])
  loft(hull, 1, carbon, [
    [-.74,0,.028,-.018,.04], [-.16,0,.177,.046,.234],
    [.114,0,.172,.086,.267], [.405,0,.106,.084,.128]
  ])
  loft(lights, 1, [0x64fdfb,0x10bad9,0x105994,0x11376b,0x0c1440,0x11376b,0x105994,0x10bad9], [
    [-.688,0,.022,.035,.062], [-.135,0,.15,.122,.249],
    [.116,0,.15,.15,.282], [.333,0,.097,.14,.181]
  ])
  loft(hull, 1, flare, [[.326,0,.063,.1,.19],[.55,0,.038,.056,.107],[.764,0,.018,.011,.033]])
  loft(hull, 1, graphite, [[.7,0,.144,-.086,.02],[.835,0,.108,-.086,-.003]])
  loft(lights, 1, 0xff3731, [[.835,0,.087,-.051,-.024],[.84,0,.086,-.051,-.024]])

  for (const side of [-1,1]) {
    // Swept wings with separate outer nacelles.
    loft(hull, side, graphite, [
      [-.545,.138,.047,-.092,-.018], [.073,.37,.322,-.114,.05],
      [.46,.406,.287,-.107,.044], [.843,.61,.123,-.046,.015]
    ])
    loft(hull, side, pearl, [
      [-.435,.17,.018,-.007,.027],[.126,.363,.19,.024,.098],
      [.422,.422,.178,.025,.081],[.735,.567,.083,.008,.044]
    ])
    loft(hull, side, flare, [
      [-.36,.19,.017,.025,.042],[.118,.355,.044,.068,.103],
      [.431,.376,.034,.051,.087],[.589,.456,.017,.048,.065]
    ])
    loft(hull, side, pearl, [
      [-.575,.334,.013,-.046,.025],[-.015,.488,.116,-.135,.148],
      [.513,.565,.177,-.169,.165],[.78,.588,.15,-.145,.119]
    ])
    loft(hull, side, graphite, [
      [.677,.585,.144,-.152,.093],[.824,.598,.16,-.163,.112],
      [.966,.605,.136,-.15,.093]
    ])
    loft(hull, side, red, [[.787,.598,.166,-.157,.117],[.826,.598,.166,-.157,.117]])
    loft(hull, side, carbon, [[.963,.605,.123,-.137,.081],[1.004,.605,.123,-.137,.081]])
    loft(lights, side, 0x00d8ff, [[1.002,.605,.109,-.119,.064],[1.026,.605,.107,-.119,.064]])
    loft(lights, side, 0xe1ffff, [[1.026,.605,.082,-.091,.036],[1.033,.605,.08,-.091,.036]])
    loft(plume, side, 0x00bbff, [
      [1.01,.605,.137,-.145,.089],[1.24,.605,.113,-.108,.065],[2.085,.605,.019,-.036,-.02]
    ], [.55,.26,0])
    loft(plume, side, 0x74ffff, [
      [1.032,.605,.08,-.09,.036],[1.22,.605,.044,-.064,.006],[1.74,.605,.004,-.032,-.025]
    ], [.78,.36,0])
    // Outboard stabilizers, inset on the top of each engine.
    loft(hull, side, flare, [
      [.032,.534,.026,.063,.109],[.472,.665,.056,.094,.207],
      [.89,.788,.037,.025,.332],[.982,.806,.019,.078,.321]
    ])
    loft(lights, side, 0xffac59, [[.88,.787,.018,.314,.334],[.986,.806,.013,.304,.325]])
    for (let i=0; i<3; i++) {
      const z = .315 + i*.09
      loft(hull, side, navy, [[z,.52,.051,.14,.17],[z+.033,.52,.051,.14,.17]])
    }
  }

  function finish(faces, material, alpha = false) {
    const positions=[], colors=[], color = new THREE.Color()
    for (const [a,b,c,tint] of faces) {
      color.setHex(tint)
      for (const [x,y,z,opacity] of [a,b,c]) {
        positions.push(x,y,z)
        colors.push(color.r,color.g,color.b)
        if (alpha) colors.push(opacity)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,alpha?4:3))
    geometry.computeVertexNormals()
    ship.add(new THREE.Mesh(geometry,material))
  }
  finish(hull, new THREE.MeshStandardMaterial({vertexColors:true,metalness:.16,roughness:.43}))
  finish(lights, new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false}))
  finish(plume, new THREE.MeshBasicMaterial({
    vertexColors:true, transparent:true, depthWrite:false,
    toneMapped:false, blending:THREE.AdditiveBlending
  }), true)
  return ship
}
