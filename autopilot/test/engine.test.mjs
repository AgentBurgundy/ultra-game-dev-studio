import test from 'node:test'
import assert from 'node:assert/strict'
import { designProp, drive, experiment, original, proposals, testChange } from '../engine.mjs'
import { connect } from '../provider.mjs'
import { createRun, defaults, gateCount, play, validTuning } from '../game/sim.mjs'
import { defaultProp, propSchema } from '../game/prop.mjs'

function initial() {
  return { best: original(), tried: [], history: [], iterations: 0, failures: 0, stale: 0 }
}

test('steering a flight plan changes the real simulation, including misses and collisions', () => {
  const seed = 42
  const lanes = createRun(defaults, seed).gates.map(gate => gate.lane)
  const flight = drive(defaults, seed, { lanes })
  const idle = drive(defaults, seed, { lanes: Array(gateCount).fill(0) })
  assert.deepEqual(idle, play(defaults, { seed }))
  assert.ok(idle.metrics.hits > 0 && idle.metrics.missed > 0)
  assert.equal(flight.metrics.gates, gateCount)
  assert.equal(flight.metrics.hits, 0)
  assert.deepEqual(flight.events.map(event => event.targetLane), lanes)
  for (const plan of [
    null, { lanes: lanes.slice(1) }, { lanes, extra: 1 },
    ...[-3, 3, .5, '0'].map(value => ({ lanes: [value, ...lanes.slice(1)] })),
  ]) assert.throws(() => drive(defaults, seed, plan), /Invalid flight plan/)
})

test('the experiment feeds real flight results and past reviews back to the model', async () => {
  const state = initial()
  state.history.push({ outcome: 'rejected', summary: 'prior trial' })
  const phases = [], prompts = []
  const model = {
    async ask(prompt, schema) {
      prompts.push(prompt)
      assert.equal(schema.additionalProperties, false)
      if (prompts.length === 1) {
        assert.match(prompt, /play_game/)
        assert.equal(schema.properties.lanes.minItems, gateCount)
        return { lanes: JSON.parse(prompt.slice(prompt.lastIndexOf('['))) }
      }
      assert.match(prompt, /test_change/)
      assert.match(prompt, /rejected prior trial/)
      const choices = proposals(state)
      const choice = choices.findIndex(c => c.steerSpeed === 12)
      assert.ok(schema.properties.choice.enum.includes(choice))
      assert.ok(prompt.includes(choice + ' ' + JSON.stringify(choices[choice])))
      return { choice }
    },
  }
  const result = await experiment(state, model, phase => phases.push(phase))
  assert.equal(prompts.length, 2)
  assert.ok(prompts[1].includes(result.played))
  assert.match(result.played, /32\/32 gates · 0 collisions/)
  assert.deepEqual(phases, ['testing'])
  assert.equal(result.keep, true)
  assert.deepEqual(result.build.tuning, { ...defaults, steerSpeed: 12 })
  assert.ok(result.build.score > state.best.score)
  assert.equal(state.best.tuning.steerSpeed, 9)
})

test('failed trials, regressions and gains that vanish on fresh routes cannot be promoted', () => {
  const state = initial()
  const choices = [{ steerSpeed: 7 }, { steerSpeed: 8 }, { gateSpacing: 31, leapChance: 60 }]
  const review = response => testChange(state, choices, response, 42)
  const reasons = [/playability checks/, /no balance gain/, /did not repeat/]
  for (const [choice, reason] of reasons.entries()) {
    const result = review({ choice })
    assert.equal(result.keep, false)
    assert.match(result.summary, reason)
    if (choice === 2) assert.ok(result.build.score > state.best.score)
  }
  for (const bad of [null, { choice: -1 }, { choice: 3 }, { choice: '0' }, { choice: 1, extra: 2 }])
    assert.throws(() => review(bad), /Invalid test choice/)
})

test('proposals include bounded mixed changes and exclude already tried tunings', () => {
  const state = { ...initial(), stale: 64 }
  const options = proposals(state)
  assert.deepEqual(proposals(state), options)
  assert.ok(options.some(c => Object.keys(c).length === 1))
  assert.ok(options.some(c => Object.keys(c).length >= 3))
  const unique = new Set()
  for (const change of options) {
    const tuning = { ...state.best.tuning, ...change }
    assert.ok(validTuning(tuning))
    assert.notDeepEqual(tuning, state.best.tuning)
    unique.add(JSON.stringify(tuning))
  }
  assert.equal(unique.size, options.length)
  const tried = testChange(state, options, { choice: 0 }, 42)
  state.tried.push(tried.key)
  for (const change of proposals(state)) assert.notDeepEqual(change, options[0])
})

test('new prop designs must pass the schema, mesh export and novelty checks', async () => {
  const state = initial()
  const design = { ...defaultProp, style: 'crown', color: 'gold' }
  const propose = value => designProp(state, {
    async ask(prompt, schema) {
      assert.match(prompt, /create_prop/)
      assert.ok(prompt.includes(JSON.stringify(state.draft || state.best.prop)))
      assert.ok(!schema.properties.style.enum.includes(state.best.prop.style))
      assert.ok(!schema.properties.color.enum.includes((state.draft || state.best.prop).color))
      assert.deepEqual(schema.required, propSchema.required)
      return value
    },
  })
  await assert.rejects(propose({ ...design, segments: 99 }), /Invalid prop/)
  state.draft = await propose(design)
  assert.deepEqual(state.draft, design)
  await assert.rejects(propose(design), /unchanged/)
  await assert.rejects(propose(defaultProp), /unchanged/)
  assert.deepEqual(state.best.prop, defaultProp)
})

// Never invoke curl or access the host environment in provider tests.
function mockTransport(...responses) {
  const calls = []
  async function request(url, body, signal, auth) {
    calls.push({ url, body, signal, auth })
    assert.ok(responses.length, 'Unexpected provider request')
    return responses.shift()
  }
  return { calls, request }
}

test('Magnitude discovers the selected model and requests strict JSON without exposing the key', async () => {
  const signal = new AbortController().signal
  const transport = mockTransport(
    { data: [
      { id: 'small', name: 'Other 1.7B' }, { id: 'large', name: 'LFM3 27B' },
      { id: 'mismatch', name: 'LFM3 11.7B' },
      { id: 'chosen', name: 'Liquid lfm3-1.7b', reasoning: { supported_efforts: ['none'] } },
    ] },
    { choices: [{ message: { content: '{"choice":2}' } }] },
    { choices: [{ message: { content: 'private response marker' } }] },
  )
  const model = await connect(signal, transport.request, { MAGNITUDE_NETWORK_KEY: 'fake key marker' })
  assert.equal(model.name, 'Liquid lfm3-1.7b')
  const schema = { type: 'object', properties: { choice: { type: 'integer' } } }
  assert.deepEqual(await model.ask('pick one', schema), { choice: 2 })
  await assert.rejects(model.ask('pick one', schema), { message: 'Model returned invalid tool arguments.' })
  const [list, chat] = transport.calls
  assert.ok(list.url.endsWith('/models'))
  assert.ok(chat.url.endsWith('/chat/completions'))
  assert.equal(chat.body.model, 'chosen')
  assert.equal(chat.body.reasoning_effort, 'none')
  assert.equal(chat.body.response_format.json_schema.strict, true)
  assert.deepEqual(chat.body.response_format.json_schema.schema, schema)
  assert.ok(transport.calls.every(call => call.auth && call.signal === signal))
  assert.doesNotMatch(JSON.stringify(transport.calls), /fake key marker|private response marker/)
})

test('an absent model fails discovery without falling back or disclosing the catalog', async () => {
  const transport = mockTransport({ data: [{ id: 'private-model-27B' }] })
  await assert.rejects(connect(new AbortController().signal, transport.request, { MODEL_MATCH: 'model 1.7B' }),
    error => /unavailable/.test(error.message) && !error.message.includes('private-model'))
  assert.equal(transport.calls.length, 1)
})

test('optional Ollama uses native discovery, JSON format and keep-alive without Magnitude auth', async () => {
  const transport = mockTransport(
    { models: [{ name: 'other:large' }, { name: 'local:small' }] },
    { message: { content: JSON.stringify(defaultProp) } },
  )
  const config = { OLLAMA_URL: 'http://ollama:11434/', MODEL_MATCH: 'LOCAL small' }
  const model = await connect(new AbortController().signal, transport.request, config)
  assert.deepEqual(await model.ask('design', propSchema), defaultProp)
  const [list, chat] = transport.calls
  assert.equal(list.url, 'http://ollama:11434/api/tags')
  assert.equal(chat.url, 'http://ollama:11434/api/chat')
  assert.ok(transport.calls.every(call => !call.auth))
  assert.equal(chat.body.model, 'local:small')
  assert.equal(chat.body.stream, false)
  assert.equal(chat.body.keep_alive, '15m')
  assert.deepEqual(chat.body.format, propSchema)
})
