import assert from 'node:assert/strict';
import { course } from './course.mjs';

const seed=Number(process.env.UGDS_SEED??42);
const baseline=course(seed);
const inputs=Array.from({length:510},(_,i)=>{
  const gate=baseline.gates[Math.floor(i/80)];
  if(!gate || i%80>1)return 0;
  const delta=gate.pos.x/2-(baseline.gates[Math.floor(i/80)-1]?.pos.x??0)/2;
  return i%80<Math.abs(delta)?Math.sign(delta):0;
});
// A missed change of lane must trip an assertion, even when the process starts normally.
if(process.argv.includes('--miss-first'))inputs[0]=baseline.gates[0].pos.x===0?1:0;
function replay(){
  const game=course(seed);
  assert.equal(game.score,0);
  for(const action of inputs)game.tick(action);
  assert.deepEqual(game.times,[74,154,234,314,394,474]);
  assert.equal(game.done,true);
  game.tick(1);
  assert.equal(game.step,510);
  assert.equal(game.score,6);
  return game;
}
const run=replay();
assert.deepEqual(replay().times,run.times);
console.log('UGDS_METRICS '+JSON.stringify({gates:run.score,first_gate_frame:run.times[0],finish_frame:run.step,resets_checked:1}));
