import test from 'node:test'
import assert from 'node:assert/strict'
import { checkGame } from '../check-game.mjs'

const starter = "let x=0; function update(dt,input){x+=input.x*dt*4; draw('bee',x,0,0.65,'#ffcc44',0); if(x>8)win();}"

async function verify(source, ok, expected) {
  const result = await checkGame(source)
  assert.equal(result.ok, ok, result.summary)
  assert.match(result.summary, expected)
  assert.ok(result.summary.length <= 320)
  return result
}

test('replays a real game from a fresh state, reaching the goal only on the rightward path', async () => {
  const result = await verify(starter, true, /Right win at 2\.02s/)
  assert.match(result.summary, /Idle playing/)
  assert.deepEqual(await checkGame(starter), result)
})

test('supports score-only controls, vertical movement, and survival goals beyond the replay', async () => {
  await verify("function update(dt,input){ draw('coin',0,0); if(input.a) score++ }", true, /Controls responded/)
  await verify("let y=0; function update(dt,i){ y+=i.y*dt; draw('fish',0,y); if(y>5) lose() }", true, /Controls responded/)
  await verify("let t=0; function update(dt,i){ t+=dt; if(t>1){win();return} draw('car',i.x,0) }", true, /win/)
})

test('seeded animations and off-screen reactions alone cannot simulate player control', async () => {
  await verify("function update(dt,i){ draw('star',Math.random(),0); draw('ball',20+i.x,0); score++ }",
    false, /Controls had no effect/)
  await verify("function update(dt,i){ draw('star',i.x,0) } // win() or score++", false, /No goal/)
  await verify("score=0; function update(){draw('star',1,0)}", false, /Controls had no effect.*No goal/)
})

test('rejects empty scenes, off-screen starts, runaway movement and instant failure', async () => {
  await verify("function update(){}", false, /blank/)
  await verify("function update(dt,i){draw('car',20,12); if(i.a) win()}", false, /±10/)
  await verify("let x=0;function update(dt,i){x+=i.x*100*dt;draw('bee',x,0);score++}", false, /Right.*blank/)
  await verify("function update(dt,i){draw('box',i.x,0); lose()}", false, /immediately/)
})

test('reports initialization, runtime and input-specific drawing errors and cleans up', async () => {
  await verify('function update(', false, /setup/)
  await verify('let x=0', false, /update/)
  await verify("function update(dt,i){ draw('bee',0,0,i.a ? -1 : 1) }", false, /Arrows.*positive/)
  await verify("function update(){while(true){}}", false, /interrupt|timed out/i)
  await verify(starter, true, /Right win/)
})

test('benchmark ranks a playable game above one that idling wins', async () => {
  const { benchmarkGame } = await import('../check-game.mjs')
  const good = `let x = 0, c = 3
function update(dt, input) {
  x = Math.max(-9, Math.min(9, x + input.x * 6 * dt))
  if (Math.abs(x - c) < .6) { score++; c = c > 0 ? -6 : 6 }
  if (score >= 6) win()
  draw('coin', c, 0, .4, '#ffcb36'); draw('ship', x, 0, .5, '#43eaff')
}`
  const idleWin = `let t = 0
function update(dt) { t += dt; draw('box', 0, 0, .5, '#ffffff'); if (t > .5) win() }`
  const a = await benchmarkGame(good), b = await benchmarkGame(idleWin)
  assert.ok(a.score > b.score, a.summary + ' vs ' + b.summary)
  assert.match(b.summary, /Idle play wins/)
})
