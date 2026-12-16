import test from 'node:test'
import assert from 'node:assert/strict'
import { Autopilot } from '../worker.mjs'
import { defaultProp } from '../game/prop.mjs'

// Persist a JSON snapshot just as the service would, without touching disk.
function local(open, saved) {
  const snapshots = [], signals = []
  const worker = new Autopilot(saved, state => snapshots.push(JSON.parse(JSON.stringify(state))), signal => {
    signals.push(signal)
    return open(signal)
  })
  return { worker, snapshots, signals }
}

// Select a real proposal by its tuning instead of hardcoding its position.
function pilot(steerSpeed = 12) {
  return {
    name: 'local-test',
    async ask(prompt, schema) {
      if (schema.properties.lanes) return { lanes: JSON.parse(prompt.slice(prompt.lastIndexOf('['))) }
      const option = prompt.split('\n').find(line => line.endsWith(' ' + JSON.stringify({ steerSpeed })))
      return { choice: Number(option?.split(' ')[0]) }
    },
  }
}

test('simultaneous ticks share one turn and one model for play and test', async () => {
  const model = pilot()
  const tools = []
  const { worker, signals, snapshots } = local(() => ({
    name: model.name,
    ask(prompt, schema) {
      tools.push(...schema.required)
      return model.ask(prompt, schema)
    },
  }))
  assert.equal(worker.command('step').phase, 'queued')
  assert.ok(worker.command('design').error)
  await Promise.all([worker.tick(), worker.tick(), worker.tick()])
  await worker.tick()
  assert.equal(signals.length, 1)
  assert.deepEqual(tools, ['lanes', 'choice'])
  const status = worker.status()
  assert.equal(status.phase, 'paused')
  assert.equal(status.nextAt, null)
  assert.equal(status.iterations, 1)
  assert.equal(status.accepted, 1)
  assert.deepEqual(status.history.map(h => h.outcome), ['kept', 'played'])
  assert.equal(status.best.tuning.steerSpeed, 12)
  assert.equal(snapshots.at(-1).tried.length, 1)
})

test('pause cancels a pending choice and ignores even a valid late response', async () => {
  const entered = Promise.withResolvers(), pending = Promise.withResolvers()
  const model = pilot()
  const { worker, snapshots } = local(signal => ({
    name: model.name,
    async ask(prompt, schema) {
      const answer = await model.ask(prompt, schema)
      if (schema.properties.choice) {
        entered.resolve({ signal, answer })
        await pending.promise
      }
      return answer
    },
  }))
  worker.command('start')
  const turn = worker.tick()
  const { signal, answer } = await entered.promise
  assert.ok(Number.isInteger(answer.choice))
  assert.equal(worker.command('start').phase, 'thinking')
  assert.ok(worker.command('step').error)
  assert.ok(worker.command('design').error)
  const paused = structuredClone(worker.command('pause'))
  const count = snapshots.length
  assert.equal(signal.aborted, true)
  pending.resolve()
  await turn
  assert.deepEqual(worker.status(), paused)
  assert.equal(paused.iterations, 0)
  assert.equal(paused.nextAt, null)
  assert.equal(snapshots.length, count)
  assert.equal(snapshots.at(-1).running, false)
})

test('restart resumes continuous work but never replays an interrupted manual job', async () => {
  const first = local(() => pilot())
  first.worker.command('design')
  const paused = local(() => pilot(), first.snapshots.at(-1))
  await paused.worker.tick()
  assert.equal(paused.signals.length, 0)
  assert.equal(paused.worker.status().phase, 'paused')
  assert.equal(paused.worker.status().nextAt, null)
  assert.match(paused.worker.status().message, /Interrupted/)

  paused.worker.command('start')
  const resumed = local(() => pilot(), paused.snapshots.at(-1))
  assert.equal(resumed.worker.status().phase, 'waiting')
  await resumed.worker.tick()
  assert.equal(resumed.worker.status().accepted, 1)
  const scheduled = local(() => pilot(), resumed.snapshots.at(-1))
  await scheduled.worker.tick(scheduled.worker.status().nextAt - 1)
  assert.equal(scheduled.signals.length, 0)
  assert.equal(scheduled.worker.status().best.tuning.steerSpeed, 12)
})

test('draft requires adoption, and rollback after restart cancels inference and restores the measured build', async () => {
  const draft = { ...defaultProp, color: 'mint', style: 'orb' }
  const { worker, snapshots } = local(() => ({ name: 'artist', ask: async () => draft }))
  const initial = worker.status().best
  assert.ok(worker.command('adopt').error)
  assert.ok(worker.command('rollback').error)
  worker.command('design')
  await worker.tick()
  assert.deepEqual(worker.status().draft, draft)
  assert.deepEqual(worker.status().best, initial)
  assert.equal(worker.status().canRollback, false)
  const approved = worker.command('adopt')
  assert.deepEqual(approved.best.prop, draft)
  assert.equal(approved.draft, null)
  assert.equal(approved.canRollback, true)

  // Simulate obsolete scores from an earlier benchmark.
  const saved = snapshots.at(-1)
  saved.best.score = -1
  saved.undo[0].score = -1
  const pending = Promise.withResolvers()
  const resumed = local(() => pending.promise, saved)
  assert.equal(resumed.worker.status().best.score, initial.score)
  resumed.worker.command('start')
  const turn = resumed.worker.tick()
  resumed.worker.command('rollback')
  assert.equal(resumed.signals[0].aborted, true)
  pending.resolve(pilot())
  await turn
  const status = resumed.worker.status()
  assert.deepEqual(status.best, initial)
  assert.equal(status.phase, 'paused')
  assert.equal(status.canRollback, false)
  assert.deepEqual(status.history.map(h => h.outcome), ['rollback', 'kept', 'draft'])
})

test('a long run of rejections reduces frequency until a verified improvement', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const speeds = [7, 12]
  const { worker, snapshots, signals } = local(() => pilot(speeds.shift()))
  worker.state.stale = 19
  worker.command('start')
  await worker.tick()
  assert.equal(worker.status().phase, 'resting')
  assert.equal(worker.status().history[0].outcome, 'rejected')
  assert.equal(worker.status().nextAt, now + 4 * worker.interval)
  now = worker.status().nextAt - 1
  await worker.tick()
  assert.equal(signals.length, 1)
  now++
  await worker.tick()
  assert.equal(worker.status().accepted, 1)
  assert.equal(snapshots.at(-1).stale, 0)
  assert.equal(worker.status().phase, 'waiting')
  assert.equal(worker.status().nextAt, now + worker.interval)
})

test('inference errors are redacted and retries back off across restarts, then recover', async t => {
  let now = 1000
  t.mock.method(Date, 'now', () => now)
  const unavailable = async () => { throw Error('private response marker') }
  const { worker, snapshots } = local(unavailable)
  worker.command('start')
  for (const minutes of [1, 2, 4, 8, 16, 32, 60, 60]) {
    await worker.tick()
    const status = worker.status()
    assert.equal(status.phase, 'retrying')
    assert.equal(status.nextAt, now + minutes * 60000)
    assert.equal(status.iterations, 0)
    assert.equal(status.history[0].outcome, 'error')
    assert.doesNotMatch(JSON.stringify(snapshots.at(-1)), /private response marker/)
    now = status.nextAt
  }
  const retry = local(() => pilot(), snapshots.at(-1))
  assert.equal(retry.worker.status().phase, 'retrying')
  await retry.worker.tick(now - 1)
  assert.equal(retry.signals.length, 0)
  await retry.worker.tick()
  assert.equal(retry.worker.status().iterations, 1)
  assert.equal(retry.snapshots.at(-1).failures, 0)
  assert.equal(retry.worker.status().nextAt, now + retry.worker.interval)
})

test('New game commands reach the Creator with only their own fields', async () => {
  const { route } = await import('../worker.mjs')
  const calls = []
  const autopilot = { command: action => (calls.push(['autopilot', action]), { ok: 1 }) }
  const creator = { command: req => (calls.push(['creator', req]), { ok: 2 }) }
  route({ action: 'status' }, autopilot, creator)
  route({ action: 'create', prompt: 'A snowball fight', expectedId: 'a', extra: 'x' }, autopilot, creator)
  route(undefined, autopilot, creator)
  assert.deepEqual(calls, [
    ['autopilot', 'status'],
    ['creator', { action: 'create', prompt: 'A snowball fight', expectedId: 'a' }],
    ['autopilot', undefined],
  ])
})
