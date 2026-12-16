const theme = ['lagoon','sunset','midnight','forest','ice']
const designSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    title: { type: 'string', maxLength: 36 }, goal: { type: 'string', maxLength: 110 },
    controls: { type: 'string', maxLength: 82 }, theme: { type: 'string', enum: theme },
  },
  required: ['title','goal','controls','theme'],
}

const system = [
  'You are a JavaScript game programmer. Output ONLY concise JS without comments. Write 20-55 lines.',
  'Write ONLY top-level let state and ONE function update(dt,input) called each frame. All APIs are already provided.',
  'dt is seconds (1/60). input.x is -1 left, 0 or 1 right. input.y is -1 down, 0 or 1 up. input.a is true while Space is held.',
  'Board x=-10 left to 10 right, y=-6 bottom to 6 top. Start inside. Clamp player to board. Speed about 5 units per second.',
  'Built-ins already defined. Call draw(shape,x,y,radius,color,angle=0) each frame for every object. Every frame starts empty.',
  'shape MUST be one of these strings: box ball coin star crystal ring tree ship cone heart cloud rock robot flower portal bee fish ghost gem car.',
  'Use radius 0.3 to 0.8. Color MUST be quoted 6 digit hex like "#ffe030". Angle in radians. fx(x,y,color) bursts particles on events.',
  'score is an existing global number. Increase with score += 1. Never declare score. Call win() or lose() to finish. Studio handles restart.',
  'Implement responsive movement, interesting collisions using Math.hypot, score, and achievable goal. Make hazards fair and start away from player.',
  'Show the player and distinct objects from the first frame. Use vibrant colors, different positions and subtle animation. No title screen.',
  'Use only JavaScript Math, arrays and the above API. Never use window, DOM, imports, timer, console, web, classes or main loop.',
  'Example showing API syntax ONLY for a different task, not a full game:',
  'let u=0, v=2, time=0;',
  'function update(dt,input){',
  ' time+=dt;',
  ' u=Math.max(-9, Math.min(9, u+input.x*dt*5));',
  ' draw("box",u,v,0.55,"#66eeff");',
  ' draw("ring",3,Math.sin(time),0.45,"#ff6655");',
  ' if(Math.hypot(u-3,v-Math.sin(time))<0.9) lose();',
  '}',
].join('\n')

export async function planGame(model, prompt, prior) {
  const plan = await model.ask(
    'Use design_game. Give this small original game a short title, objective and VERY short controls. ' +
    'Single screen. Arrow keys or WASD for movement, optional Space for an action. No mouse. ' +
    'Use a concise imperative for the objective. ' +
    (prior ? 'Preserve this game and its title while applying the change: ' +
      JSON.stringify({title:prior.title,goal:prior.goal,controls:prior.controls,theme:prior.theme}) + '\nChange: ' : 'Idea: ') +
    prompt, designSchema)
  if (!theme.includes(plan?.theme) || !['title','goal','controls'].every(k => typeof plan[k] === 'string' && plan[k].trim()))
    throw Error('Incomplete design')
  return { title: plan.title.trim().slice(0,36), goal: plan.goal.trim().slice(0,110),
    controls: plan.controls.trim().slice(0,82), theme: plan.theme }
}

export async function writeGame(model, prompt, prior, plan, rejected, issue) {
  const task = [
    prior ? 'Requested revision: ' + prompt : 'Game idea: ' + prompt,
    'Title: ' + plan.title,
    prior && !rejected ? 'Change the existing source. Retain its working features and return the whole program.\n' + prior.code : '',
    rejected ? 'This previous attempt failed the playtest.\n' + rejected + '\nPlaytest error: ' + issue +
      '\nFix this problem. Output the full corrected program now.' : '',
    'Write ONLY the let declarations and update(dt,input). Include all game rules and draw every object with draw() inside update(). Do NOT declare score, draw, fx, win or lose.',
  ].filter(Boolean).join('\n')
  const result = await model.write(system, task)
  const code = (result.match(/```(?:javascript|js)?\s*([\s\S]*?)```/i)?.[1] || result).trim()
  return code
}
