import * as THREE from 'three'
import { createRun, defaults, gateCount, HZ, inputInterval, laneWidth, rng, tick, validTuning } from './sim.mjs'
import { createShip } from './ship.mjs'
import { createProp } from './prop.mjs'

function paint(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// Layer the far skyline into one background. The foreground towers, roadway,
// gates and the runner are actual 3D objects with independent parallax.
function dusk(c, w, h) {
  const random = rng(771)
  const gradient = c.createLinearGradient(0, 0, 0, h)
  for (const [at, color] of [[0, '#060b2b'], [.19, '#373186'], [.33, '#df558e'],
    [.4, '#f9987e'], [.48, '#462f86'], [1, '#061027']]) gradient.addColorStop(at, color)
  c.fillStyle = gradient
  c.fillRect(0, 0, w, h)
  for (let i = 0; i < 700; i++) {
    const size = random() ** 5 * h * .002 + .4
    c.fillStyle = 'rgba(213,236,255,' + random() + ')'
    c.fillRect(w * random(), h * random() * .34, size, size)
  }
  const x = w * .575, y = h * .187, r = Math.min(h * .124, w * .145)
  const halo = c.createRadialGradient(x, y, r * .7, x, y, r * 2.7)
  halo.addColorStop(0, '#ff7f54eb')
  halo.addColorStop(.5, '#fc537852')
  halo.addColorStop(1, '#f6418700')
  c.fillStyle = halo
  c.fillRect(0, 0, w, h)
  c.save()
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.clip()
  const sun = c.createLinearGradient(0, y - r, 0, y + r)
  sun.addColorStop(0, '#fff9b4')
  sun.addColorStop(.5, '#ffc367')
  sun.addColorStop(1, '#ff4780')
  c.fillStyle = sun
  c.fillRect(x-r, y-r, 2*r, r)
  for (let j = 0; j < 10; j++) c.fillRect(x-r, y+j*r*.1, 2*r, r*(.092-.006*j))
  c.restore()
  for (let layer = 0; layer < 3; layer++) {
    for (let left = 0; left < w;) {
      const width = Math.round((.008 + random()*.019) * h * (1 + layer*.45))
      const top = h * (.37 + layer*.035 - random() ** 2 * .12)
      c.fillStyle = ['#a24988', '#5f4089', '#352c72'][layer]
      c.fillRect(left, top, width, h)
      if (random() < .25) c.fillRect(left+width/2, top-h*.035, 1, h*.04)
      c.fillStyle = '#ffb88b88'
      for (let i = 0; i < 10; i++) c.fillRect(left + width*.7, top + random()*h*.12, width*.18, 1)
      left += Math.max(1, width + Math.round(random() * 3))
    }
  }
}

function asphalt(c, w, h) {
  c.fillStyle = '#0a0f29'
  c.fillRect(0, 0, w, h)
  const random = rng(47)
  for (let i = 0; i < 7000; i++) {
    c.fillStyle = random() < .5 ? '#45498c20' : '#01010340'
    c.fillRect(w*random(), h*random(), 2, random()*40)
  }
  for (let i = 0; i < 6; i++) {
    const x = w*i/5
    c.shadowColor = '#357bff'
    c.shadowBlur = 18
    c.fillStyle = '#528aec'
    c.fillRect(x-1.5, 0, 3, h)
    c.shadowBlur = 0
    c.fillStyle = '#badeff'
    c.fillRect(x-2, h*.2, 4, h*.15)
  }
  for (let i = 0; i < 4; i++) {
    c.fillStyle = '#282952'
    c.fillRect(0, h*i/4, w, 1.5)
  }
  for (let i = 0; i < 2; i++) {
    const edge = c.createLinearGradient(0, 0, w*.12, 0)
    edge.addColorStop(0, '#ed328f96')
    edge.addColorStop(1, '#982ac000')
    c.fillStyle = edge
    c.fillRect(0, 0, w*.12, h)
    c.fillStyle = '#ff97e2'
    c.fillRect(1, 0, 7, h)
    c.translate(w, 0)
    c.scale(-1, 1)
  }
}

function facade(c, w, h) {
  const random = rng(323)
  c.fillStyle = '#0e1337'
  c.fillRect(0, 0, w, h)
  const colors = ['#5f5cba', '#223971', '#59b7f5', '#344fbb', '#f684aa']
  for (let y = 16; y < h; y += 14) {
    const color = colors[Math.floor(random() * colors.length)]
    for (let x = 8; x < w-9; x += 12) {
      c.fillStyle = random() < .15 ? color : '#181e54'
      c.fillRect(x, y, 9, 5)
    }
  }
  c.fillStyle = '#ed4c9e'
  c.fillRect(0, 2, w, 3)
  c.fillStyle = '#3a59db'
  c.fillRect(w-4, 0, 3, h)
}

function makeTrack(scene, run, design) {
  const cyan = 0x58ffeb, pink = 0xff486f
  const box = new THREE.BoxGeometry()
  const material = options => new THREE.MeshBasicMaterial(options)
  const tile = paint(1024, 512, asphalt)
  tile.wrapT = THREE.RepeatWrapping
  tile.repeat.y = 10
  tile.anisotropy = 4
  const track = new THREE.Mesh(new THREE.PlaneGeometry(5 * laneWidth, 120), material({ map: tile }))
  track.position.z = -50
  track.rotation.x = -Math.PI / 2
  scene.add(track)
  const windows = paint(128, 512, facade)
  const towers = new THREE.InstancedMesh(box, material({ map: windows }), 100)
  const random = rng(97)
  const unit = new THREE.Object3D()
  const blocks = Array.from({length: towers.count}, (_, i) => {
    const height = 13 + random()**2 * 24
    const row = i % 4 < 2 ? 0 : 1
    return {
      x: (i % 2 ? 1 : -1) * (14 + random()*5 + row*8),
      z: Math.floor(i/4)*5 + random()*2,
      w: 2.6 + random()*3, h: height, d: 3 + random()*2,
    }
  })
  towers.frustumCulled = false
  scene.add(towers)
  const tower = createProp(design)
  const beacons = Array.from({length: 8}, (_, i) => {
    const beacon = i ? tower.clone() : tower
    beacon.position.x = (i % 2 ? 1 : -1) * 9.35
    scene.add(beacon)
    return beacon
  })
  const glow = paint(128,128,(c,w,h) => {
    const g = c.createRadialGradient(64,64,0,64,64,64)
    g.addColorStop(0,'#fff')
    g.addColorStop(.32,'#ffffff99')
    g.addColorStop(1,'#ffffff00')
    c.fillStyle = g
    c.fillRect(0,0,w,h)
  })
  const light = material({
    map: glow, color: cyan, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  })
  const lightPlane = new THREE.PlaneGeometry()
  const mesh = (parent, geo, mat, x, y, width, height, depth = 1) => {
    const part = new THREE.Mesh(geo, mat)
    parent.add(part)
    part.position.set(x, y, 0)
    part.scale.set(width, height, depth)
    return part
  }
  const gate = new THREE.Group()
  const arch = material({ color: cyan })
  const trim = material({ color: 0xe9fffa })
  const housing = material({ color: 0x12475f })
  const width = run.tuning.gateWidth / 100
  for (const sign of [-1, 1]) {
    const x = sign*(width/2 + .075)
    mesh(gate, box, housing, x, 1.38, .25, 2.76, .36)
    mesh(gate, box, arch, x, 1.42, .17, 2.84, .39)
    mesh(gate, box, trim, x, 1.42, .065, 2.84, .40)
    mesh(gate, lightPlane, light, x, 1.2, .94, 5.4).position.z = .21
    mesh(gate, box, arch, sign*.21, 2.25, .51,.115,.12).rotation.z = sign*.54
  }
  mesh(gate, box, arch, 0, 2.75, width+.3,.17,.3)
  mesh(gate, box, arch, 0, .025, width,.05,.3)
  mesh(gate, lightPlane, light, 0, .01, width*1.7, 6).rotation.x = -Math.PI / 2
  const barrier = new THREE.Group()
  const red = material({ color: pink })
  const dark = material({ color: 0x701342 })
  const warning = light.clone()
  warning.color.set(pink)
  const size = run.tuning.obstacleWidth / 100
  mesh(barrier, box, red, 0, .83, size, 1.66, .6)
  mesh(barrier, box, dark, 0, .83, size-.15, 1.51, .61)
  for (const dir of [-1,1]) {
    const mark = mesh(barrier, box, red, 0, .83, .12, 1.17, .1)
    mark.rotation.z = dir * .78
    mark.position.z = .31
  }
  mesh(barrier, lightPlane, warning, 0, .02, size*1.6, 5).rotation.x = -Math.PI / 2
  const portals = Array.from({length: 4}, (_, i) => {
    const frame = i ? gate.clone() : gate
    const blockers = [i ? barrier.clone() : barrier, barrier.clone()]
    scene.add(frame, ...blockers)
    return {frame, blockers}
  })
  return (distance, next) => {
    tile.offset.y = -distance / 12
    blocks.forEach(({x,z,w,h,d}, i) => {
      unit.position.set(x, h/2-12, (distance + z)%125-115)
      unit.scale.set(w,h,d)
      unit.updateMatrix()
      towers.setMatrixAt(i, unit.matrix)
    })
    towers.instanceMatrix.needsUpdate = true
    beacons.forEach((beacon, i) => {
      beacon.position.z = (distance+Math.floor(i/2)*24)%96 - 89
    })
    portals.forEach(({frame, blockers}, i) => {
      const data = run.gates[next+i]
      frame.visible = !!data
      const z = data && distance-data.distance
      if (data) frame.position.set(data.lane*laneWidth, 0, z)
      blockers.forEach((obstacle, j) => {
        const lane = data?.barriers[j]
        obstacle.visible = lane !== undefined
        if (obstacle.visible) obstacle.position.set(lane*laneWidth, 0, z)
      })
    })
  }
}

const controls = `
<style>
.nr-stage {
  container-type:size; position:relative; overflow:hidden; width:100%; height:100%;
  color:white; background:#080d26; font:500 14px/1.35 system-ui,sans-serif;
  isolation:isolate; touch-action:none; user-select:none; text-align:left;
}
.nr-stage canvas { display:block; width:100%; height:100%; position:absolute; inset:0; }
.nr-stage [hidden] { display:none!important }
.nr-stage button {
  appearance:none; border:none; cursor:pointer; font:700 clamp(14px,4cqh,21px) system-ui,sans-serif;
  color:#072133; background:#65ffed; margin:0; padding:.66em 1.7em; border-radius:.6em;
  display:flex; align-items:center; gap:.7em; box-shadow:0 4px 28px #21dfe644;
}
.nr-stage button:hover { background:#abfff5; color:#07172e }
.nr-stage button:focus-visible { outline:3px solid #fff; outline-offset:4px }
.nr-stage:focus { outline:none }
.nr-menu {
  position:absolute; inset:0; padding:9cqh 0 9cqh 6cqw; box-sizing:border-box;
  display:flex; flex-direction:column; align-items:start; justify-content:space-between;
  background:linear-gradient(90deg,#050826e8,#0909247d 32%,transparent 60%),
    linear-gradient(0deg,#060725ad,transparent 45%);
}
.nr-title {
  text-shadow:0 .06em .08em #05042677; font:1000 italic min(10cqw,17cqh)/.84 Arial Black,system-ui,sans-serif;
  letter-spacing:-.062em; transform:skewX(-5deg); text-transform:uppercase;
}
.nr-title span {color:#61ffed;display:block}
.nr-info { font:600 clamp(12px,min(2.4cqw,4.1cqh),22px)/1.45 system-ui,sans-serif; color:#e7eeff;
  white-space:pre-line; text-shadow:0 1px 6px black; margin-bottom:4cqh }
.nr-play::before {content:"";width:0;height:0;border:solid transparent;border-width:.36em .62em;
  border-left-color:currentColor;border-right-width:0}
.nr-hud {position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(180deg,#030925c9,transparent 21%);font:700 clamp(14px,4.3cqh,24px) system-ui}
.nr-hud button {pointer-events:auto;color:#fff;background:#090c29a8;border:1px solid #fff6;
  padding:0;justify-content:center;box-shadow:none;width:2.6em;height:2.6em;line-height:1}
.nr-hud button:active { background:#61ffed; color:#061226 }
.nr-bar {display:flex;align-items:center;justify-content:space-between;margin:3cqh 3cqw}
.nr-score {font:italic 900 1.45em system-ui;letter-spacing:.05em;font-variant-numeric:tabular-nums}
.nr-gates {position:absolute;left:50%;transform:translateX(-50%);color:#71ffee}
.nr-feedback {position:absolute;left:50%;transform:translateX(-50%);top:18%;font-size:1.3em;
  text-shadow:0 1px 6px #1a0d4a;color:#99fff6;white-space:nowrap}
.nr-distance {position:absolute;inset:0 0 auto;height:3px;background:#65ffed;transform-origin:left}
.nr-hud .nr-steer {position:absolute;bottom:5cqh;font-size:clamp(22px,6cqh,36px);border-radius:50%}
.nr-left {left:4cqw} .nr-right {right:4cqw}
.nr-hit {position:absolute;inset:0;box-shadow:inset 0 0 18cqh #ff264d;opacity:0;pointer-events:none}
@container (aspect-ratio < 1/1) {
  .nr-title { font-size:13cqw }
  .nr-menu { padding:8cqh 6cqw; background:linear-gradient(180deg,#06092777,transparent 44%,#060927dd) }
}
</style>
<div class="nr-menu">
  <div class="nr-title">Night<span>Relay</span></div>
  <div>
    <div class="nr-info">Fly through cyan gates.
Dodge red barriers.
Use ← → or tap either side.</div>
    <button class="nr-play" type="button">Play</button>
  </div>
</div>
<div class="nr-hud" hidden>
  <div class="nr-distance"></div>
  <div class="nr-bar">
    <span class="nr-score"></span><span class="nr-gates"></span>
    <button class="nr-pause" type="button" aria-label="Pause game" title="Pause (P or Space)">Ⅱ</button>
  </div>
  <span class="nr-feedback"></span>
  <button class="nr-steer nr-left" type="button" aria-label="Steer left">←</button>
  <button class="nr-steer nr-right" type="button" aria-label="Steer right">→</button>
</div>
<div class="nr-hit"></div>`

export function mount(element, tuning = defaults, seed = 42, design = undefined) {
  if (!validTuning(tuning)) throw new Error('Cannot play with invalid flight settings.')
  const root = document.createElement('div')
  root.className = 'nr-stage'
  root.tabIndex = -1
  root.setAttribute('aria-label', 'Night Relay. Use arrow keys or A and D to change lane. Space pauses.')
  root.innerHTML = controls
  const find = selector => root.querySelector('.nr-' + selector)
  const menu = find('menu'), hud = find('hud'), playButton = find('play')
  const title = find('title'), info = find('info'), pauseButton = find('pause')
  const points = find('score'), progress = find('gates'), feedback = find('feedback'), hit = find('hit')
  const meter = find('distance')
  let renderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  } catch {
    root.textContent = 'Night Relay requires WebGL 2. Enable hardware acceleration to play.'
    element.append(root)
    return () => root.remove()
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  root.prepend(renderer.domElement)
  root.dataset.phase = 'ready'
  element.append(root)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(58, 1, .08, 140)
  scene.fog = new THREE.Fog(0x57438a, 12, 92)
  const key = new THREE.DirectionalLight(0xffddc1, 2.4)
  key.position.set(-6, 8, 2)
  const fill = new THREE.HemisphereLight(0xcecdff, 0x484696, 1.65)
  const ship = createShip()
  scene.add(ship, key, fill)
  let run = createRun(tuning, seed)
  const track = makeTrack(scene, run, design)
  const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const idle = () => root.dataset.phase === 'ready'
  const playing = () => root.dataset.phase === 'running'
  let width = 0, height = 0
  const resize = () => {
    const w = root.clientWidth, h = root.clientHeight
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    renderer.setSize(w, h, false)
    camera.aspect = w/h
    camera.updateProjectionMatrix()
    scene.background?.dispose()
    const scale = Math.min(1920/w, 1080/h, 1.5)
    scene.background = paint(Math.round(w*scale), Math.round(h*scale), dusk)
    draw()
  }
  const observer = new ResizeObserver(resize)

  let ahead = 0, last = 0, request, held = 0, repeat = 0, flash = 0, shake = 0
  const inputs = []
  function changeDirection(direction) {
    if (!playing()) return
    held = direction
    if (inputs.length < 4) inputs.push(direction)
    repeat = run.frame + inputInterval
  }
  function menuScreen(phase) {
    root.dataset.phase = phase
    hud.hidden = true
    menu.hidden = false
    held = 0
    inputs.length = 0
    title.textContent = phase === 'paused' ? 'Paused' : 'Finish'
    info.textContent = run.score + ' points  ·  ' + run.passed + '/' + gateCount + ' gates\nBest streak  ' + run.bestStreak
    playButton.textContent = phase === 'paused' ? 'Resume' : 'Play again'
    cancelAnimationFrame(request)
    hit.style.opacity = 0
    if (root.contains(document.activeElement)) playButton.focus({preventScroll:true})
  }
  function pause() {
    if (playing()) menuScreen('paused')
  }
  function updateHud() {
    points.textContent = String(run.score).padStart(5, '0')
    progress.textContent = run.passed + ' / ' + gateCount + ' gates'
  }
  playButton.addEventListener('click', () => {
    if (run.done) run = createRun(tuning, seed)
    updateHud()
    ahead = last = flash = shake = 0
    root.dataset.phase = 'running'
    menu.hidden = true
    hud.hidden = false
    root.focus({preventScroll:true})
    request = requestAnimationFrame(animate)
  })
  pauseButton.addEventListener('click', pause)
  root.addEventListener('keydown', event => {
    if (!playing() || event.altKey || event.ctrlKey || event.metaKey) return
    const key = event.key.toLowerCase()
    if (key === ' ' && event.target !== root) return
    if (!['a','arrowleft','d','arrowright',' ','p'].includes(key)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (key === ' ' || key === 'p') pause()
    else changeDirection(key === 'a' || key === 'arrowleft' ? -1 : 1)
  })
  root.addEventListener('keyup', event => {
    const key = event.key.toLowerCase()
    if ((held < 0 && ['a','arrowleft'].includes(key)) || (held > 0 && ['d','arrowright'].includes(key))) held = 0
  })
  root.addEventListener('pointerdown', event => {
    if (!playing() || !event.isPrimary || event.button !== 0 || event.target === pauseButton) return
    event.preventDefault()
    root.focus({preventScroll:true})
    root.setPointerCapture(event.pointerId)
    const rect = root.getBoundingClientRect()
    changeDirection(event.clientX < rect.left + rect.width/2 ? -1 : 1)
  })
  root.addEventListener('lostpointercapture', () => { held = 0 })
  for (const [selector, direction] of [['left',-1], ['right',1]]) {
    find(selector).addEventListener('click', event => {
      if (!event.detail && playing()) inputs.push(direction)
    })
  }
  root.addEventListener('focusout', event => {
    if (!root.contains(event.relatedTarget)) pause()
  })
  window.addEventListener('blur', pause)

  function step() {
    let direction = inputs.shift() || 0
    if (held && run.frame >= repeat) {
      direction = held
      repeat += inputInterval
    }
    const before = run.score
    const event = tick(run, direction)
    if (!event) return
    updateHud()
    flash = 1
    if (event.hit) shake = 1
    feedback.textContent = event.passed ? '+' + (run.score - before) : event.hit ? 'Impact' : 'Miss'
    feedback.style.color = event.passed ? '#9effff' : '#ff9e99'
    if (run.done) menuScreen('finished')
  }
  function draw() {
    const t = run.frame/HZ
    const bob = motion ? Math.sin(3*t)*.035 : 0
    ship.position.set(run.x, .98+bob, 0)
    ship.rotation.z = -.48*run.vx/tuning.steerSpeed + (idle() ? -.08 : 0)
    ship.rotation.y = -.22*run.vx/tuning.steerSpeed
    const jolt = motion ? Math.sin(90*t)*shake*.12 : 0
    const zoom = Math.max(1, 1.35/camera.aspect)
    camera.position.set(run.x*.85 + (idle() ? -.85 : 0), 1 + 2.16*zoom + jolt, 5.45*zoom)
    camera.rotation.x = -.144
    camera.rotation.z = motion ? -.018*run.vx/tuning.steerSpeed : 0
    track(idle() ? 30 : run.distance, run.next)
    meter.style.transform = 'scaleX(' + Math.min(run.distance/run.gates[gateCount-1].distance, 1) + ')'
    feedback.style.opacity = Math.min(flash*2,1)
    hit.style.opacity = playing() ? shake : 0
    renderer.render(scene, camera)
  }
  // The static title, pause and result screens don't need a GPU render loop.
  function animate(now) {
    if (!playing()) return
    const dt = last ? Math.min((now-last)/1000, .15) : 0
    last = now
    ahead += dt * HZ
    while (ahead >= 1 && playing()) {
      flash = Math.max(0, flash-1.8/HZ)
      shake = Math.max(0, shake-3/HZ)
      step()
      ahead--
    }
    draw()
    if (playing()) request = requestAnimationFrame(animate)
  }
  resize()
  observer.observe(root)
  renderer.domElement.addEventListener('webglcontextrestored', draw)
  return () => {
    cancelAnimationFrame(request)
    window.removeEventListener('blur', pause)
    renderer.domElement.removeEventListener('webglcontextrestored', draw)
    observer.disconnect()
    const resources = new Set([scene.background])
    scene.traverse(node => {
      if (node.geometry) resources.add(node.geometry)
      if (node.isInstancedMesh) resources.add(node)
      for (const material of [].concat(node.material || [])) {
        resources.add(material)
        if (material.map) resources.add(material.map)
      }
    })
    resources.forEach(resource => resource?.dispose())
    renderer.dispose()
    root.remove()
  }
}
