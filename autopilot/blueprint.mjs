import { shapes } from './game/sandbox.mjs'

// Small local models cannot fill the whole rules language reliably. They make a
// handful of choices here, and Studio expands them into a complete program.
const colorNames = ['gold', 'orange', 'pink', 'red', 'violet', 'blue', 'cyan', 'mint', 'green', 'white']
const choice = (...values) => ({ type: 'string', enum: values })
const object = properties => ({
  type: 'object', additionalProperties: false, properties, required: Object.keys(properties),
})

export const genres = {
  collect: 'move anywhere and gather the good things while bad things chase you',
  dodge: 'steer left and right while bad things fall or drive at you; survive',
  shoot: 'move left and right and fire up at a row of bad things',
  breakout: 'slide a paddle to bounce a ball into a wall of good things',
  platform: 'run and jump across platforms to reach the good thing, past a bad thing',
  survive: 'bad things swarm and chase you; stay alive, grab good things for points',
  catch: 'move along the bottom catching falling good things and avoiding falling bad things',
}

export const planSchema = object({
  genre: choice(...Object.keys(genres)),
  title: { type: 'string', minLength: 1, maxLength: 36 },
  theme: choice('midnight', 'ice', 'lagoon', 'forest', 'sunset'),
  hero: choice(...shapes), heroColor: choice(...colorNames),
  good: choice(...shapes), goodColor: choice(...colorNames),
  bad: choice(...shapes), badColor: choice(...colorNames),
  difficulty: choice('easy', 'normal', 'hard'),
  length: choice('short', 'normal', 'long'),
})

const examples = [
  ['A ghost collects stars while robots chase it', 'collect, hero ghost, good star, bad robot'],
  ['A car weaves through oncoming traffic', 'dodge, hero car, good coin, bad car'],
  ['Blast alien ships with a rocket', 'shoot, hero ship, good gem, bad ship'],
  ['Break a wall of crystals with a ball', 'breakout, hero box, good crystal, bad rock'],
  ['A bee hops up flowers to reach the hive', 'platform, hero bee, good portal, bad robot'],
  ['Outlast a swarm of ghosts', 'survive, hero heart, good star, bad ghost'],
  ['Catch falling coins, avoid rocks', 'catch, hero box, good coin, bad rock'],
]

export function planPrompt(idea, prior, issue) {
  return [
    'Turn the game idea into a game design. Pick the genre that best fits the idea:',
    ...Object.entries(genres).map(([name, text]) => '- ' + name + ': ' + text),
    'Then pick shapes from the allowed list. hero is the character the player controls, good is the',
    'thing the player wants, bad is the danger. Pick the closest shape when the exact one is missing.',
    'Use three different shapes and three different colors. Write a short, catchy title.',
    'Examples:',
    ...examples.map(([text, pick]) => '- "' + text + '" -> ' + pick),
    prior ? 'Current design: ' + JSON.stringify(prior) + '\nApply this change and return the whole design: ' + idea
      : 'Game idea: ' + idea,
    issue ? 'The last version had a problem: ' + String(issue).slice(0, 300) : '',
  ].filter(Boolean).join('\n')
}

// Variety without breaking the template: a distinct hero, and colors that do
// not hide the danger.
function tidy(plan) {
  const p = { ...plan }
  const used = new Set()
  for (const key of ['heroColor', 'goodColor', 'badColor']) {
    if (used.has(p[key])) p[key] = colorNames.find(c => !used.has(c))
    used.add(p[key])
  }
  if (p.bad === p.good) p.bad = p.good === 'rock' ? 'box' : 'rock'
  return p
}

const scale = { easy: .75, normal: 1, hard: 1.3 }
const extra = { easy: 0, normal: 1, hard: 2 }
const round = n => Math.round(n * 100) / 100

export function expand(raw) {
  const plan = tidy(raw)
  const k = scale[plan.difficulty], more = extra[plan.difficulty]
  const pick = (short, normal, long) => ({ short, normal, long })[plan.length]
  const hero = (o = {}) => ({ shape: plan.hero, color: plan.heroColor, size: .5, x: 0, y: -4,
    speed: 6, move: 'free', action: 'none', ...o })
  const group = (kind, o) => ({ shape: plan[kind], color: plan[kind + 'Color'], size: .5, x: 0, y: 0,
    speed: 0, count: 1, spawn: 'scatter', move: 'still', touch: 'none', hit: 'none', repeat: true, ...o })
  const base = { title: plan.title, theme: plan.theme, lives: plan.difficulty === 'hard' ? 2 : 3 }
  const make = {
    collect: () => ({ goal: 'points', target: pick(8, 12, 20), player: hero(), groups: [
      group('good', { count: 5, touch: 'collect' }),
      group('bad', { count: 1 + Math.floor(more / 2), spawn: 'fixed', x: 8, y: 4, move: 'chase',
        speed: round(2 * k), touch: 'hurt' }),
    ] }),
    dodge: () => ({ goal: 'survive', target: pick(15, 25, 40), player: hero({ move: 'horizontal', action: 'dash' }),
      groups: [
        group('bad', { count: 3 + more, spawn: 'stream', move: 'down', speed: round(4 * k), touch: 'avoid' }),
        group('good', { count: 1, spawn: 'stream', move: 'down', speed: 3, touch: 'collect' }),
      ] }),
    shoot: () => ({ goal: 'points', target: pick(10, 15, 25),
      player: hero({ y: -4.5, move: 'horizontal', action: 'fireUp' }), groups: [
        group('bad', { count: 5 + more, spawn: 'row', y: 4, move: 'patrol', speed: round(2 * k),
          touch: 'hurt', hit: 'score' }),
        group('good', { count: 1, spawn: 'stream', move: 'down', speed: 3, touch: 'collect' }),
      ] }),
    breakout: () => ({ goal: 'points', target: pick(5, 8, 10),
      player: hero({ y: -5, move: 'paddle' }), groups: [
        { ...group('good', { shape: 'ball', color: 'white', count: 1, spawn: 'fixed', move: 'bounce',
          speed: round(5 * k), touch: 'paddle', repeat: false }) },
        group('good', { count: 10, spawn: 'row', y: 4, hit: 'score', repeat: false }),
      ] }),
    platform: () => ({ goal: 'reach', target: 1, player: hero({ x: -8, y: -5, move: 'jump' }), groups: [
      { ...group('bad', { shape: 'box', color: 'green', count: 4, spawn: 'row', y: -2, touch: 'platform' }) },
      group('good', { count: 1, spawn: 'fixed', x: 8, y: 1, touch: 'win', repeat: false }),
      group('bad', { count: 1, spawn: 'fixed', x: 4, y: -5, move: 'patrol', speed: round(2 * k), touch: 'hurt' }),
    ] }),
    survive: () => ({ goal: 'survive', target: pick(20, 30, 45), player: hero(), groups: [
      group('bad', { count: 2 + more, move: 'chase', speed: round(2 * k), touch: 'hurt' }),
      group('good', { count: 3, touch: 'collect' }),
    ] }),
    catch: () => ({ goal: 'points', target: pick(10, 15, 25), player: hero({ y: -4.5, speed: 7, move: 'horizontal' }),
      groups: [
        group('good', { count: 3, spawn: 'stream', move: 'down', speed: round(3 * k), touch: 'collect' }),
        group('bad', { count: 1 + more, spawn: 'stream', move: 'down', speed: round(3.5 * k), touch: 'hurt' }),
      ] }),
  }
  const { goal, target, player, groups } = make[plan.genre]()
  return { plan, program: { title: base.title, theme: base.theme, player, groups, goal, target, lives: base.lives } }
}
