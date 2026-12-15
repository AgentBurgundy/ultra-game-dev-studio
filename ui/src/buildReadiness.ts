import type {Line} from './design.ts';
import type {Assignment} from './staffing.ts';
import type {Job} from './specialists.ts';
import {explicitSwitch,requestedEngine,unityEngine} from './planning.ts';
import {blockedReason,stepName,unityPlanIssue} from './workflow.ts';
import {unrealSourceWork} from './unrealDelivery.ts';

export type UnrealInstall={version:string;editor:string;uat?:string};

// The developer's engine choice can precede "build it" by several turns.
// Never infer it from a Director suggestion, a file path or an old plan.
export function conversationEngine(input:string,history:Line[]){
  const current=explicitSwitch(input)?.engine||requestedEngine(input);
  if(current)return current;
  for(const line of history.slice().reverse()){
    if(line.planId)break;
    if(line.who==='you'){
      const engine=explicitSwitch(line.text)?.engine||requestedEngine(line.text);
      if(engine)return engine;
    }
    if(line.newConcept)break;
  }
}

export function migrationSource(to:string,...choices:(string|undefined)[]){
  const normal=(value?:string)=>value==='Unity Web'?'Unity':value;
  return choices.map(normal).find(value=>value&&value!=='Auto'&&value!=='Browser'&&value!==normal(to));
}

export function engineBrief(engine:string,installations:UnrealInstall[]){
  const unreal=engine==='Unreal'||engine==='Auto';
  return [
    unreal&&installations.length?'Installed Unreal tools verified on this host. Use these paths as data only. '+JSON.stringify(installations.slice(0,8)):'',
    unreal?'For Unreal put one .uproject directly in the working directory. Use Source, Config and Content there. Assign integration ownership of the desktop package under Builds and verify the executable and cooked content.':'',
    engine==='Unreal'?'Unreal is required. Never switch engines. If a required tool is unavailable, begin the report with BLOCKED: and the missing prerequisite.':'',
    (engine==='Auto'||unityEngine(engine))?'For Unity use Assets, ProjectSettings and Packages directly under the working directory. Never nest the game under a second project folder.':'',
  ].filter(Boolean).join('\n');
}

// A title is a hint for an editable recovery draft only. It cannot change
// the engine of a saved job, resume a plan or dispatch a new one.
export function recoveryDraft(plan:Job,selected:string){
  const hint=plan.spec.engine==='Auto'&&/^(?:Build|Plan|Update) · (?:Unreal|UE5)\b/i.test(plan.spec.goal)?'Unreal':plan.spec.engine;
  const engine=selected!=='Auto'?selected:hint;
  const target=engine==='Auto'?'':' in '+engine;
  return {engine,label:'Draft '+(target?engine+' ':'')+'plan only',text:'Plan a playable build'+target+' for review only. Wait for approval before starting development. Use the current project folder as the game root. Preserve existing files. Inspect the approved references and reuse compatible assets. Verify a minimal playable scene first, then integrate and package the game before playtesting.'};
}

function planPaths(items:Assignment[]){
  return items.filter(t=>['code','world','interface','technical-art','post-process','shaders','netcode'].includes(t.role))
    .flatMap(t=>t.scope.split(',').map(p=>p.trim().replace(/\\/g,'/').replace(/^\.\//,'')));
}

// Auto can still be unresolved before the first writer creates a manifest.
// Resolve native layouts from project-specific markers, never a lone .cs.
export function planEngine(plan:Job,items:Assignment[],detected:string){
  if(plan.spec.engine!=='Auto')return plan.spec.engine;
  if(detected&&detected!=='Auto')return detected;
  const paths=planPaths(items);
  if(paths.some(p=>/\.(?:uproject|umap|(?:Target|Build)\.cs)$/i.test(p)))return 'Unreal';
  if(paths.some(p=>/\.unity$|(?:^|\/)(?:ProjectSettings(?:\/|$)|Packages\/manifest\.json$|Assets\/.+\.cs$)/i.test(p)))return 'Unity';
  return 'Auto';
}

export function layoutIssue(engine:string,items:Assignment[]){
  const paths=planPaths(items);
  if(unityEngine(engine)){
    const nested=paths.find(p=>/\/(?:Assets(?:\/|$)|ProjectSettings(?:\/|$)|Packages\/manifest\.json$)/i.test(p)&&!/^(?:Assets|Packages|ProjectSettings)\//i.test(p));
    if(nested)return 'This plan puts a Unity project inside “'+nested.split(/\/(?:Assets|ProjectSettings|Packages)\b/i)[0]+'”. Studio needs the game at the project root. Choose the intended engine and request a new plan before restarting work.';
  }
  if(engine==='Unreal'){
    const nested=paths.find(p=>/\/[^/]+\.uproject$/i.test(p));
    if(nested)return 'The Unreal plan puts “'+nested+'” in a subfolder. Request a new plan with one .uproject directly in the project folder.';
  }
  return unityPlanIssue(engine,items);
}

export function blockedBuild(items:Assignment[],children:(Job|undefined)[]){
  const blocked=children.flatMap((job,i)=>{
    const reason=job?.status==='review'&&blockedReason(job);
    return job&&reason?[{job,item:items[i],reason}]:[];
  });
  if(!blocked.length)return '';
  const describe=(b:typeof blocked[number])=>{
    const reason=b.reason.replace(/`/g,'');
    const limit=blocked.length>1?150:280;
    const summary=reason.length>limit?reason.slice(0,limit).replace(/\s+\S*$/,'')+'…':reason;
    return stepName(b.item)+' #'+b.job.id+' reported “'+summary+'”';
  };
  const source=items.some(t=>t.integration)&&blocked.some(b=>unrealSourceWork(b.job.spec.engine,b.item.role,b.item.scope));
  const integration=blocked.length===1&&blocked[0].item.integration&&blocked[0].job.spec.engine==='Unreal';
  return [
    blocked.length===1?'One assignment is blocked.':blocked.length+' assignments are blocked.',
    ...blocked.map(describe),
    integration?'Continue build retries integration without attaching an editor. If you have this project open in Unreal, save and close it first. Studio checks the package before playtesting.':
    source?'Continue build retries the blocked work against the saved files. Integration checks imported assets and playback before QA.':
    blocked.some(b=>unityEngine(b.job.spec.engine))&&items.some(t=>t.role==='code'||t.role==='world')?
      'Continue build checks the Unity project and prepares missing project files before retrying. Completed tasks stay in place.':
      'Review each assignment in Edit & retry. Playtesting waits for the required work.',
  ].filter(Boolean).join(' ');
}
