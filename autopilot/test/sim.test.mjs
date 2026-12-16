import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bounds, createRun, defaults, evaluate, gateCount, HZ, inputInterval, laneWidth,
  play, shipRadius, tick, validTuning,
} from '../game/sim.mjs'

const seeds = Array.from({ length: 24 }, (_, i) => 42 + i * 983)
const tuned = { ...defaults, steerSpeed: 13 }

test('the course and benchmark are deterministic, finite and sensitive to steering', () => {
  const base = evaluate(defaults, seeds)
  assert.ok(base.valid)
  assert.deepEqual(base, evaluate({ ...defaults }, seeds))
  assert.deepEqual(createRun(defaults, 42), createRun(defaults, 42))
  assert.notDeepEqual(createRun(defaults, 42).gates, createRun(defaults, 100).gates)
  assert.ok(base.score > 0 && base.score < 100)
  assert.ok(Object.values(base.metrics).every(Number.isFinite))
  const improved = evaluate(tuned, seeds)
  assert.ok(improved.valid)
  assert.ok(improved.score > base.score)
  assert.ok(improved.metrics.rookieHits < base.metrics.rookieHits)
  assert.equal(improved.metrics.durationMs, base.metrics.durationMs)
  // Minimizing speed or making every turn trivial should not win the benchmark.
  const easy = evaluate({
    ...tuned, cruiseSpeed: 20, gateWidth: 440, obstacleWidth: 120, turnChance: 45, leapChance: 10,
  }, seeds)
  assert.ok(easy.score < improved.score)
})

test('invalid and unwinnable tuning cannot pass the guardrails', () => {
  for (const bad of [null, {}, Object.create(defaults), { ...defaults, unknown: 1 },
    { ...defaults, gateWidth: 311 }, { ...defaults, cruiseSpeed: 0 },
    { ...defaults, turnChance: NaN }, { ...defaults, steerSpeed: Infinity }]) {
    assert.equal(validTuning(bad), false)
    assert.equal(evaluate(bad, seeds).valid, false)
    assert.throws(() => createRun(bad))
    assert.throws(() => play(bad))
  }
  for (const bad of [[], [1, null], [1, NaN]]) assert.equal(evaluate(defaults, bad).valid, false)
  for (const actions of [null, [1.1], [-1.1], ['left'], [NaN]]) assert.throws(() => play(defaults, { actions }))
  for (const patch of [
    { cruiseSpeed: 20, gateSpacing: 39 }, // too slow
    { cruiseSpeed: 30, gateSpacing: 26 }, // too fast
    { cruiseSpeed: 30, steerSpeed: 7, gateWidth: 280, leapChance: 60 }, // hard transitions
  ]) {
    const tuning = { ...defaults, ...patch }
    assert.equal(validTuning(tuning), true)
    assert.equal(evaluate(tuning, seeds).valid, false)
  }
})

test('every gate leaves a clear lane, even at the widest barrier setting', () => {
  const max = Object.fromEntries(Object.entries(bounds).map(([name, spec]) => [name, spec.max]))
  for (const seed of seeds) {
    const { gates } = createRun(max, seed)
    assert.equal(gates.length, gateCount)
    assert.equal(gates[0].lane, 0)
    for (const [i, gate] of gates.entries()) {
      assert.ok(Math.abs(gate.lane) <= 2)
      if (i > 0) {
        assert.ok(Math.abs(gates[i-1].lane - gate.lane) <= 2)
        assert.equal(gate.distance - gates[i-1].distance, max.gateSpacing)
      }
      for (const lane of gate.barriers) {
        assert.ok(Math.abs(lane) <= 2)
        assert.ok(Math.abs(lane - gate.lane) * laneWidth > max.obstacleWidth/200 + max.gateWidth/200)
      }
      assert.ok(max.gateWidth/200 > shipRadius)
    }
  }
})

test('quarter-second model playback and live physics give the same perfect run', () => {
  for (const seed of seeds) {
    const run = createRun(defaults, seed)
    const actions = []
    while (!run.done) {
      let direction = 0
      if (run.frame % inputInterval === 0) {
        direction = Math.sign(run.gates[run.next].lane - run.lane)
        actions.push(direction)
      }
      tick(run, direction)
    }
    const frame = run.frame
    tick(run, 1)
    assert.equal(run.frame, frame)
    assert.equal(run.passed, gateCount)
    const { metrics, events } = play(defaults, { seed, actions })
    assert.equal(metrics.gates, gateCount)
    assert.equal(metrics.bestStreak, gateCount)
    assert.equal(metrics.score, run.score)
    assert.equal(metrics.hits, 0)
    assert.equal(events.length, gateCount)
    assert.ok(events.every((e, i) => e.result === 'pass' &&
      e.frame === Math.ceil(run.gates[i].distance * HZ / defaults.cruiseSpeed)))
  }
})

test('held steering saturates at the edge and missed gates break the streak', () => {
  const held = play(defaults, { actions: [-1] })
  assert.ok(held.events.every(e => e.lane === -2))
  assert.deepEqual(held, play(defaults, { actions: Array(200).fill(-1) }))
  const idle = play(defaults)
  assert.ok(idle.events.every(e => e.lane === 0))
  assert.equal(idle.events[0].result, 'pass')
  assert.equal(idle.events[1].result, 'miss')
  assert.equal(idle.metrics.gates + idle.metrics.missed, gateCount)
  assert.ok(idle.metrics.hits > 0)
  assert.ok(idle.metrics.bestStreak < idle.metrics.gates)
})
