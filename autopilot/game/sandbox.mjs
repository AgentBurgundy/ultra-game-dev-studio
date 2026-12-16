import variant from '@jitl/quickjs-singlefile-cjs-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'

export const shapes = ['box','ball','coin','star','crystal','ring','tree','ship','cone','heart',
  'cloud','rock','robot','flower','portal','bee','fish','ghost','gem','car']
let modulePromise

// Only JSON frames cross this boundary. Never give generated code host functions,
// the DOM, Tauri, file handles, network handles or a module loader.
const helpers = String.raw`
  let __draws, __effects, __result='', score=0
  function draw(shape,x,y,size=0.5,color='#ffffff',angle=0) {
    if (__draws.length >= 128) throw Error('Max 128 shapes per frame')
    __draws.push([shape,x,y,size,color,angle])
  }
  function fx(x,y,color='#ffffff') {
    if (__effects.length < 40) __effects.push([x,y,color])
  }
  function win() { __result='win' }
  function lose() { __result='lose' }
  function __frame(dt,input) {
    __draws=[]
    __effects=[]
    update(dt,input)
    return JSON.stringify({draws:__draws,effects:__effects,result:__result,score})
  }
  Math.random = () => ((__seed = (Math.imul(1664525,__seed) + 1013904223) >>> 0) / 4294967296)
`

function frame(text) {
  if (text.length > 32768) throw Error('Frame exceeds drawing budget')
  const f = JSON.parse(text)
  if (!Array.isArray(f?.draws) || f.draws.length > 128 || !Array.isArray(f.effects)
    || f.effects.length > 40 || !Number.isFinite(f.score) || Math.abs(f.score) > 1e9
    || !['','win','lose'].includes(f.result)) throw Error('Invalid frame or score')
  const colorOK = s => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s)
  const positionOK = (x,y) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6
  for (const d of f.draws) {
    if (!Array.isArray(d) || d.length !== 6 || !shapes.includes(d[0])) throw Error('Use only supported draw shapes')
    if (!positionOK(d[1],d[2]) || !Number.isFinite(d[3]) || d[3] <= 0 || !Number.isFinite(d[5]))
      throw Error('draw needs finite x,y, positive radius and angle in radians')
    if (!colorOK(d[4])) throw Error('draw color must be a six-digit hex like #ffcc33')
    d[3] = Math.max(.05, Math.min(12, d[3]))
  }
  for (const e of f.effects) {
    if (!Array.isArray(e) || e.length !== 3 || !positionOK(e[0],e[1]) || !colorOK(e[2]))
      throw Error('Use fx(x,y,"#ffcc44") with finite x,y')
  }
  f.draws = f.draws.filter(d => Math.abs(d[1]) < 40 && Math.abs(d[2]) < 40)
  f.effects = f.effects.filter(e => Math.abs(e[0]) < 40 && Math.abs(e[1]) < 40)
  return f
}

// Compiling the engine is a one-time cost. Callers that time a playtest
// load it first, so a cold start on a slow machine is not a game error.
export function loadSandbox() {
  return modulePromise ??= newQuickJSWASMModuleFromVariant(variant.default ?? variant)
}

export async function createVM(code, seed = 42) {
  if (typeof code !== 'string' || !code.trim() || code.length > 12000) throw Error('Write 1–12000 characters of game code')
  const wasm = await loadSandbox()
  const vm = wasm.newContext()
  let deadline, budget, closed = false
  vm.runtime.setMemoryLimit(6 * 1024 * 1024)
  vm.runtime.setMaxStackSize(256 * 1024)
  vm.runtime.setInterruptHandler(() => --budget < 0 || performance.now() > deadline)
  function run(source, read) {
    if (closed) throw Error('Game already closed')
    // The op budget bounds loops. The clock is a backstop with room for a
    // busy or slow machine, so a healthy frame never fails on timing alone.
    deadline = performance.now() + 250
    budget = 100
    const result = vm.evalCode(source, 'game.js', { type: 'global' })
    if (result.error) {
      try {
        // Avoid dumping arbitrary guest graphs or running guest accessors here.
        const error = vm.getString(result.error).slice(0, 190)
        throw Error(error || 'Game interrupted. Limit loops and memory.')
      } finally { result.error.dispose() }
    }
    try { if (read) return frame(vm.getString(result.value)) }
    finally { result.value.dispose() }
  }
  function dispose() {
    if (!closed) { closed = true; vm.dispose() }
  }
  try {
    run('let __seed=' + (seed >>> 0) + ';' + helpers)
    run(code)
    return {
      step(dt, {x=0,y=0,a=false} = {}) {
        if (![x,y,dt].every(Number.isFinite)) throw Error('Invalid controls')
        return run('__frame(' + dt + ',' + JSON.stringify({x,y,a:!!a}) + ')', true)
      },
      dispose,
    }
  } catch (error) { dispose(); throw error }
}
