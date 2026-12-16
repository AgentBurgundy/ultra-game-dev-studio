import { randomUUID } from 'node:crypto'
import { connect } from './provider.mjs'
import { authorRules } from './rules.mjs'
import { checkGame, benchmarkGame } from './check-game.mjs'

const delay = 180000
const attempts = 3
const goals = [
  'Give the player a fair start and improve the pacing. Keep goals achievable.',
  'Improve the placement and movement of the existing level objects for more interesting decisions.',
  'Tune responsiveness and difficulty. Avoid wins without playing or instant losses.',
]

// Each project starts with an empty scene. Its revision chain is separate
// from the Night Relay demo. Only fully tested snapshots enter this library.
export class Creator {
  constructor(saved, save, open = connect, author = authorRules) {
    this.save = save
    this.open = open
    this.author = author
    this.state = saved || {
      games: [], continuous: false, nextAt: null, stale: 0, turns: 0,
      model: process.env.MODEL_MATCH || 'Local AI', message: 'Ready to make a game.',
    }
    this.active = null
    this.phase = this.current ? 'ready' : 'idle'
    this.attempt = 0
    if (this.state.pending) {
      this.phase = 'writing'
      this.state.message = 'Resuming the saved request.'
    }
  }

  get current() { return this.state.games[0]?.build }
  get busy() { return !!(this.active || this.state.pending) }

  status() {
    const { games, model, continuous, message } = this.state
    return { phase: this.phase, model, message, continuous, attempt: this.attempt,
      build: this.current ?? null, canUndo: !!games[0]?.undo.length,
      library: games.map(({ build }) => ({ id: build.id, title: build.title })) }
  }

  command({ action, prompt, expectedId }) {
    const s = this.state
    if (action === 'create_status') return this.status()
    if (!['create','revise','load_creation','cancel_creation','undo_creation','iterate_creation'].includes(action))
      return { error: 'Unknown game command.' }
    if (expectedId && this.current?.id !== expectedId)
      return { error: 'The active game changed. Reopen it before updating.' }
    const stop = action === 'cancel_creation' || (action === 'iterate_creation' && s.continuous)
    if (!stop && this.busy) return { error: 'Stop the active build or wait for it to finish.' }
    if (!stop && action !== 'create' && !this.current) return { error: 'Create a game first.' }
    if (['create','revise'].includes(action) && (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 800))
      return { error: 'Use a description of 1 to 800 characters.' }
    if (action === 'create' && s.games.length >= 100)
      return { error: 'The server library is full. Download games before archiving older projects.' }
    const selected = action === 'load_creation' ? s.games.findIndex(g => g.build.id === prompt) : 0
    if (selected === -1) return { error: 'Game not found.' }
    if (action === 'undo_creation' && !s.games[0].undo.length) return { error: 'No previous version.' }

    s.continuous = false
    s.nextAt = null
    s.stale = 0
    this.attempt = 0
    if (stop) {
      this.active?.abort()
      s.pending = null
      s.message = 'Stopped. Saved games are unchanged.'
    } else if (action === 'load_creation') {
      s.games.unshift(s.games.splice(selected, 1)[0])
      s.message = 'Opened saved game.'
    } else if (action === 'undo_creation') {
      const project = s.games[0]
      project.build = project.undo.shift()
      s.message = 'Restored the previous version.'
    } else if (action === 'iterate_creation') {
      s.continuous = true
      s.nextAt = Date.now()
      s.message = 'Automatic playtests enabled.'
    } else {
      s.pending = { action, prompt: prompt.trim() }
      s.message = action === 'create' ? 'Starting with an empty scene.' : 'Updating the current game.'
    }
    this.phase = s.pending ? 'writing' : this.current ? 'ready' : 'idle'
    this.save(s)
    return this.status()
  }

  async tick(now = Date.now()) {
    const s = this.state
    if (this.active || (!s.pending && (!s.continuous || now < s.nextAt))) return
    const turn = this.active = new AbortController()
    const signal = turn.signal
    const auto = !s.pending
    const prior = s.pending?.action === 'create' ? null : this.current
    const prompt = auto ? goals[s.turns++ % goals.length] + ' Keep the title, controls and core rules.' : s.pending.prompt
    const stage = (phase, message) => {
      signal.throwIfAborted()
      this.phase = phase
      s.message = message
    }
    try {
      stage('writing', 'Connecting to the local model.')
      const model = await this.open(signal)
      signal.throwIfAborted()
      s.model = model.name
      let issue = ''
      const before = auto && await benchmarkGame(prior.code)
      for (let attempt = 1; attempt <= attempts; attempt++) {
        stage(attempt === 1 ? 'writing' : 'repairing', issue || 'Designing the level, movement and game rules.')
        this.attempt = attempt
        let design
        try {
          design = await this.author(model, prompt, prior, issue || before?.summary)
        } catch {
          signal.throwIfAborted()
          issue = 'The design was incomplete. Check each game rule and use only allowed values.'
          continue
        }
        stage('testing', 'Playing with different inputs and checking for errors.')
        const check = await checkGame(design.code)
        signal.throwIfAborted()
        if (!check.ok) { issue = check.summary; continue }
        if (prior?.code === design.code) {
          issue = 'This is the same game. Change at least one gameplay rule or object placement.'
          if (auto) break
          continue
        }
        if (auto) {
          const after = await benchmarkGame(design.code)
          signal.throwIfAborted()
          if (after.score <= before.score || after.score === 0) {
            issue = 'Kept the current game. The new playtest score did not improve.'
            break
          }
          design.title = prior.title
        }
        const build = {
          ...design, id: prior?.id || randomUUID(), prompt: auto ? prior.prompt : prompt,
          revision: 1 + (prior?.revision || 0), model: model.name,
        }
        // Leave headroom for the library and control envelope on the SSH bridge.
        if (Buffer.byteLength(JSON.stringify(build)) > 52000) {
          issue = 'Use a smaller level with fewer groups.'
          continue
        }
        if (prior) {
          const project = s.games[0]
          project.undo = [prior, ...project.undo.slice(0, 7)]
          project.build = build
        } else s.games.unshift({ build, undo: [] })
        s.stale = 0
        stage('ready', check.summary)
        break
      }
      if (this.phase !== 'ready') {
        s.stale++
        stage(auto ? 'ready' : 'failed', auto ? 'Last version kept. ' + issue :
          'The model could not make a playable version. ' + issue)
      }
    } catch {
      if (signal.aborted) return
      s.stale++
      stage('failed', 'Could not reach the selected model. Check the local model service and try again.')
    } finally {
      this.active = null
    }
    s.pending = null
    s.nextAt = s.continuous ? Date.now() + delay * (s.stale >= 5 ? 4 : 1) : null
    this.save(s)
  }
}
