import { bounds, createRun, defaults, evaluate, gateCount, HZ, inputInterval, play, rng } from './game/sim.mjs'
import { defaultProp, glb, propSchema, validateProp } from './game/prop.mjs'

const benchmark = Array.from({ length: 36 }, (_, i) => 42 + 41413 * i)
const tuningKey = t => Object.keys(bounds).map(k => t[k]).join(',')
const schema = (name, spec) => ({
  type: 'object', additionalProperties: false, required: [name], properties: { [name]: spec },
})
const oneKey = (v, key) => v && typeof v === 'object' && Object.keys(v).length === 1 && Object.hasOwn(v, key)
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function measure(build) {
  const { valid, score, metrics } = evaluate(build.tuning, benchmark)
  if (!valid) throw Error('Saved build no longer passes the playability checks.')
  return { ...build, prop: validateProp(build.prop), score, metrics }
}

export function original() {
  return measure({ revision: 0, tuning: defaults, prop: defaultProp })
}

// Interpret model inputs with the same 250 ms repeat rate as the keyboard.
// The controller steers to the requested lane after the previous gate.
export function drive(tuning, seed, plan) {
  if (!oneKey(plan, 'lanes') || !Array.isArray(plan.lanes) || plan.lanes.length !== gateCount ||
      !plan.lanes.every(n => Number.isInteger(n) && Math.abs(n) <= 2))
    throw Error('Invalid flight plan.')
  const actions = []
  let lane = 0
  for (const [i, gate] of createRun(tuning, seed).gates.entries()) {
    const until = Math.ceil(gate.distance * HZ / tuning.cruiseSpeed / inputInterval)
    while (actions.length < until) {
      const impulse = Math.sign(plan.lanes[i] - lane)
      lane += impulse
      actions.push(impulse)
    }
  }
  return play(tuning, { seed, actions })
}

// The model selects a new experiment by index. Keep the search local at
// first, then explore pairs and wider changes as gains become scarce.
export function proposals(state) {
  const base = state.best.tuning
  const rand = rng(Math.imul(state.iterations + 1, 0x9e3779b1))
  const tried = new Set([...state.tried, tuningKey(base)])
  const options = []
  const keys = Object.keys(bounds)
  function add(change) {
    const key = tuningKey({ ...base, ...change })
    if (tried.has(key)) return
    tried.add(key)
    options.push(change)
  }
  for (const key of keys) {
    const { min, max, step } = bounds[key]
    const stride = Math.ceil((max - min) / step / 3)
    for (const n of [stride, -stride, 1, -1]) {
      const value = Math.min(max, Math.max(min, base[key] + n * step))
      add({ [key]: value })
    }
  }
  const sample = list => list[Math.floor(rand() * list.length)]
  const count = Math.min(4, 2 + Math.floor(state.stale / 32))
  const mixed = []
  for (let i = 0; i < 120 && mixed.length < 12; i++) {
    const change = {}
    for (let j = 0; j < count; j++) {
      const key = sample(keys)
      const { min, max, step } = bounds[key]
      const value = Math.min(max, Math.max(min, base[key] + sample([-3, -2, -1, 1, 2, 3]) * step))
      if (value !== base[key]) change[key] = value
    }
    if (Object.keys(change).length < 2) continue
    const n = options.length
    add(change)
    if (options.length > n) mixed.push(options.pop())
  }
  return [...options.slice(0, 20), ...mixed]
}

export function testChange(state, choices, response, seed) {
  if (!oneKey(response, 'choice') || !Number.isInteger(response.choice) || !choices[response.choice])
    throw Error('Invalid test choice.')
  const change = choices[response.choice]
  const tuning = { ...state.best.tuning, ...change }
  const trial = evaluate(tuning, benchmark)
  const holdout = Array.from({ length: 24 }, (_, i) => (seed + 104729 * (i + 1)) >>> 0)
  const before = evaluate(state.best.tuning, holdout)
  const after = evaluate(tuning, holdout)
  const reason = !trial.valid || !after.valid ? 'failed playability checks'
    : trial.score <= state.best.score ? 'no balance gain'
    : after.score <= before.score ? 'gain did not repeat on fresh routes' : ''
  const description = Object.entries(change).map(([key, n]) =>
    bounds[key].label + ' ' + state.best.tuning[key] + ' → ' + n).join(', ')
  const summary = description + (reason ? ' · ' + reason : ' · confirmed on 24 fresh routes')
  const build = { tuning, score: trial.score, metrics: trial.metrics, prop: state.best.prop }
  return { keep: !reason, summary, build, key: tuningKey(tuning) }
}

export async function experiment(state, model, phase) {
  const { tuning, metrics } = state.best
  const seed = (Math.imul(state.iterations + state.failures + 1, 0x85ebca6b) + 73) >>> 0
  const route = createRun(tuning, seed).gates.map(g => g.lane)
  const plan = await model.ask(
    'Use play_game. Fly through every gate. Return one target lane per gate in order. ' +
    'Start in lane 0. Each number is an absolute lane, from -2 to 2. ' +
    'These are the ' + gateCount + ' gate lanes: ' + JSON.stringify(route),
    schema('lanes', { type: 'array', minItems: gateCount, maxItems: gateCount,
      items: { type: 'integer', enum: [-2, -1, 0, 1, 2] } }))
  const run = drive(tuning, seed, plan)
  const played = 'Flight ' + seed + ' · ' + run.metrics.gates + '/' + gateCount +
    ' gates · ' + run.metrics.hits + ' collisions'
  const choices = proposals(state)
  if (!choices.length) throw Error('No untested proposals.')
  const feedback = state.history.filter(h => ['kept', 'rejected'].includes(h.outcome))
    .slice(0, 4).map(h => h.outcome + ' ' + h.summary)
  const response = await model.ask([
    'Use test_change. Choose ONE experiment number to improve game balance. Return {"choice": NUMBER}.',
    'Your play_game result: ' + played,
    'Missed gates: ' + JSON.stringify(run.events.filter(e => e.result !== 'pass').slice(0, 3)),
    'Game: ' + JSON.stringify(tuning),
    '36 routes: ' + JSON.stringify(metrics),
    'Targets: 82% rookie gates, 100% expert gates, 2.9 rookie hits, 25 route changes, 38000 ms, 74% clearance.',
    'For low rookie success and frequent hits, first try faster steering. More turns increase difficulty.',
    ...feedback, ...choices.map((c, i) => i + ' ' + JSON.stringify(c)),
  ].join('\n'), schema('choice', { type: 'integer', enum: choices.map((_, i) => i) }))
  phase('testing', 'Testing the change on 60 courses.')
  return { ...testChange(state, choices, response, seed), played }
}

export async function designProp(state, model) {
  const last = state.draft || state.best.prop
  // Smaller models sometimes copy a reference when asked to change it.
  const options = structuredClone(propSchema)
  for (const key of ['style', 'color']) {
    const rule = options.properties[key]
    rule.enum = rule.enum.filter(value => value !== last[key] && value !== state.best.prop[key])
  }
  const design = validateProp(await model.ask(
    'Use create_prop to make a striking new low-poly roadside beacon for a neon racing game. ' +
    'Pick a different style and color from ' + JSON.stringify(last) + '. ' +
    'Choose height in meters between 2.5 and 3.5, 4 to 8 segments, 0 to 3 rings.', options))
  if (equal(last, design) || equal(state.best.prop, design)) throw Error('Prop is unchanged.')
  // Exercise the actual mesh and export before it becomes a reviewable draft.
  const bytes = await glb(design)
  if (bytes.length < 100 || bytes.length > 512 * 1024) throw Error('Mesh budget exceeded.')
  return design
}
