import test from 'node:test'
import assert from 'node:assert/strict'
import { Creator } from '../creator.mjs'
import { authorRules } from '../rules.mjs'

const design = (difficulty = 'normal') => ({
  genre: 'collect', title: 'Coin Run', theme: 'midnight', hero: 'ship', heroColor: 'cyan',
  good: 'coin', goodColor: 'gold', bad: 'robot', badColor: 'red', difficulty, length: 'normal',
})

test('a request goes from an empty scene to a tested, saved game', async () => {
  const replies = [{ nonsense: true }, design()]
  const open = async () => ({ name: 'Fake LFM', ask: async () => replies.shift() })
  let saved
  const creator = new Creator(null, s => { saved = structuredClone(s) }, open, authorRules)
  assert.equal(creator.command({ action: 'create', prompt: 'Collect coins' }).phase, 'writing')
  await creator.tick()
  const status = creator.status()
  assert.equal(status.phase, 'ready', status.message)
  assert.equal(status.build.title, 'Coin Run')
  assert.equal(status.build.revision, 1)
  assert.equal(status.attempt, 2)
  assert.equal(saved.games.length, 1)
  assert.equal(status.build.plan.genre, 'collect')
  assert.equal(status.build.program.player.shape, 'ship')

  replies.push(design('hard'))
  creator.command({ action: 'revise', prompt: 'Make it harder', expectedId: status.build.id })
  await creator.tick()
  assert.equal(creator.status().build.revision, 2)
  assert.ok(creator.status().canUndo)
  creator.command({ action: 'undo_creation' })
  assert.equal(creator.status().build.revision, 1)
})

test('a model that never follows the rules leaves a clear failure', async () => {
  const open = async () => ({ name: 'Fake', ask: async () => ({}) })
  const creator = new Creator(null, () => {}, open, authorRules)
  creator.command({ action: 'create', prompt: 'Anything' })
  await creator.tick()
  assert.equal(creator.status().phase, 'failed')
  assert.match(creator.status().message, /could not make a playable version/)
})
