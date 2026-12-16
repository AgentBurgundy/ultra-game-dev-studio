import { createServer } from 'node:net'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { connect } from './provider.mjs'
import { experiment, designProp, measure, original } from './engine.mjs'
import { Creator } from './creator.mjs'

export class Autopilot {
  constructor(saved, save, open = connect) {
    this.save = save
    this.open = open
    this.original = original()
    this.state = saved ?? {
      version: 1, running: false, message: 'Ready for the first playtest.', nextAt: null,
      model: process.env.MODEL_MATCH || 'Local AI', iterations: 0, accepted: 0, serial: 0,
      best: this.original, draft: null, undo: [], history: [], tried: [], failures: 0, stale: 0,
    }
    if (this.state.version !== 1) throw Error('Unsupported worker state.')
    // Recalculate scores on upgrade so old baselines do not skew new comparisons.
    if (saved) {
      this.state.best = measure(saved.best)
      this.state.undo = saved.undo.map(measure)
      if (!saved.running && saved.nextAt != null) {
        this.state.nextAt = null
        this.state.message = 'Interrupted before completion. Ready to retry.'
      }
    }
    const seconds = Number(process.env.INTERVAL_SECONDS)
    this.interval = Number.isFinite(seconds) ? Math.max(60, Math.min(seconds, 3600)) * 1000 : 180000
    this.phase = saved?.running ? saved.failures ? 'retrying' : 'waiting' : 'paused'
    if (saved?.running) this.state.nextAt ??= Date.now()
    this.active = null
    this.queued = null
  }

  status() {
    const { running, message, nextAt, model, iterations, accepted, best, draft, history, undo } = this.state
    return { running, phase: this.phase, message, nextAt, model, iterations, accepted, best, draft,
      history, original: this.original, canRollback: !!undo.length }
  }

  record(outcome, summary, score = null) {
    const s = this.state
    s.history.unshift({ id: ++s.serial, at: Date.now(), outcome, summary, score })
    s.history.length = Math.min(s.history.length, 48)
    s.message = summary
  }

  replace(build) {
    const s = this.state
    s.undo.unshift(s.best)
    s.undo = s.undo.slice(0, 12)
    s.best = { ...build, revision: s.serial + 1 }
  }

  command(action) {
    const s = this.state
    if (action === 'status') return this.status()
    if (action === 'start' && s.running) return this.status()
    if (!['start', 'pause', 'rollback', 'design', 'adopt', 'step'].includes(action))
      return { error: 'Unknown command.' }
    if (action === 'rollback' && !s.undo.length) return { error: 'No earlier build.' }
    if (action === 'adopt' && !s.draft) return { error: 'Design a prop first.' }
    if (action === 'step' && s.running) return { error: 'Pause before running a single test.' }
    if ((this.active || this.queued) && !['pause', 'rollback'].includes(action))
      return { error: 'A test is already active.' }
    this.active?.abort()
    this.queued = null
    this.phase = 'paused'
    s.running = false
    s.nextAt = null
    s.failures = 0
    if (action === 'rollback') {
      s.best = s.undo.shift()
      s.stale = 0
      this.record('rollback', 'Restored build ' + s.best.revision + ' and paused.', s.best.score)
    } else if (action === 'adopt') {
      this.replace({ ...s.best, prop: s.draft })
      s.draft = null
      this.record('kept', 'Added the approved beacon to the course.')
    } else if (action === 'pause') {
      s.message = 'Paused. The current build is saved.'
    } else {
      this.phase = 'queued'
      this.queued = action
      s.running = action === 'start'
      s.nextAt = Date.now()
      s.message = action === 'design' ? 'Designing a new beacon.' : 'Preparing the next flight.'
    }
    this.save(s)
    return this.status()
  }

  // One owner can change a build. Pause, even during inference, invalidates
  // the turn before any result can be promoted.
  async tick(now = Date.now()) {
    const s = this.state
    if (this.active || (!s.running && !this.queued) || now < s.nextAt) return
    const design = this.queued === 'design'
    this.queued = null
    const turn = this.active = new AbortController()
    const setPhase = (phase, message) => {
      turn.signal.throwIfAborted()
      this.phase = phase
      s.message = message
    }
    setPhase('thinking', design ? 'Designing a beacon.' : 'Planning a flight and choosing a change.')
    s.nextAt = null
    try {
      const model = await this.open(turn.signal)
      turn.signal.throwIfAborted()
      s.model = model.name
      if (design) {
        const draft = await designProp(s, model)
        turn.signal.throwIfAborted()
        s.draft = draft
        this.record('draft', 'Built a ' + draft.color + ' ' + draft.style + ' for review.')
      } else {
        const result = await experiment(s, model, setPhase)
        turn.signal.throwIfAborted()
        s.iterations++
        s.tried = [...s.tried.slice(-2047), result.key]
        this.record('played', result.played)
        if (result.keep) {
          this.replace(result.build)
          s.stale = 0
          s.accepted++
        } else s.stale++
        this.record(result.keep ? 'kept' : 'rejected', result.summary, result.build.score)
      }
      s.failures = 0
    } catch (error) {
      if (turn.signal.aborted) return
      s.failures++
      // Only host-authored, non-sensitive errors may reach Studio.
      const safe = ['Selected model is unavailable. Check MODEL_MATCH and the installed models.',
        'Local inference request failed. Check model service and access.',
        'Invalid flight plan.', 'Invalid test choice.', 'Prop is unchanged.',
        'Model returned invalid tool arguments.']
      this.record('error', safe.includes(error.message) ? error.message :
        'Could not finish the experiment. The previous build is safe.')
    } finally {
      this.active = null
    }
    this.phase = !s.running ? 'paused' : s.failures ? 'retrying' : s.stale >= 20 ? 'resting' : 'waiting'
    const delay = s.failures ? Math.min(3600000, 60000 * 2 ** Math.min(s.failures - 1, 6))
      : this.interval * (s.stale >= 20 ? 4 : 1)
    s.nextAt = s.running ? Date.now() + delay : null
    this.save(s)
  }
}

const creations = new Set(['create_status', 'create', 'revise', 'cancel_creation',
  'undo_creation', 'load_creation', 'iterate_creation'])

// Route New game commands to the Creator and Night Relay commands to the
// Autopilot. Only the request fields each command reads are passed on.
export function route(request, autopilot, creator) {
  const action = request?.action
  if (!creations.has(action)) return autopilot.command(action)
  const { prompt, expectedId } = request
  return creator.command({ action, prompt, expectedId })
}

function store(file) {
  let saved
  try { saved = JSON.parse(readFileSync(file, 'utf8')) }
  catch (error) { if (error.code !== 'ENOENT') throw Error('Cannot read saved state.') }
  return [saved, state => {
    writeFileSync(file + '.next', JSON.stringify(state), { flush: true })
    renameSync(file + '.next', file)
  }]
}

function serve() {
  process.umask(0o077)
  const worker = new Autopilot(...store('/data/state.json'))
  const creator = new Creator(...store('/data/creations.json'))
  const socket = '/tmp/ultra.sock'
  rmSync(socket, { force: true })
  const server = createServer({ allowHalfOpen: true }, client => {
    let data = ''
    client.setTimeout(4000, () => client.destroy())
    client.on('error', () => client.destroy())
    client.on('data', chunk => {
      data += chunk
      if (data.length > 4096) client.destroy()
    })
    client.on('end', () => {
      if (client.destroyed) return
      let request
      // Windows PowerShell can prefix piped input with a byte order mark.
      try { request = JSON.parse(data.replace(/^\uFEFF/, '')) } catch {}
      client.end(JSON.stringify(route(request, worker, creator)) + '\n')
    })
  })
  server.maxConnections = 8
  server.listen(socket)
  setInterval(() => { void worker.tick(); void creator.tick() }, 500)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) serve()
