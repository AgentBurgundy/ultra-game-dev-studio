// Optional adapter for a trusted game's fixed simulation step. No event
// listeners, file writes or network. Feed semantic actions, never raw input.
export function createRecorder({build,route,checkpoint,seed,hz,allowedActions,settings=[]}){
  const id=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_:.+-]{0,63}$/.test(v);
  if(![build,route,checkpoint].every(id)||!Number.isInteger(hz)||hz<1||hz>240||
    !Number.isInteger(seed)||seed<0||seed>4294967295||!Array.isArray(allowedActions)||!allowedActions.every(id)){
    throw Error('Invalid playtest header.');
  }
  const allowed=new Set(allowedActions);
  if(!Array.isArray(settings)||settings.length>20)throw Error('Invalid settings.');
  const keys=new Set();
  const declared=settings.map(({key,unit,min,max,step,value})=>{
    const index=(value-min)/step;
    if(!id(key)||keys.has(key)||!id(unit)||![min,max,step,value].every(Number.isFinite)||
      min< -1e6||max>1e6||step<0.0001||step>max-min||value<min||value>max||
      Math.abs(index-Math.round(index))>=1e-6)throw Error('Invalid setting.');
    keys.add(key);
    return {key,unit,min,max,step,value};
  });
  const states=[],actions=[],signals=[];
  const tickLimit=10*hz;
  return {
    tick(stateId,performed=[]){
      if(states.length>=tickLimit)return false;
      if(!id(stateId)||!Array.isArray(performed)||performed.some(name=>!allowed.has(name))||actions.length+performed.length>1000){
        throw Error('Supply a state ID and declared game actions.');
      }
      for(const action of performed)actions.push({tick:states.length,action});
      states.push(stateId);
      return true;
    },
    signal(lane,cue,tick,shown){
      if(!['input','pose','audio','camera'].includes(lane)||!id(cue)||
        ![tick,shown].every(t=>Number.isInteger(t)&&t>=0&&t<states.length)||signals.length>=2400){
        throw Error('Signal must reference recorded ticks.');
      }
      signals.push({lane,cue,tick,shown});
    },
    json(){
      if(!states.length)throw Error('No ticks recorded.');
      return JSON.stringify({version:1,build,route,checkpoint,seed,hz,actions,states,signals,settings:declared});
    }
  };
}

// Decode only permitted semantic inputs for the exact route. The game must
// explicitly reset its checkpoint and feed each step into its own bindings.
export function replayInputs(text,{route,checkpoint,seed,hz,allowedActions}){
  if(typeof text!=='string'||text.length>2097152)throw Error('Recording exceeds limit.');
  const t=JSON.parse(text);
  if(t?.version!==1||t.route!==route||t.checkpoint!==checkpoint||t.seed!==seed||t.hz!==hz||
    !Array.isArray(t.actions)||t.actions.length>1000||!Array.isArray(t.states)||!t.states.length||
    !Number.isInteger(hz)||hz<1||hz>240||t.states.length>10*hz)throw Error('Incompatible replay.');
  const result=t.states.map(()=>[]);
  const allowed=new Set(allowedActions);
  let last=-1;
  for(const row of t.actions){
    if(!Number.isInteger(row?.tick)||!result[row.tick]||row.tick<last||!allowed.has(row.action))throw Error('Unexpected replay input.');
    last=row.tick;
    result[row.tick].push(row.action);
  }
  return result;
}

// Opt in by providing a synchronous reset and a deterministic fixed step.
// Only the game's own callbacks execute. Stop at the first different state.
export function replayGame(text,route,{reset,step}){
  const inputs=replayInputs(text,route);
  const expected=JSON.parse(text).states;
  if(!expected.every(s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_:.+-]{0,63}$/.test(s)))
    throw Error('Invalid recorded states.');
  reset({seed:route.seed,checkpoint:route.checkpoint});
  for(let tick=0;tick<inputs.length;tick++){
    const actual=step(inputs[tick],tick);
    if(actual!==expected[tick])return {tick,expected:expected[tick],actual};
  }
  return {ticks:inputs.length,outcome:expected[inputs.length-1]};
}
