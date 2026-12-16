import { shapes } from './game/sandbox.mjs'
import { expand, planPrompt, planSchema } from './blueprint.mjs'

const colors = {
  gold: '#ffcb36', orange: '#ff8635', pink: '#ff70c2', red: '#ff4052', violet: '#ab70ff',
  blue: '#358cff', cyan: '#43eaff', mint: '#44ffba', green: '#87e04e', white: '#fff6e8',
}
const object = properties => ({
  type: 'object', additionalProperties: false, properties, required: Object.keys(properties),
})
const choice = (...values) => ({ type: 'string', enum: values })
const number = (minimum, maximum, type = 'number') => ({ type, minimum, maximum })
const sprite = {
  shape: choice(...shapes), color: choice(...Object.keys(colors)), size: number(0.2, 1),
  x: number(-9, 9), y: number(-5, 5),
}
export const rulesSchema = object({
  title: { type: 'string', minLength: 1, maxLength: 36 },
  theme: choice('midnight', 'ice', 'lagoon', 'forest', 'sunset'),
  player: object({
    ...sprite, speed: number(2, 12), move: choice('free', 'horizontal', 'vertical', 'paddle', 'jump'),
    action: choice('none', 'dash', 'fireUp', 'fireRight', 'fireAim'),
  }),
  groups: { type: 'array', minItems: 1, maxItems: 6, items: object({
    ...sprite, speed: number(0, 10), count: number(1, 10, 'integer'),
    spawn: choice('fixed', 'scatter', 'row', 'column', 'stream'),
    move: choice('still', 'up', 'down', 'left', 'right', 'bounce', 'chase', 'patrol', 'zigzag'),
    touch: choice('collect', 'hurt', 'avoid', 'win', 'paddle', 'platform', 'none'),
    hit: choice('none', 'score'), repeat: { type: 'boolean' },
  }) },
  goal: choice('points', 'survive', 'reach'),
  target: number(1, 120, 'integer'), lives: number(1, 5, 'integer'),
})

// Rebuild only declared fields. Treat even a schema-constrained completion as
// untrusted data and fail before embedding anything in the guest source.
function read(rule, value, path = 'program') {
  const invalid = () => { throw Error('Invalid ' + path + '. Follow the game rules schema.') }
  if (rule.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== rule.required.length) invalid()
    return Object.fromEntries(rule.required.map(key => [
      key, read(rule.properties[key], Object.getOwnPropertyDescriptor(value, key)?.value, path + '.' + key),
    ]))
  }
  if (rule.type === 'array') {
    if (!Array.isArray(value) || value.length < rule.minItems || value.length > rule.maxItems) invalid()
    return Array.from(value, (v, i) => read(rule.items, v, path + '[' + i + ']'))
  }
  if (rule.enum) {
    if (!rule.enum.includes(value)) invalid()
  } else if (rule.type === 'string') {
    if (typeof value !== 'string' || !value.trim() || value.length > rule.maxLength || /[\x00-\x1f]/.test(value)) invalid()
    return value.trim()
  } else if (rule.type === 'boolean') {
    if (typeof value !== 'boolean') invalid()
  } else {
    if (!Number.isFinite(value) || value < rule.minimum || value > rule.maximum ||
        (rule.type === 'integer' && !Number.isInteger(value))) invalid()
    return Math.round(value * 100) / 100
  }
  return value
}

const moveText = {
  free: 'Arrows / WASD to move', horizontal: 'Left / Right to steer',
  vertical: 'Up / Down to move', paddle: 'Left / Right to slide',
  jump: 'Left / Right to run, Up to jump',
}
const actionText = {
  none: '', dash: 'dash', fireUp: 'fire up', fireRight: 'fire right', fireAim: 'fire in travel direction',
}

function describe({ player, groups, goal, target }) {
  const action = actionText[player.action]
  const controls = moveText[player.move] + (action ? ' · Space to ' + action :
    player.move === 'jump' ? ' or press Space' : '')
  const hasBall = groups.some(g => g.touch === 'paddle')
  const canShoot = player.action.startsWith('fire')
  let capacity = 0
  const ways = new Set()
  const risks = new Set()
  for (const g of groups) {
    if (g.touch === 'hurt' || g.touch === 'avoid') risks.add(g.shape)
    if (g.touch === 'win') ways.add('reach the ' + g.shape)
    if (g.touch === 'collect') ways.add('collecting ' + plural(g.shape))
    if (g.touch === 'avoid') ways.add('dodging ' + plural(g.shape))
    if (g.touch === 'paddle') ways.add('returning the ' + g.shape)
    if (g.hit === 'score' && (hasBall || canShoot)) ways.add('hitting ' + plural(g.shape))
    if (['collect','avoid','paddle'].includes(g.touch) || (g.hit === 'score' && (hasBall || canShoot)))
      capacity += g.repeat || g.touch === 'paddle' ? Infinity : g.count
    if (g.touch === 'paddle' && (!g.speed || g.move !== 'bounce'))
      throw Error('Use move bounce with speed 3–7 for touch paddle.')
    if (g.touch === 'avoid' && (!g.speed || !['up','down','left','right','zigzag'].includes(g.move)))
      throw Error('Use touch avoid for passing traffic moving down, up, left, right or zigzag. Otherwise use hurt.')
    if (g.touch === 'platform' && player.move !== 'jump')
      throw Error('Use player move jump to land on platforms.')
  }
  let text
  if (goal === 'points') {
    if (capacity < target) throw Error('Insufficient points. Add repeat:true collectibles, reduce target or enable scoring hits.')
    const hints = [...ways].filter(s => !s.startsWith('reach'))
    text = 'Score ' + target + (target === 1 ? ' point' : ' points') + ' by ' + hints[0]
    if (hints[1]) text += ' or ' + hints[1]
  } else if (goal === 'reach') {
    const exit = groups.find(g => g.touch === 'win')
    if (!exit) throw Error('A reach goal needs a group with touch win.')
    text = 'Reach the ' + exit.color + ' ' + exit.shape
  } else {
    if (!risks.size && !hasBall) throw Error('Survival needs a hazard. Add touch hurt to a moving group.')
    text = 'Survive ' + target + (target === 1 ? ' second' : ' seconds')
  }
  if (hasBall) text += '. Don’t let the ball drop'
  else if (risks.size && !text.includes('dodging')) text += '. Avoid ' + plural([...risks][0])
  return { goal: text + '.', controls }
}

function plural(shape) {
  return shape === 'fish' ? 'fish' : shape === 'box' ? 'boxes' : shape + 's'
}

const motion = {
  still: '',
  down: 'o.y -= step', up: 'o.y += step', left: 'o.x -= step', right: 'o.x += step',
  zigzag: 'o.y -= step; o.x = clamp(o.startX + 1.5 * Math.sin(o.age * 3), 10 - r)',
  patrol: 'o.x += step * o.dx; if (Math.abs(o.x) >= 10 - r) { o.dx *= -1; o.x = clamp(o.x, 10 - r) }',
  chase: `const d = Math.max(.01, distance(o, p))
      o.x += step * (p.x - o.x) / d
      o.y += step * (p.y - o.y) / d`,
  bounce: `o.x += step * o.dx
      o.y += step * o.dy
      if (Math.abs(o.x) >= 10 - r) { o.dx *= -1; o.x = clamp(o.x, 10 - r) }
      if (o.y >= 6 - r || (o.y <= r - 6 && o.touch !== 'paddle')) {
        o.dy *= -1
        o.y = clamp(o.y, 6 - r)
      }`,
}

// Emit just the rules used by this game. The exported source stands alone
// in the sandbox and remains editable without this compiler or the model.
function compile({ player, groups, goal, target, lives }) {
  const encode = g => JSON.stringify({ ...g, color: colors[g.color] })
  const has = contact => groups.some(g => g.touch === contact)
  const jumping = player.move === 'jump'
  const firing = player.action.startsWith('fire')
  const dashing = player.action === 'dash'
  const danger = has('hurt') || has('avoid') || has('paddle')
  const targets = groups.some(g => g.hit === 'score')
  const moves = [...new Set(groups.map(g => g.move))].filter(m => motion[m])
  const direction = player.action === 'fireUp' ? '0, dy: 1' :
    player.action === 'fireRight' ? '1, dy: 0' : 'aimX, dy: aimY'
  const pieces = [
    `const p = ${encode(player)}
const groups = [
  ${groups.map(encode).join(',\n  ')}
]
const objects = []
const clamp = (n, edge) => Math.max(-edge, Math.min(edge, n))
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const spread = edge => (Math.random() * 2 - 1) * edge
const width = p.size * ${player.move === 'paddle' ? 3 : 1}
let time = 0`,
    danger && `let lives = ${lives}, shield = 0
function hurt() {
  if (shield > 0) return
  shield = 1
  fx(p.x, p.y, '#ff4052')
  if (--lives === 0) lose()
}`,
    jumping && 'let vy = 0, grounded = false, jumpHeld = false',
    firing && 'let shots = [], cooldown = 0, aimX = 1, aimY = 0',
    dashing && 'let cooldown = 0',
    `
function place(o, first) {
  const g = groups[o.group], r = o.size
  const offset = o.index - (g.count - 1) / 2
  o.age = 0
  o.x = g.x
  o.y = g.y
  o.dx = o.index % 2 ? -.6 : .6
  o.dy = -.8
  if (g.spawn === 'row' || g.spawn === 'fixed') {
    const gap = Math.min(2 * r, (20 - 2 * r) / Math.max(1, g.count - 1))
    o.x = clamp(g.x, 10 - r - gap * (g.count - 1) / 2) + offset * gap
  }
  if (g.spawn === 'column') {
    const gap = Math.min(2 * r, (12 - 2 * r) / Math.max(1, g.count - 1))
    o.y = clamp(g.y, 6 - r - gap * (g.count - 1) / 2) + offset * gap
  }
  if (g.spawn === 'stream') {
    const side = g.move === 'left' || g.move === 'right'
    const edge = side ? 10 : 6
    const gap = first ? (edge - r) * o.index / g.count : 0
    const at = (edge - r - gap) * (g.move === 'right' || g.move === 'up' ? -1 : 1)
    o.x = side ? at : spread(10 - r)
    o.y = side ? spread(6 - r) : at
  }
  if (g.spawn === 'scatter' || (!first && g.spawn !== 'stream' && g.touch === 'collect')) {
    for (let n = 0; n < 18; n++) {
      o.x = spread(10 - r)
      o.y = spread(6 - r)
      if (distance(o, p) > width + r + 1 &&
          !objects.some(b => b !== o && distance(o, b) < b.size + r + .2)) break
    }
  }
  o.startX = o.x
}
groups.forEach((g, group) => {
  for (let index = 0; index < g.count; index++) {
    const o = { ...g, group, index }
    place(o, true)
    objects.push(o)
  }
})
function remove(o) {
  if (o.repeat) place(o, false)
  else o.gone = true
}

function update(dt, input) {
  time += dt
  let speed = p.speed`,
    danger && '  shield = Math.max(0, shield - dt)',
    dashing && `  cooldown -= dt
  if (input.a && cooldown <= 0) { cooldown = 1; fx(p.x, p.y, p.color) }
  if (cooldown > .83) speed *= 2.5`,
    player.move !== 'vertical' && '  p.x = clamp(p.x + input.x * speed * dt, 10 - width)',
    ['free','vertical'].includes(player.move) && '  p.y = clamp(p.y + input.y * speed * dt, 6 - p.size)',
    jumping && `  const oldY = p.y, jump = input.y > 0${player.action === 'none' ? ' || input.a' : ''}
  if (jump && !jumpHeld && grounded) vy = 12
  jumpHeld = jump
  vy -= 24 * dt
  p.y = clamp(p.y + vy * dt, 6 - p.size)
  grounded = p.y <= p.size - 6
  if (grounded || p.y >= 6 - p.size) vy = 0`,
    firing && `  cooldown -= dt
  const aim = Math.hypot(input.x, input.y)
  if (aim) { aimX = input.x / aim; aimY = input.y / aim }
  if (input.a && cooldown <= 0 && shots.length < 14) {
    shots.push({ x: p.x, y: p.y, dx: ${direction} })
    cooldown = .2
  }
  for (const s of shots) {
    s.x += 15 * dt * s.dx
    s.y += 15 * dt * s.dy
  }
  shots = shots.filter(s => Math.abs(s.x) <= 10 && Math.abs(s.y) <= 6)`,
    `  for (const o of objects) {
    if (o.gone) continue
    const r = o.size, step = o.speed * dt
    o.age += dt`,
    ...moves.map(m => `    if (o.move === '${m}') {
      ${motion[m]}
    }`),
    has('paddle') && `    if (o.touch === 'paddle') {
      if (o.dy < 0 && o.y >= p.y && o.y <= p.y + p.size + r && Math.abs(o.x - p.x) <= width + r) {
        o.dx = clamp((o.x - p.x) / (width + r), .9)
        o.dy = Math.sqrt(1 - o.dx * o.dx)
        score++
        fx(o.x, o.y, o.color)
      }
      if (o.y < -6 - r) { hurt(); place(o, false) }
    }`,
    `    if (Math.abs(o.x) > 10 + r || Math.abs(o.y) > 6 + r) {
      ${has('avoid') ? "if (o.touch === 'avoid') score++" : ''}
      remove(o)
      continue
    }`,
    firing && targets && `    if (o.hit === 'score') {
      const i = shots.findIndex(s => distance(s, o) < r + .17)
      if (i >= 0) {
        shots.splice(i, 1)
        score++
        fx(o.x, o.y, o.color)
        remove(o)
        continue
      }
    }`,
    has('paddle') && targets && `    if (o.hit === 'score' && o.touch !== 'paddle') {
      const ball = objects.find(b => b.touch === 'paddle' && distance(o, b) <= r + b.size)
      if (ball) {
        ball.dy = ball.y < o.y ? -Math.abs(ball.dy) : Math.abs(ball.dy)
        score++
        fx(o.x, o.y, o.color)
        remove(o)
        continue
      }
    }`,
    has('platform') && `    if (o.touch === 'platform' && vy <= 0 && Math.abs(p.x - o.x) <= p.size + r &&
        oldY >= o.y + r + p.size && p.y <= o.y + r + p.size) {
      p.y = o.y + r + p.size
      vy = 0
      grounded = true
    }`,
    `    if (Math.hypot(Math.max(0, Math.abs(p.x - o.x) - width + p.size), p.y - o.y) < r + p.size) {`,
    has('win') && "      if (o.touch === 'win') win()",
    has('collect') && "      if (o.touch === 'collect') { score++; fx(o.x, o.y, o.color); remove(o) }",
    (has('hurt') || has('avoid')) && "      if (o.touch === 'hurt' || o.touch === 'avoid') { hurt(); remove(o) }",
    `    }
  }
  for (const o of objects) {
    if (!o.gone) draw(o.shape, o.x, o.y, o.size, o.color)
  }`,
    firing && "  for (const s of shots) draw('ball', s.x, s.y, .17, '#fff8a3')",
    danger && lives > 1 && "  for (let i = 0; i < lives; i++) draw('heart', -9.6 + i * .6, 5.6, .24, '#ff4052')",
    `  const tint = ${danger ? "shield > 0 && Math.sin(time * 28) > 0 ? '#ffffff' : " : ''}p.color`,
    player.move === 'paddle' ? '  for (let i = -1; i <= 1; i++) draw(p.shape, p.x + i * p.size * 2, p.y, p.size, tint)' :
      '  draw(p.shape, p.x, p.y, p.size, tint)',
    goal === 'survive' && !has('collect') && !has('avoid') && !has('paddle') && !targets && '  score = Math.floor(time)',
    goal !== 'reach' && `  if (${danger ? 'lives > 0 && ' : ''}${goal === 'points' ? 'score' : 'time'} >= ${target}) win()`,
    '}',
  ]
  const code = pieces.filter(Boolean).join('\n')
  if (code.length > 12000) throw Error('Simplify the game to fewer groups and moves.')
  return code
}

// Check a complete program and compile it into standalone game code.
export function buildProgram(raw) {
  const program = read(rulesSchema, raw)
  const { goal, controls } = describe(program)
  return { program, code: compile(program), goal, controls, title: program.title, theme: program.theme }
}

// Liquid picks a genre and its cast. Studio expands that into the rules
// language, so even a small local model produces a complete, playable game.
export async function authorRules(model, prompt, prior, issue) {
  const idea = prior && !prior.plan ? prior.prompt + '. Change: ' + prompt : prompt
  const answer = await model.ask(planPrompt(idea, prior?.plan, issue), planSchema, 300)
  const { plan, program } = expand(read(planSchema, answer, 'design'))
  return { ...buildProgram(program), plan }
}
