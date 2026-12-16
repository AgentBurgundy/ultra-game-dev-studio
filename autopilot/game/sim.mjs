// Night Relay. This module is the game logic for both the interactive view
// and the worker. All inputs are one-lane nudges on a 60 Hz clock.
export const bounds = Object.freeze({
  cruiseSpeed:   { min: 20, max: 30, step: 1, label: 'Flight speed (m/s)' },
  steerSpeed:    { min: 7, max: 16, step: 1, label: 'Steering speed (m/s)' },
  gateSpacing:   { min: 26, max: 39, step: 1, label: 'Gate spacing (m)' },
  gateWidth:     { min: 280, max: 440, step: 10, label: 'Gate opening (cm)' },
  obstacleWidth: { min: 120, max: 220, step: 10, label: 'Barrier width (cm)' },
  turnChance:    { min: 45, max: 95, step: 5, label: 'Chance of changing lane (%)' },
  leapChance:    { min: 10, max: 60, step: 5, label: 'Double lane shifts (%)' },
})
export const defaults = Object.freeze({
  cruiseSpeed: 26, steerSpeed: 9, gateSpacing: 30, gateWidth: 300,
  obstacleWidth: 200, turnChance: 65, leapChance: 50,
})

export const HZ = 60, laneWidth = 3.4, gateCount = 32, shipRadius = .81
export const inputInterval = HZ / 4
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))

export function rng(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export function createRun(tuning = defaults, seed = 42) {
  if (!validTuning(tuning) || !Number.isSafeInteger(seed)) throw new Error('Invalid flight settings or seed.')
  const rand = rng(seed)
  let lane = 0, distance = 40
  const gates = []
  for (let i = 0; i < gateCount; i++) {
    const shift = rand() * 100, leap = rand() * 100, direction = rand() < .5 ? -1 : 1
    if (i && (i === 1 || shift < tuning.turnChance)) {
      const delta = direction * (i > 2 && leap < tuning.leapChance ? 2 : 1)
      lane += Math.abs(lane + delta) <= 2 ? delta : -delta
    }
    // Barriers occupy the adjacent lanes, with a clear opening through the gate.
    const barriers = []
    if (i >= 2) {
      if (lane > -2) barriers.push(lane - 1)
      if (lane < 2) barriers.push(lane + 1)
    }
    gates.push({ lane, distance, barriers })
    distance += tuning.gateSpacing
  }
  return {
    tuning, gates, lane: 0, x: 0, vx: 0, distance: 0, frame: 0,
    next: 0, score: 0, hits: 0, passed: 0, streak: 0, bestStreak: 0,
    done: false,
  }
}

export function tick(run, input = 0) {
  if (run.done) return
  const { tuning, gates } = run
  run.frame++
  run.lane = clamp(run.lane + Math.sign(input), -2, 2)
  const error = run.lane * laneWidth - run.x
  const target = clamp(error * 11, -tuning.steerSpeed, tuning.steerSpeed)
  run.vx += (target - run.vx) * .23
  run.x += run.vx / HZ
  // Keep crossings that coincide with a controller sample on the right tick.
  run.distance = run.frame * tuning.cruiseSpeed / HZ
  const gate = gates[run.next]
  if (run.distance < gate.distance) return
  run.next++
  const offset = Math.abs(run.x - gate.lane * laneWidth)
  const passed = offset + shipRadius <= tuning.gateWidth / 200
  const hit = gate.barriers.some(lane =>
    Math.abs(run.x - lane * laneWidth) <= tuning.obstacleWidth / 200 + shipRadius)
  if (passed) {
    run.passed++
    run.streak++
    run.bestStreak = Math.max(run.bestStreak, run.streak)
    run.score += 100 + 10 * Math.min(run.streak - 1, 10)
  } else {
    run.streak = 0
    if (hit) {
      run.hits++
      run.score = Math.max(0, run.score - 50)
    }
  }
  run.done = run.next === gates.length
  return { passed, hit, offset }
}

// Replay fixed reaction delays and occasional missed inputs. Identical random
// draws per gate make baseline and candidate see the very same player errors.
function pilot(tuning, seed, skill) {
  const run = createRun(tuning, seed)
  const rand = rng(seed ^ 0x43c6ef37)
  let turns = 0, margin = 0
  for (const gate of run.gates) {
    const delay = rand(), gap = rand(), stumble = rand(), late = rand()
    const novice = skill === 0
    const first = Math.round(novice
      ? 17 + delay * 34 + (stumble < .12 ? 18 : 0)
      : 7 + delay * 15)
    const repeat = Math.round(novice ? 9 + gap * 12 : 5 + gap * 5)
    const start = run.frame
    const missed = novice && late < .07
    if (run.next && gate.lane !== run.gates[run.next - 1].lane) turns++
    for (;;) {
      const time = run.frame - start
      const act = skill === 2
        ? run.frame % inputInterval === 0
        : !missed && time >= first && (time - first) % repeat === 0
      const result = tick(run, act ? gate.lane - run.lane : 0)
      if (result) {
        // How much of our clearance remained as the ship crossed this gate?
        margin += clamp(1 - result.offset / (tuning.gateWidth / 200 - shipRadius), 0, 1)
        break
      }
    }
  }
  return { ...run, turns, margin }
}

export function validTuning(tuning) {
  if (!tuning || typeof tuning !== 'object' || Array.isArray(tuning)
      || Object.keys(tuning).length !== Object.keys(bounds).length) return false
  for (const [key, { min, max, step }] of Object.entries(bounds)) {
    const value = Object.getOwnPropertyDescriptor(tuning, key)?.value
    if (!Number.isInteger(value) || value < min || value > max || (value - min) % step) return false
  }
  return true
}

// Replays model controls using the same impulses as a held key or touch.
export function play(tuning, { seed = 42, actions = [] } = {}) {
  if (!validTuning(tuning) || !Number.isSafeInteger(seed) || !Array.isArray(actions)
      || !actions.every(n => Number.isFinite(n) && Math.abs(n) <= 1))
    throw new Error('Use valid flight settings, an integer seed and steering values between -1 and 1.')
  const run = createRun(tuning, seed)
  const events = []
  while (!run.done) {
    const sample = Math.floor(run.frame / inputInterval)
    const action = actions[Math.min(sample, actions.length - 1)] ?? 0
    const outcome = tick(run, run.frame % inputInterval === 0 ? action : 0)
    if (outcome) {
      events.push({
        gate: run.next, frame: run.frame, sample,
        targetLane: run.gates[run.next - 1].lane, lane: run.lane,
        offsetM: Math.round(outcome.offset * 100) / 100,
        result: outcome.passed ? 'pass' : outcome.hit ? 'hit' : 'miss',
      })
    }
  }
  return {
    metrics: {
      score: run.score, gates: run.passed, missed: gateCount - run.passed,
      hits: run.hits, bestStreak: run.bestStreak, durationMs: Math.round(run.frame / HZ * 1000),
    },
    events,
  }
}

export function evaluate(tuning, seeds) {
  // Bad data cannot extend a trial indefinitely (in particular, speed zero).
  const invalid = { score: 0, valid: false, metrics: {} }
  if (!validTuning(tuning) || !Array.isArray(seeds) || !seeds.length || !seeds.every(Number.isSafeInteger)) return invalid
  let rookie = 0, expert = 0, hits = 0, mistakes = 0, turns = 0, margin = 0, frames = 0
  let solvable = true
  for (const seed of seeds) {
    const beginner = pilot(tuning, seed, 0)
    const skilled = pilot(tuning, seed, 1)
    const perfect = pilot(tuning, seed, 2)
    rookie += beginner.passed
    expert += skilled.passed
    hits += beginner.hits
    mistakes += skilled.hits
    turns += beginner.turns
    margin += beginner.margin
    frames = perfect.frame
    solvable &&= perfect.passed === gateCount && !perfect.hits
  }
  const count = seeds.length, total = gateCount * count
  const duration = frames / HZ
  // Optimize for accessible but still engaging play. A very slow, straight
  // course with huge gates loses points even if every pilot finishes it.
  const cost = 110 * Math.abs(rookie / total - .82)
    + 100 * (1 - expert / total)
    + 65 * Math.abs(hits / total - .09)
    + 37 * Math.abs(turns / total - .78)
    + 1.2 * Math.abs(duration - 38)
    + 30 * Math.abs(margin / total - .74)
  const round = value => Math.round(value * 100) / 100
  return {
    score: round(clamp(100 - cost, 0, 100)),
    valid: solvable && duration >= 30 && duration <= 50 && expert >= .9 * total,
    metrics: {
      rookieGatesPct: round(rookie / total * 100), expertGatesPct: round(expert / total * 100),
      rookieHits: round(hits / count), expertHits: round(mistakes / count),
      routeChanges: round(turns / count), durationMs: Math.round(duration * 1000),
      clearancePct: round(margin / total * 100),
    },
  }
}
