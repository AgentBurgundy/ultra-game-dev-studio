import * as THREE from 'three'
import { createVM } from './sandbox.mjs'
import { createModel } from './models.mjs'

const themes = {
  lagoon:   ['#0567a8','#29ced3','#62e6ca','#0f598c','#acfcec','#07375a'],
  sunset:   ['#943b9d','#ff8b95','#ffd394','#943b8c','#ffdf83','#481954'],
  midnight: ['#131740','#39267c','#8650ac','#1a225c','#8ff6ff','#130f3d'],
  forest:   ['#045269','#35ae91','#b0e871','#16605d','#eaff95','#123a30'],
  ice:      ['#19307c','#36ace6','#ccfaff','#579ed7','#aaffef','#132e58'],
}
const tick = 1 / 60
const maxDraws = 128
const maxSparks = 256
const neutral = { x: 0, y: 0, a: false }

function texture(w, h, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d'))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

// Paint the environment once per resize. Work in playfield units with the
// canvas origin at its center, leaving the action area visually quiet.
function scenery(theme, width, height, unit) {
  const [sky, mid, horizon, far, accent, ink] = themes[theme]
  let seed = 1327
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296)
  const scale = Math.min(2, 2304 / width, 1536 / height)
  const w = Math.round(width * scale), h = Math.round(height * scale)
  const extent = Math.max(width, height) / unit + 2
  return texture(w, h, c => {
    c.translate(w/2, h/2)
    c.scale(unit*scale, unit*scale)
    function ellipse(x, y, rx, ry, color, angle = 0) {
      c.beginPath()
      c.ellipse(x, y, rx, ry, angle, 0, Math.PI*2)
      c.fillStyle = color
      c.fill()
    }
    function polygon(points, color) {
      c.beginPath()
      for (const [x,y] of points) c.lineTo(x,y)
      c.closePath()
      c.fillStyle = color
      c.fill()
    }
    function glow(x, y, r, color) {
      const g = c.createRadialGradient(x,y,0,x,y,r)
      g.addColorStop(0,color)
      g.addColorStop(1,color.slice(0,7)+'00')
      ellipse(x,y,r,r,g)
    }
    function gradient(top, bottom, stops) {
      const g = c.createLinearGradient(0,top,0,bottom)
      stops.forEach(([p, color]) => g.addColorStop(p, color))
      return g
    }
    const light = theme === 'forest' || theme === 'lagoon'
    const night = theme === 'midnight'
    const ice = theme === 'ice'
    const sunset = theme === 'sunset'
    const sea = theme === 'lagoon' || sunset
    c.fillStyle = gradient(-6,6,[[0,sky],[.42,mid],[.68,horizon],[1,far]])
    c.fillRect(-extent,-extent,2*extent,2*extent)
    if (light) {
      for (let i = 0; i < 16; i++) {
        const start = rand()*36 - 18
        const span = .12 + rand()*1.4
        polygon([[start,-7],[start+span,-7],[start+span-6,6],[start-8,6]],
          gradient(-6,5,[[0,'#fffed721'],[1,'#fffed700']]))
      }
    }
    if (ice) {
      for (let i = 0; i < 3; i++) {
        c.beginPath()
        for (let x = -22; x < 22; x+=.1) c.lineTo(x,-2.7 + Math.sin(x*.38 + i*.6)*1.4 + Math.cos(x*.84)*.3 - i*.3)
        c.lineTo(22,-8)
        c.lineTo(-22,-8)
        c.fillStyle = gradient(-6,-1,[[0,'#7effb300'],[.75,'#7effce48'],[1,'#7effdf21']])
        c.fill()
      }
    }
    const ox = 6.6, oy = night ? -3.35 : sunset ? -.6 : -3.6
    const r = sunset ? 1.9 : night ? 1.18 : .82
    glow(ox,oy,r*4, night ? '#ca9dffb0' : '#ffeb9b8d')
    if (night || sunset || ice || theme === 'lagoon') {
      ellipse(ox,oy,r,r,gradient(oy-r,oy+r,[[0,'#fffdea'],[1,night ? '#aa93fa' : '#ffcf83']]))
      if (night) {
        for (let i=0; i<8; i++) {
          const a = rand()*6.28, size = rand()*.12+.06
          ellipse(ox + Math.cos(a)*rand()*.91,oy + Math.sin(a)*rand()*.86,size,size,'#865ba42b')
        }
        c.beginPath()
        c.ellipse(ox,oy,r*1.66,r*.27,-.31,0,Math.PI)
        c.strokeStyle = '#f9d8ffba'
        c.lineWidth = .09
        c.stroke()
      }
    }
    if (night || ice) {
      for (let i = 0; i < 260; i++) {
        const x = rand()*38 - 19, y = rand()*8-6, size = rand()**3*.045+.008
        ellipse(x,y,size,size,'#eaffffc5')
        if (i%11===0) {
          ellipse(x,y,.02,.12,'#ffffffc2')
          ellipse(x,y,.1,.02,'#ffffffc2')
          glow(x,y,.42,'#d8beff6b')
        }
      }
    } else if (sea) {
      for (let i=0; i<13; i++) {
        const start = rand()*36-18, y = rand()*4.6-5.2
        for (let j=0; j<6; j++) ellipse(start+j*.4,y+rand()*.16,.68,.09+rand()*.24,'#ffeccd28')
      }
    }
    // Atmospheric perspective, from the far ridge to foreground silhouettes.
    for (let layer = 0; layer < 3; layer++) {
      const color = [far+'42', far+'94', ink+'8a'][layer]
      const edge = [[-extent,extent]]
      for (let x = -extent; x <= extent+1; x+=.65) {
        const rise = Math.min(1,Math.abs(x)/12) ** 2
        const y = (sea ? 2.3 : 3.2) + layer*.68 + Math.sin(x*.66 + layer)*.43
          - (1.7 + rand()*.75)*rise - rand()*.3
        edge.push([x,y])
        if (ice && rand()<.44) {
          const peak = .7 + rand()*2.7*rise
          polygon([[x-peak,y+1],[x,y-peak],[x+peak,y+1],[x+peak,6],[x-peak,6]],color)
          polygon([[x,y-peak],[x-peak*.37,y-peak*.5],[x-peak*.17,y-peak*.56],
            [x+.1,y-peak*.47],[x+peak*.32,y-peak*.57]],'#e5fcffa2')
        }
        if (theme === 'forest') {
          const tree = .65 + rand()*1.3 + rise*2
          polygon([[x-.48,y+.2],[x,y-tree],[x+.48,y+.2]],color)
          polygon([[x-.4,y-tree*.22],[x,y-tree],[x+.4,y-tree*.22]],color)
        }
        if (night) {
          const height = rand()*(1+3*rise)
          c.fillStyle = color
          c.fillRect(x,y-height,.59,height+.6)
          c.fillStyle = '#efaaff73'
          for (let j=.15; j<height; j+=.22) if(rand()<.55) c.fillRect(x+.15,y-height+j,.13,.053)
        }
      }
      polygon([...edge,[extent,extent]],color)
    }
    if (sea) {
      c.fillStyle = gradient(1.9,6,[[0,mid],[1,far]])
      c.fillRect(-extent,1.9,extent*2,extent)
      for (let i=0; i<240; i++) {
        const x = rand()*32-16, y = rand()*4.4+1.9
        ellipse(x,y,.08+rand()*.57,.015+rand()*.016,'#f6ffff50')
        if (i%4===0) ellipse(ox+(rand()-.5)*(y-1),y,.15+rand()*.5,.023,'#ffefb175')
      }
    }
    if (light || sunset) {
      for (const side of [-1,1]) {
        for (let i=0; i<65; i++) {
          const x = (rand()*8+7.6)*side
          const y = i%2 && !sea ? -6 : 6
          const size = .27 + Math.min(1,(Math.abs(x)-7.6)/3)*rand()*1.6
          ellipse(x, y,.29*size, size, i%3 ? ink+'83' : far+'a0',side*(rand()-.8))
        }
      }
    }
    if (theme === 'forest') {
      for (let i=0; i<56; i++) {
        const x = rand()*28-14, y = rand()*12-6
        glow(x,y,.26,'#d9ff7b7d')
        ellipse(x,y,.04,.04,'#f2ffb2')
      }
    }
    // Keep the full 20 × 12 arena legible even in an ultrawide or portrait view.
    c.fillStyle = ink+'81'
    c.beginPath()
    c.rect(-extent,-extent,2*extent,2*extent)
    c.rect(-10,-6,20,12)
    c.fill('evenodd')
    c.lineWidth = .034
    c.strokeStyle = '#ffffff6e'
    c.strokeRect(-10,-6,20,12)
  })
}

function stage(host, theme) {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  const camera = new THREE.OrthographicCamera(-10, 10, 6, -6, .1, 3300)
  camera.position.z = 3200
  renderer.clippingPlanes = [
    new THREE.Plane(new THREE.Vector3(1,0,0),10), new THREE.Plane(new THREE.Vector3(-1,0,0),10),
    new THREE.Plane(new THREE.Vector3(0,1,0),6), new THREE.Plane(new THREE.Vector3(0,-1,0),6),
  ]
  const scene = new THREE.Scene()
  const sun = new THREE.DirectionalLight(0xffedc9, 2.3)
  sun.position.set(-6,8,7)
  const rim = new THREE.DirectionalLight(0xb0ffff, 2.7)
  rim.position.set(5,3,-4)
  scene.add(sun, rim, new THREE.HemisphereLight(0xe2f1ff, 0xbda4f5, 1.8))
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .47, metalness: .08 })
  // Accent vertices (e.g. the eyes) retain their original colors.
  paint.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float accent;\n' + shader.vertexShader.replace(
      '#include <color_vertex>',
      '#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, color.rgb, accent);')
  }
  const shadowMap = texture(64,64,c => {
    const g = c.createRadialGradient(32,32,0,32,32,32)
    g.addColorStop(0,'#070e28cc')
    g.addColorStop(.58,'#070e2877')
    g.addColorStop(1,'#070e2800')
    c.fillStyle = g
    c.fillRect(0,0,64,64)
  })
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowMap, transparent: true, depthWrite: false, opacity: .67,
  })
  const sparkShape = new THREE.Shape()
  sparkShape.moveTo(0,1)
  for (let i=1; i<8; i++) {
    const radius = i%2 ? .35 : 1
    sparkShape.lineTo(Math.sin(i*Math.PI*.25)*radius, Math.cos(i*Math.PI*.25)*radius)
  }
  sparkShape.closePath()
  function batch(geometry, material, count) {
    const group = new THREE.InstancedMesh(geometry, material, count)
    group.frustumCulled = false
    group.count = 0
    group.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    scene.add(group)
    return group
  }
  const shadows = batch(new THREE.PlaneGeometry(2,2),shadowMaterial,maxDraws)
  const sparkMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  const sparks = batch(new THREE.ShapeGeometry(sparkShape),sparkMaterial,maxSparks)
  const models = new Map()
  const unit = new THREE.Object3D(), color = new THREE.Color()
  function add(group, x, y, z, sx, sy, angle, tint) {
    unit.position.set(x,y,z)
    unit.scale.set(sx,sy,sx)
    unit.rotation.z = angle
    unit.updateMatrix()
    if (tint) group.setColorAt(group.count,color.set(tint))
    group.setMatrixAt(group.count++,unit.matrix)
  }
  const particles = []
  function advance(effects) {
    for (let i=particles.length-1; i>=0; i--) {
      const p = particles[i]
      p.age += tick
      if (p.age >= p.life) particles.splice(i,1)
    }
    for (const [x,y,color] of effects) {
      // Continuous emitters should still leave the sprite visible.
      if (particles.some(p => p.age < .11 && (p.x-x)**2 + (p.y-y)**2 < .16)) continue
      for (let i=0; i<8 && particles.length<maxSparks; i++) {
        const angle = Math.PI*i/4 + Math.random()*.4
        const speed = Math.random()*2.6 + 1.8
        particles.push({ x, y, age: 0, life: .36+Math.random()*.34, color: i%3 ? color : '#ffffff',
          vx: Math.cos(angle)*speed, vy: Math.sin(angle)*speed+1.6 })
      }
    }
  }
  function render(draws) {
    shadows.count = sparks.count = 0
    models.forEach(group => { group.count = 0 })
    for (const [index, [shape,x,y,size,tint,angle]] of draws.entries()) {
      if (!models.has(shape)) models.set(shape,batch(createModel(shape),paint,maxDraws))
      // Depth separation preserves drawing order while orthographic projection
      // keeps each object's exact 2D position and rotation.
      add(models.get(shape),x,y,index*24,size,size,angle,tint)
      add(shadows,x+size*.14,y-size*.28,-16,size*1.2,size,angle)
    }
    for (const p of particles) {
      const t = p.age
      const scale = .16 * (1-t/p.life)
      add(sparks,p.x+p.vx*t,p.y+p.vy*t-5*t*t,3100,scale,scale*1.22,t*5,p.color)
    }
    for (const group of scene.children) {
      if (!group.isInstancedMesh) continue
      group.visible = group.count > 0
      if (group.visible) {
        group.instanceMatrix.needsUpdate = true
        if (group.instanceColor) group.instanceColor.needsUpdate = true
      }
    }
    renderer.render(scene,camera)
  }
  let width, height
  function resize() {
    const w = host.clientWidth, h = host.clientHeight
    if (w < 32 || h < 32 || (w === width && h === height)) return
    width = w
    height = h
    const unit = Math.min(w/20.7,h/12.7)
    camera.right = w/(2*unit)
    camera.top = h/(2*unit)
    camera.left = -camera.right
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2,2304/w,1536/h))
    renderer.setSize(w,h,false)
    scene.background?.dispose()
    scene.background = scenery(theme,w,h,unit)
  }
  host.prepend(renderer.domElement)
  return {
    resize, render, advance, reset: () => { particles.length = 0 },
    dispose() {
      scene.background?.dispose()
      for (const group of [shadows,sparks,...models.values()]) {
        group.dispose()
        group.geometry.dispose()
      }
      shadowMap.dispose()
      shadowMaterial.dispose()
      sparkMaterial.dispose()
      paint.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

const css = `
.pg-stage {
  position: relative; isolation: isolate; width: 100%; height: 100%; container-type: size;
  color: white; background: var(--pg-ink); font: 600 14px/1.35 system-ui,sans-serif;
  overflow: hidden; user-select: none; touch-action: none; text-align: center;
}
.pg-stage:focus { outline: none }
.pg-stage [hidden] { display:none!important }
.pg-stage canvas { position:absolute; inset:0; display:block; width:100%; height:100% }
.pg-stage button {
  appearance:none; border:1px solid #ffffff36; border-radius:999px; background:#070e29a8; color:white;
  padding:.64em 1.4em; cursor:pointer; font:700 clamp(14px,3.8cqh,22px)/1.3 system-ui,sans-serif;
  display:inline-flex; align-items:center; justify-content:center; gap:.6em; margin:0;
}
.pg-stage button:disabled { opacity:.65; cursor:wait }
.pg-stage button:focus-visible { outline:3px solid #fff; outline-offset:3px }
.pg-stage button:hover { border-color:white }
.pg-stage button:active { transform:translateY(1px) }
.pg-menu {
  position:absolute; inset:0; display:flex; flex-direction:column; align-items:center;
  justify-content:space-between; padding:7cqh 5cqw; gap:1em; box-sizing:border-box; overflow:auto;
  background:linear-gradient(180deg,#060d2cc7,transparent 48%,transparent 54%,#050a23cc);
}
.pg-title {
  font:900 min(var(--pg-title-width,8cqw),12cqh,82px)/1 system-ui,sans-serif;
  text-shadow:0 .06em var(--pg-ink),0 .09em .2em #05123770; letter-spacing:-.045em;
  margin-bottom:2.5cqh; overflow-wrap:anywhere; text-wrap:balance;
}
.pg-caption,.pg-instructions {
  text-shadow:0 1px 7px #01051d,0 0 3px #01051d; font-size:clamp(12px,min(3cqw,4cqh),21px);
  overflow-wrap:anywhere; text-wrap:balance; max-width:64ch;
}
.pg-instructions { margin-bottom:3.5cqh }
.pg-actions { display:flex; align-items:center; justify-content:center; gap:.7em }
.pg-stage .pg-play {
  color:var(--pg-ink); background:var(--pg-accent); border:1px solid #ffffff9c;
  box-shadow:0 .18em 0 var(--pg-ink),0 .35em 1.1em #02052251; padding:.7em 2em
}
.pg-play:hover { filter:brightness(1.08) }
.pg-play:before { content:""; border:.36em solid transparent; border-left:.6em solid currentColor; border-right:none }
.pg-hud { position:absolute; inset:0; pointer-events:none }
.pg-hud button { pointer-events:auto; width:2.6em; height:2.6em; padding:0 }
.pg-pause { position:absolute; top:3cqh; right:2cqw }
.pg-score {
  position:absolute; top:3cqh; left:2cqw; padding:.5em .95em; background:#070e29ab;
  border-radius:40px; font-size:clamp(14px,4cqh,22px); font-variant-numeric:tabular-nums;
}
.pg-touch,.pg-stage .pg-action { display:none }
@media (any-pointer:coarse) {
  .pg-touch { display:grid; position:absolute; bottom:4cqh; left:4cqw; grid-template-columns:repeat(3,1fr) }
  .pg-touch button { width:clamp(32px,9cqw,55px); height:clamp(32px,9cqw,55px); font-size:19px }
  .pg-stage .pg-action { display:inline-flex; position:absolute; right:4cqw; bottom:6cqh; width:3.2em; height:3.2em }
  .pg-touch .pg-up { grid-column:2 }
  .pg-touch .pg-left { grid-area:2/1 }
  .pg-touch .pg-down { grid-area:2/2 }
  .pg-touch .pg-right { grid-area:2/3 }
}
`

// The sandbox supplies typed drawing data, never DOM nodes or HTML. Game
// metadata and exceptions are text only, including in offline downloads.
export async function mount(element, build) {
  const theme = Object.hasOwn(themes,build.theme) ? build.theme : 'midnight'
  function node(parent, tag, name, text) {
    const item = document.createElement(tag)
    if (name) item.className = 'pg-' + name
    if (text) item.textContent = text
    parent.append(item)
    return item
  }
  function button(parent, name, text, label) {
    const b = node(parent,'button',name,text)
    b.type = 'button'
    if (label) b.setAttribute('aria-label',label)
    return b
  }
  const root = node(element,'div','stage')
  node(root,'style','',css)
  root.tabIndex = -1
  root.style.setProperty('--pg-ink',themes[theme][5])
  root.style.setProperty('--pg-accent',themes[theme][4])
  const menu = node(root,'div','menu')
  const top = node(menu,'div')
  const title = node(top,'div','title')
  const caption = node(top,'div','caption')
  const bottom = node(menu,'div')
  const instructions = node(bottom,'div','instructions')
  const actions = node(bottom,'div','actions')
  const play = button(actions,'play','Play')
  const restart = button(actions,'restart','Restart')
  const hud = node(root,'div','hud')
  const score = node(hud,'div','score')
  const pause = button(hud,'pause','Ⅱ','Pause game')
  pause.title = 'Pause (P)'
  const touch = node(hud,'div','touch')

  const held = new Set(), tapped = new Set(), fingers = new Map()
  let view, vm, frame, request, lastTime, elapsed, closed = false
  const playing = () => root.dataset.phase === 'running'
  function clearInput() {
    held.clear()
    tapped.clear()
    fingers.clear()
  }
  function stop() {
    clearInput()
    cancelAnimationFrame(request)
  }
  function release() {
    stop()
    vm?.dispose()
    vm = undefined
  }
  function show(phase, message = '') {
    stop()
    const paused = phase === 'paused', loading = phase === 'loading', error = phase === 'error'
    const finished = phase === 'win' || phase === 'lose'
    root.dataset.phase = phase
    const text = error ? 'Game stopped' : paused ? 'Paused' : finished
      ? (phase === 'win' ? 'You win!' : 'Game over') : String(build.title || 'New game')
    title.textContent = text
    title.style.setProperty('--pg-title-width', Math.max(4,Math.min(10,132/text.length))+'cqw')
    caption.textContent = error ? message : finished ? score.textContent : build.goal
    instructions.textContent = error || finished ? '' : build.controls
    play.textContent = loading ? 'Loading' : paused ? 'Resume' : finished ? 'Play again' : 'Play'
    play.disabled = loading
    play.hidden = error
    restart.hidden = !paused
    hud.hidden = true
    menu.hidden = false
    if (!loading && !error && root.contains(document.activeElement)) play.focus({ preventScroll:true })
  }
  function fail(error) {
    release()
    show('error',String(error?.message || error).slice(0,220))
    caption.setAttribute('role','alert')
  }
  function resize() {
    if (closed || !view || !frame) return
    try {
      view.resize()
      view.render(frame.draws)
    } catch (error) { fail(error) }
  }
  function input() {
    const pressed = code => held.has(code) || tapped.has(code)
    const controls = {
      x: Number(pressed('ArrowRight') || pressed('KeyD')) - Number(pressed('ArrowLeft') || pressed('KeyA')),
      y: Number(pressed('ArrowUp') || pressed('KeyW')) - Number(pressed('ArrowDown') || pressed('KeyS')),
      a: pressed('Space'),
    }
    tapped.clear()
    return controls
  }
  function animate(now) {
    if (closed || !playing()) return
    try {
      elapsed += Math.max(0,Math.min((now-lastTime)/1000,.125))
      lastTime = now
      if (elapsed >= tick) {
        do {
          frame = vm.step(tick,input())
          view.advance(frame.effects)
          elapsed -= tick
        } while (!frame.result && elapsed >= tick)
        const points = 'Score  ' + Number(frame.score.toFixed(2))
        if (score.textContent !== points) score.textContent = points
        view.render(frame.draws)
        if (frame.result) {
          release()
          show(frame.result)
          return
        }
      }
      request = requestAnimationFrame(animate)
    } catch (error) { fail(error) }
  }
  function suspend() {
    if (playing()) show('paused')
  }
  async function start(replay = false) {
    if (closed || playing() || play.disabled) return
    if (replay || root.dataset.phase !== 'paused') {
      show('loading')
      release()
      try {
        const next = await createVM(build.code,42)
        if (closed) { next.dispose(); return }
        vm = next
        view.reset()
      } catch (error) { fail(error); return }
    }
    play.disabled = false
    root.dataset.phase = 'running'
    root.focus({preventScroll:true})
    menu.hidden = true
    hud.hidden = false
    elapsed = tick
    lastTime = performance.now()
    request = requestAnimationFrame(animate)
  }
  play.addEventListener('click',() => start())
  restart.addEventListener('click',() => start(true))
  pause.addEventListener('click',suspend)
  const keys = ['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','KeyW','KeyA','KeyS','KeyD','Space']
  root.addEventListener('keydown',e => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (e.code === 'KeyP' && (playing() || root.dataset.phase === 'paused')) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) playing() ? suspend() : start()
      return
    }
    if (!playing() || !keys.includes(e.code) || (e.code === 'Space' && e.target !== root)) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) {
      held.add(e.code)
      tapped.add(e.code)
    }
  })
  root.addEventListener('keyup',e => held.delete(e.code))
  for (const [name, text, code] of [
    ['up','↑','ArrowUp'],['left','←','ArrowLeft'],['down','↓','ArrowDown'],
    ['right','→','ArrowRight'],['action','A','Space'],
  ]) {
    const key = button(code === 'Space' ? hud : touch,name,text,name)
    key.addEventListener('pointerdown',event => {
      event.preventDefault()
      key.setPointerCapture(event.pointerId)
      fingers.set(event.pointerId,code)
      held.add(code)
      tapped.add(code)
    })
    key.addEventListener('lostpointercapture',event => {
      fingers.delete(event.pointerId)
      if (![...fingers.values()].includes(code)) held.delete(code)
    })
  }
  root.addEventListener('focusout',e => {
    if (!root.contains(e.relatedTarget)) suspend()
  })
  root.addEventListener('webglcontextlost',suspend,true)
  root.addEventListener('webglcontextrestored',resize,true)
  window.addEventListener('blur',suspend)
  const observer = new ResizeObserver(resize)
  show('loading')
  try {
    // Render a disposable first frame. The player's actual run starts from
    // the same seed without consuming any input or simulation time.
    vm = await createVM(build.code,42)
    frame = vm.step(tick,neutral)
    release()
    view = stage(root,theme)
    view.resize()
    view.render(frame.draws)
    show('ready')
    observer.observe(root)
  } catch (error) { fail(error) }
  return () => {
    closed = true
    window.removeEventListener('blur',suspend)
    observer.disconnect()
    release()
    view?.dispose()
    root.remove()
  }
}
