// Supply your project's THREE namespace and an async (id) => Object3D loader.
// Use SkeletonUtils.clone for skinned templates. Each instance must have its own skeleton.
export function fitGear(T, actor, gear) {
  const joints=new Map()
  actor.traverse(n=>{ if(n.isBone) joints.set(n.name,n) })
  if (!joints.size) throw Error('Target has no skeleton.')
  const meshes=[]
  gear.updateMatrixWorld(true)
  gear.traverse(n=>{ if(n.isSkinnedMesh) meshes.push(n) })
  if(!meshes.length) throw Error('Equipment has no skinned mesh.')
  for(const mesh of meshes){
    const bones=mesh.skeleton.bones.map(b=>{
      if(!joints.has(b.name))throw Error('Equipment requires joint '+b.name)
      return joints.get(b.name)
    })
    const skeleton=new T.Skeleton(bones,mesh.skeleton.boneInverses.map(m=>m.clone()))
    const transform=mesh.matrixWorld.clone()
    actor.add(mesh)
    transform.decompose(mesh.position,mesh.quaternion,mesh.scale)
    mesh.bind(skeleton,mesh.bindMatrix.clone())
  }
}
export function createWorld(T, world, templates, clone = model => model.clone(true)) {
  const root = new T.Group(), nodes = new Map(), missing = new Set(), materials = new Map()
  root.name = 'Ultra World ' + world.settings.seed
  const cube = new T.BoxGeometry()
  const {steps, pixel, ppu, elevation} = world.camera
  const tune = material => {
    if (material.map && pixel) {
      material.map.magFilter = material.map.minFilter = T.NearestFilter
      material.map.generateMipmaps = false
      material.map.needsUpdate = true
    }
    if (steps) {
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>',
          '#include <colorspace_fragment>\ngl_FragColor.rgb = floor(gl_FragColor.rgb * '+(steps-1)+'.0 + 0.5) / '+(steps-1)+'.0;')
      }
      material.customProgramCacheKey = () => 'ultra'+steps
    }
    return material
  }
  let lights = 0
  for (const p of world.items) {
    const group = new T.Group()
    group.name = p.key
    group.userData.placement = p
    group.position.set(p.x,p.y,p.z)
    group.rotation.y = p.turn*Math.PI/4
    root.add(group)
    nodes.set(p.key,group)
    const model = templates.get(p.id)
    if (model) {
      const actor=clone(model)
      for(const id of world.settings.loadouts?.[p.id]??[]){
        if(templates.has(id))fitGear(T,actor,clone(templates.get(id)))
        else missing.add(id)
      }
      group.add(actor)
    }
    if (p.id && !model) missing.add(p.id)
    for (const b of p.id && !model ? [{x:0,y:p.h/2,z:0,w:p.w,h:p.h,d:p.d,color:'#fd5189'}] : p.parts) {
      const key = b.color + b.glow
      if (!materials.has(key)) materials.set(key, tune(new T.MeshStandardMaterial({
        color:b.color,emissive:b.glow ? b.color : 0,emissiveIntensity:b.glow ? .7 : 0,roughness:.88
      })))
      const mesh = new T.Mesh(cube,materials.get(key))
      mesh.position.set(b.x,b.y,b.z)
      mesh.scale.set(b.w,b.h,b.d)
      group.add(mesh)
    }
    group.traverse(mesh => {
      if (!mesh.isMesh) return
      for (const m of [].concat(mesh.material)) tune(m)
      mesh.castShadow = p.kind!=='floor'
      mesh.receiveShadow = true
    })
    if (p.id==='lamppost_a' && world.settings.time!=='day' && lights++<6) {
      const lamp = new T.PointLight(0xffb565,10,7)
      lamp.position.y = 2.95
      group.add(lamp)
    }
  }
  const sky = new T.HemisphereLight(0xe6edff,0xd6adbd,world.ambient*1.65)
  const sun = new T.DirectionalLight(world.settings.time==='day'?0xfff6df:0xffc397,world.ambient*2.3)
  sun.position.set(-12,18,9)
  const d = world.half*1.55
  Object.assign(sun.shadow.camera,{left:-d,right:d,top:d,bottom:-d,far:150})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.set(1024,1024)
  sun.position.multiplyScalar(3)
  sun.shadow.bias = -.0005
  sun.castShadow = true
  root.add(sky,sun)
  let precipitation
  if (world.settings.weather!=='clear') {
    let seed = world.settings.seed
    const rand = () => ((seed = Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
    const vertices = new Float32Array(1800*3)
    for (let i=0;i<vertices.length;i+=3) {
      vertices[i]=(rand()-.5)*world.half*2
      vertices[i+1]=rand()*15
      vertices[i+2]=(rand()-.5)*world.half*2
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(vertices,3))
    precipitation = new T.Points(geo,new T.PointsMaterial({size:world.settings.weather==='rain'?1:2,color:0xddefff,transparent:true,opacity:.78,sizeAttenuation:false}))
    root.add(precipitation)
  }
  function tick(dt) {
    if (!precipitation) return
    const position = precipitation.geometry.attributes.position
    for (let i=1;i<position.array.length;i+=3)
      position.array[i]=(position.array[i]+15-dt*(world.settings.weather==='rain'?11:1.8))%15
    position.needsUpdate = true
  }
  function frame(camera,width,height,focus=new T.Vector3(0,1,0),turn=world.camera.turn,zoom=1) {
    const angle=turn*Math.PI/4, tilt=elevation*Math.PI/180
    const h=height/(ppu*zoom), w=width/(ppu*zoom)
    Object.assign(camera,{left:-w/2,right:w/2,top:h/2,bottom:-h/2,near:.01,far:500})
    const forward=new T.Vector3(Math.sin(angle)*Math.cos(tilt),Math.sin(tilt),Math.cos(angle)*Math.cos(tilt))
    const right=new T.Vector3(Math.cos(angle),0,-Math.sin(angle))
    camera.up.crossVectors(forward,right)
    const center=focus.clone()
    if (pixel) for(const axis of [right,camera.up]){
      const offset=focus.dot(axis)*ppu*zoom
      center.addScaledVector(axis,(Math.round(offset)-offset)/(ppu*zoom))
    }
    camera.position.copy(center).addScaledVector(forward,120)
    camera.lookAt(center)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function dispose() {
    sun.shadow.dispose()
    cube.dispose()
    for(const m of materials.values()) m.dispose()
    precipitation?.geometry.dispose()
    precipitation?.material.dispose()
    root.removeFromParent()
  }
  return {root,nodes,frame,tick,dispose,missing:[...missing]}
}

export function playMotion(mixer, animation, clip, unitsPerSecond, T, onBeat=()=>{}) {
  const rate=clip.speed>0 ? Math.max(0,unitsPerSecond)/clip.speed : 1
  const action=mixer.clipAction(animation).reset()
  action.setLoop(clip.loop?T.LoopRepeat:T.LoopOnce,clip.loop?Infinity:1)
  action.timeScale=rate
  action.clampWhenFinished=!clip.loop
  action.play()
  let time=-1e-6
  return {action,rate,update(dt){
    mixer.update(dt)
    const end=Math.max(0,time)+dt*rate
    if (clip.duration>0) for(const e of clip.events){
      let at=e.time
      if (clip.loop && time>=at) at+=(1+Math.floor((time-at)/clip.duration))*clip.duration
      for(;at>time&&at<=end;at+=clip.duration){
        onBeat(e.name)
        if(!clip.loop)break
      }
    }
    time=end
  }}
}
