// Same fixed-step simulation for the renderer and the verification runner.
import { Vector3, Box3 } from 'three';
const size=new Vector3(.7,.7,.7);
export function course(seed) {
  let state=seed>>>0;
  function nextLane(){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    return (state>>>16)%3-1;
  }
  const gates=Array.from({length:6},(_,i)=>{
    const pos=new Vector3(2*nextLane(),0,-(i+1)*8);
    return {pos,zone:new Box3().setFromCenterAndSize(pos,new Vector3(1.2,1.2,.6))};
  });
  const driver=new Vector3(),hitbox=new Box3();
  const run={driver,gates,lane:0,step:0,score:0,times:[],done:false};
  run.tick=input=>{
    if(run.done)return;
    run.step++;
    run.lane=Math.min(1,Math.max(-1,run.lane+Math.sign(input)));
    driver.x+=Math.min(.2,Math.max(-.2,2*run.lane-driver.x));
    driver.z=-run.step/10;
    hitbox.setFromCenterAndSize(driver,size);
    for(const gate of gates)if(!gate.taken&&hitbox.intersectsBox(gate.zone)){
      gate.taken=true;run.score++;run.times.push(run.step);
    }
    run.done=run.step>=510;
  };
  return run;
}
