import {call} from './game';
export async function starterFor(engine:string){
  switch(engine){
    case 'Unreal': return {name:'UltraGameSettings.h',source:(await import('./gameDefaultsUnreal')).unrealSettingsSource};
    case 'Unity': case 'Unity Web': return {name:'UltraGameSettings.cs',source:(await import('./gameDefaultsUnity')).unitySettingsSource};
    case 'three.js': case 'Browser': return {name:'UltraGameSettings.js',source:(await import('./gameDefaultsWeb')).webSettingsSource};
  }
}
// Keep the editable reference out of engine import paths. The approved UI worker
// adapts it to the game, respecting existing menus, inputs and scope.
export async function stageStarter(projectId:number,engine:string,plan:number){
  const starter=await starterFor(engine);
  if(!starter)return;
  const relPath='StudioInputs/Settings/plan-'+plan+'-'+starter.name+'.txt';
  await call('write_project_file',{projectId,relPath,contents:starter.source,overwrite:false});
  return relPath;
}
