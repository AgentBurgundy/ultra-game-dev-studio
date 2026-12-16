import type {Draft} from './game';

export const policies={auto:'Automatic',headless:'Headless only',manual:'Manual'};
export type Policy=keyof typeof policies;
export function managedEngine(engine:string){
  if(engine==='Unity Web')return 'Unity';
  if(engine==='Unreal'||engine==='Unity'||engine==='Roblox')return engine;
}

export function allowsCheck(check:string,mode:Policy|undefined){
  // Hold interactive checks until the project's saved policy is known.
  if(check==='Unity PlayMode')return mode!==undefined;
  if(check==='Roblox Studio smoke')return mode==='auto'||mode==='manual';
  return true;
}

export function editorBlockReason(info:{verified:boolean;browser:boolean;playing:boolean|null}){
  if(info.browser)return 'Project browser open. Load this game and check again.';
  if(info.verified!==true||info.browser!==false)return 'Project folder could not be verified. Live access is blocked.';
  if(info.playing===true)return 'Stop Play in Editor and check again to allow live edits.';
  if(info.playing!==false)return 'Unreal could not confirm that Play in Editor is stopped. Live access is blocked.';
}

export const nativeBuild='Build and package this Unreal project for the current desktop platform. Preserve the existing levels. Use the matching engine, run Project automation, verify the cooked package and capture a screenshot of the actual playable level. Report the build path and anything untested. Keep the build local.';

export const visualQA:Draft={
  role:'review',engine:'Unreal',scope:'',
  goal:'Visual QA for the default gameplay map. Inspect the offscreen startup screenshot for framing, lighting and missing assets. Cite the capture path. This frame excludes the HUD and cannot verify gameplay, inputs or the packaged build. Report those separately. Leave project files unchanged.'
};
