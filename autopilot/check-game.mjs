import { createVM, loadSandbox } from './game/sandbox.mjs'

const hz = 60, frameLimit = 150
const scripts = [
  ['Idle', () => ({ x: 0, y: 0, a: false })],
  ['Right', () => ({ x: 1, y: 0, a: false })],
  ['Arrows + Space', i => ({
    x: i >= 100 ? -1 : 0,
    y: i < 10 || i >= 100 ? 0 : i < 55 ? 1 : -1,
    a: i < 40 || i % 30 < 6,
  })],
]

// A short replay need not reach an end condition or collect an item.
// Look for a scoring or ending path in the code in those cases.
function hasObjective(code) {
  const source = code
    .replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\.|[^\x60\\])*\x60/g, ' ')
    .replace(/\bscore\s*=\s*0\s*(?=[;}]|$)/g, ' ')
  return /\b(?:win|lose)\s*\(|\bscore\s*(?:\+\+|--|[+\-*/%]?=(?!=))|(?:\+\+|--)\s*score\b/.test(source)
}

function report(ok, message) {
  return { ok, summary: message.replace(/\s+/g, ' ').trim().slice(0, 320) }
}

export async function checkGame(code) {
  await loadSandbox()
  const deadline = performance.now() + 3000
  const baseline = [], results = []
  let responsive = false, objective = false, peak = 0, where = 'Setup'
  try {
    for (const [name, controls] of scripts) {
      where = name + ' setup'
      const vm = await createVM(code, 42)
      let blank = 0, frames = 0, last
      try {
        for (let i = 0; i < frameLimit; i++) {
          where = name + ' frame ' + (i + 1)
          if (performance.now() >= deadline)
            return report(false, where + ' timed out. Reduce loops, objects and per-frame work in update().')
          last = vm.step(1 / hz, controls(i))
          frames++
          const { draws, effects, score, result } = last
          const visible = draws.filter(([, x, y, size]) => Math.abs(x) < 10 + size && Math.abs(y) < 6 + size)
          peak = Math.max(peak, visible.length)
          // Allow brief transitions and an empty terminal frame.
          blank = visible.length ? 0 : blank + 1
          if (blank >= hz / 2 && !result)
            return report(false, where + ' was blank for 0.5s. Call draw() each frame. Keep the player inside x ±10, y ±6.')
          // Reset the random stream per run. Even an animated scene must
          // differ from the corresponding idle frame under player input.
          const signature = JSON.stringify([visible, score, result,
            effects.filter(([x, y]) => Math.abs(x) <= 10 && Math.abs(y) <= 6)])
          if (!results.length) baseline.push(signature)
          else if (i < baseline.length && baseline[i] !== signature) responsive = true
          if (score !== 0 || result) objective = true
          if (result) break
        }
      } finally {
        vm.dispose()
      }
      results.push({ name, frames, score: last.score, result: last.result })
    }

    if (!peak)
      return report(false, 'No visible shapes. Use draw() in update() with x from -10 to 10 and y from -6 to 6.')
    if (results[0].frames < hz / 4 || results.every(run => run.frames < hz / 2))
      return report(false, 'Game ends immediately (' + results[0].result + ' on idle frame ' + results[0].frames +
        '). Check starting positions, collisions and end conditions. Give the player time to react.')
    const fixes = []
    if (!responsive)
      fixes.push('Controls had no effect. Use input.x, input.y or input.a in update(dt,input) to change visible objects or score.')
    if (!objective && !hasObjective(code))
      fixes.push('No goal found. Reward progress with score += 1, call win() on success or lose() on a survival failure.')
    if (fixes.length) return report(false, fixes.join(' '))
    const outcomes = results.map(({ name, frames, score, result }) =>
      name + ' ' + (result || 'playing') + ' at ' + (frames / hz).toFixed(2) + 's, score ' + Number(score.toFixed(2)))
    return report(true, 'Controls responded. Up to ' + peak + ' visible shapes. ' + outcomes.join('. ') + '.')
  } catch (error) {
    const message = error?.message || 'Check update(dt,input) and the drawing API.'
    const hint = /interrupt|memory/i.test(message) ? ' Bound loops and reduce per-frame work.' : ''
    return report(false, where + ' failed. ' + message + hint)
  }
}

// Score 0–100 for automatic revisions. Longer replays with several seeds
// reward games that playing beats idling, that last long enough to make
// decisions and that end before the replay runs out.
const benchHz = 30, benchFrames = 30 * 20
function policy(kind, seed) {
  let s = seed >>> 0, x = 0, y = 0
  const next = () => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 4294967296) * 2 - 1
  return i => {
    if (kind === 'idle') return { x: 0, y: 0, a: false }
    if (kind === 'sweep') return { x: Math.sin(i / 23 + seed), y: Math.sin(i / 37 + seed), a: i % 20 < 4 }
    if (i % 15 === 0) { x = Math.round(next()); y = Math.round(next()) }
    return { x, y, a: next() > 0 }
  }
}

export async function benchmarkGame(code) {
  await loadSandbox()
  const deadline = performance.now() + 9000
  const runs = []
  try {
    for (const seed of [1, 2, 3]) {
      for (const kind of ['idle', 'sweep', 'random']) {
        const vm = await createVM(code, seed)
        const controls = policy(kind, seed * 7919)
        let last, frames = 0
        try {
          for (; frames < benchFrames && !last?.result; frames++) {
            if (performance.now() >= deadline) return { score: 0, summary: 'Playtest timed out. Reduce per-frame work.' }
            last = vm.step(1 / benchHz, controls(frames))
          }
        } finally { vm.dispose() }
        runs.push({ kind, seconds: frames / benchHz, score: last.score, result: last.result })
      }
    }
  } catch (error) {
    return { score: 0, summary: 'Playtest failed. ' + String(error?.message || '').slice(0, 160) }
  }
  const idle = runs.filter(r => r.kind === 'idle'), active = runs.filter(r => r.kind !== 'idle')
  const top = Math.max(1, ...runs.map(r => r.score))
  const progress = r => r.result === 'win' ? 1 : r.result === 'lose' ? Math.min(.8, r.score / top) : Math.max(0, r.score / top)
  const mean = (list, f) => list.reduce((n, r) => n + f(r), 0) / list.length
  const engaged = mean(active, r => r.score > 0 || r.result === 'win' ? 1 : 0)
  const paced = mean(active, r => Math.min(1, r.seconds / 6))
  const skill = Math.max(0, Math.min(1, (mean(active, progress) - mean(idle, progress)) * 2))
  const idleWins = idle.some(r => r.result === 'win')
  const endings = mean(runs, r => r.result ? 1 : 0)
  const score = Math.round(35 * engaged + 25 * paced + 25 * skill + (idleWins ? 0 : 10) + 5 * Math.min(1, endings * 3))
  const notes = []
  if (idleWins) notes.push('Idle play wins without input.')
  if (engaged < .5) notes.push('Active play rarely scores.')
  if (paced < .7) notes.push('Active play ends within a few seconds.')
  if (skill < .3) notes.push('Playing barely beats idling.')
  if (!endings) notes.push('No replay reached a win or loss in 20 seconds.')
  return { score, summary: 'Playtest score ' + score + '/100.' + (notes.length ? ' ' + notes.join(' ') : '') }
}
