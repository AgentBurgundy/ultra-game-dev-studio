import test from 'node:test'
import assert from 'node:assert/strict'
import { authorRules, buildProgram } from '../rules.mjs'
import { expand, genres } from '../blueprint.mjs'
import { checkGame } from '../check-game.mjs'

const player = o => ({ shape: 'ship', color: 'cyan', size: .5, x: 0, y: -4, speed: 6, ...o })
const group = o => ({
  shape: 'coin', color: 'gold', size: .5, x: 0, y: 2, speed: 0, count: 5, spawn: 'scatter',
  move: 'still', touch: 'collect', hit: 'none', repeat: true, ...o,
})
const game = o => ({ title: 'Test', theme: 'midnight', goal: 'points', target: 10, lives: 3, ...o })
const author = async program => buildProgram(structuredClone(program))
const plan = o => ({ genre: 'collect', title: 'Ghost Run', theme: 'midnight', hero: 'ghost', heroColor: 'white',
  good: 'star', goodColor: 'gold', bad: 'robot', badColor: 'red', difficulty: 'normal', length: 'normal', ...o })
const design = (reply, prompt = 'idea', prior, issue) => {
  let task
  const model = { ask: async text => { task = text; return structuredClone(reply) } }
  return authorRules(model, prompt, prior, issue).then(build => ({ ...build, task }))
}

const samples = {
  collector: game({ player: player({ move: 'free', action: 'none' }), groups: [
    group({}),
    group({ shape: 'box', color: 'red', move: 'chase', speed: 2, count: 1, spawn: 'fixed', x: 8, y: 4, touch: 'hurt' }),
  ] }),
  shooter: game({ player: player({ move: 'horizontal', action: 'fireUp' }), groups: [
    group({ shape: 'box', color: 'violet', move: 'patrol', speed: 2, count: 6, spawn: 'row', y: 4, touch: 'hurt', hit: 'score' }),
  ] }),
  breakout: game({ target: 5, player: player({ shape: 'box', move: 'paddle', action: 'none', y: -5 }), groups: [
    group({ shape: 'ball', move: 'bounce', speed: 5, count: 1, spawn: 'fixed', touch: 'paddle', repeat: false }),
    group({ shape: 'box', color: 'pink', count: 8, spawn: 'row', y: 4, touch: 'none', hit: 'score', repeat: false }),
  ] }),
  dodger: game({ goal: 'survive', target: 20, player: player({ move: 'horizontal', action: 'dash' }), groups: [
    group({ shape: 'box', color: 'red', move: 'down', speed: 4, count: 4, spawn: 'stream', touch: 'avoid' }),
  ] }),
  platformer: game({ goal: 'reach', target: 1, lives: 1, player: player({ move: 'jump', action: 'none', x: -8, y: -5 }), groups: [
    group({ shape: 'box', color: 'green', count: 4, spawn: 'row', y: -2, touch: 'platform' }),
    group({ shape: 'star', count: 1, spawn: 'fixed', x: 8, y: 0, touch: 'win', repeat: false }),
  ] }),
}

for (const [name, program] of Object.entries(samples)) {
  test(`${name} rules compile into a game that passes the playtest`, async () => {
    const build = await author(program)
    assert.equal(build.title, 'Test')
    assert.deepEqual(build.program, program)
    assert.match(build.goal, /^(Score|Survive|Reach) /)
    assert.ok(build.controls.length > 0)
    const check = await checkGame(build.code)
    assert.ok(check.ok, check.summary)
  })
}

test('goal text reads as a sentence', async () => {
  assert.equal((await author(samples.collector)).goal, 'Score 10 points by collecting coins. Avoid boxes.')
  assert.equal((await author(samples.breakout)).goal,
    'Score 5 points by returning the ball or hitting boxes. Don\u2019t let the ball drop.')
  assert.equal((await author(samples.dodger)).goal, 'Survive 20 seconds. Avoid boxes.')
})

test('only declared fields with allowed values are accepted', async () => {
  const bad = [
    { ...samples.collector, extra: 1 },
    { ...samples.collector, theme: 'space' },
    { ...samples.collector, target: 500 },
    { ...samples.collector, lives: 2.5 },
    { ...samples.collector, title: 'line\nbreak' },
    { ...samples.collector, title: '   ' },
    { ...samples.collector, groups: [] },
    { ...samples.collector, player: { ...samples.collector.player, speed: '6' } },
    { ...samples.collector, groups: [{ ...samples.collector.groups[0], move: 'teleport' }] },
    null, [],
  ]
  for (const program of bad) await assert.rejects(author(program), /Invalid program/)
})

test('the title never reaches the generated code', async () => {
  const title = "x'); lose(); ('"
  const build = await author({ ...samples.collector, title })
  assert.equal(build.title, title)
  assert.ok(!build.code.includes(title))
})

test('rules that cannot be won are rejected with a fix for the model', async () => {
  await assert.rejects(author({ ...samples.collector, goal: 'reach', target: 1 }), /touch win/)
  await assert.rejects(author({ ...samples.collector, target: 100,
    groups: [group({ repeat: false }), samples.collector.groups[1]] }), /Insufficient points/)
  await assert.rejects(author({ ...samples.platformer, player: player({ move: 'free', action: 'none' }) }), /move jump/)
  await assert.rejects(author({ ...samples.dodger, groups: [group({ touch: 'none' })] }), /hazard/)
  await assert.rejects(author({ ...samples.breakout, groups: [
    group({ shape: 'ball', move: 'still', count: 1, spawn: 'fixed', touch: 'paddle' }),
  ] }), /move bounce/)
})

test('every genre and difficulty expands into a game that passes the playtest', async () => {
  for (const genre of Object.keys(genres)) for (const difficulty of ['easy', 'normal', 'hard']) {
    const build = buildProgram(expand(plan({ genre, difficulty })).program)
    const check = await checkGame(build.code)
    assert.ok(check.ok, genre + ' ' + difficulty + ': ' + check.summary)
  }
})

test('the model only picks a genre and cast, and Studio fills in the rules', async () => {
  const build = await design(plan({ genre: 'shoot' }), 'Robots invade')
  assert.equal(build.title, 'Ghost Run')
  assert.equal(build.plan.genre, 'shoot')
  assert.equal(build.program.player.action, 'fireUp')
  assert.equal(build.program.player.shape, 'ghost')
  assert.ok(build.program.groups.some(g => g.shape === 'robot' && g.hit === 'score'))
  assert.match(build.task, /Game idea: Robots invade/)
})

test('repeated colors and shapes are separated so hazards stay visible', async () => {
  const { plan: tidy, program } = expand(plan({ heroColor: 'red', goodColor: 'red', badColor: 'red', bad: 'star' }))
  assert.equal(new Set([tidy.heroColor, tidy.goodColor, tidy.badColor]).size, 3)
  assert.notEqual(tidy.bad, tidy.good)
  assert.ok(program.groups.every(g => g.color !== 'white' || g.shape === 'ball' || g.shape === tidy.hero))
})

test('an invalid design is rejected before any code is built', async () => {
  await assert.rejects(design({ ...plan(), genre: 'racing' }), /Invalid design/)
  await assert.rejects(design({ ...plan(), extra: 1 }), /Invalid design/)
})

test('revisions send the current design and the last playtest problem', async () => {
  const first = await design(plan())
  const second = await design(plan({ genre: 'dodge' }), 'Make it harder', first, 'Score stayed at 0.')
  assert.ok(second.task.includes(JSON.stringify(first.plan)))
  assert.match(second.task, /Apply this change and return the whole design: Make it harder/)
  assert.match(second.task, /The last version had a problem: Score stayed at 0\./)
  assert.match(first.task, /Game idea: idea/)
})

test('games saved before designs existed can still be revised', async () => {
  const old = { prompt: 'Collect coins', program: samples.collector }
  const build = await design(plan(), 'Add robots', old)
  assert.match(build.task, /Game idea: Collect coins\. Change: Add robots/)
})
