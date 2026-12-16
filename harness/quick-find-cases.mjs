import test from 'node:test';
import assert from 'node:assert/strict';
import {findDestinations,hitKey,results,workRecords,pageSize,checkKey} from '../ui/src/searchIndex.ts';

const projects=[{id:7,name:'Castle',path:'F:\\Games\\Castle'},{id:8,name:'Castle Echo',path:'F:\\Games\\Echo'}];
const file=(path,kind='Script')=>({path,kind});
const game={entries:[
  file('Assets/Player/Items.cs'),file('Assets/Player/PlayerController.cs'),file('Assets/Player.cs'),
  file('Assets/Stronghold/ThirdPersonCamera.cs'),file('Art/Player.png','Image'),file('Art/Sunset-Ridge.png','Image'),
]};

test('Quick Find ranks a base filename over prefixes and folders and understands local paths',()=>{
  const top=q=>results(q,7,projects,game)[0]?.file;
  assert.equal(top('player'),'Assets/Player.cs');
  assert.equal(top('player controller'),'Assets/Player/PlayerController.cs');
  assert.equal(top('f:\\games\\castle\\Art\\Player.png'),'Art/Player.png');
  assert.equal(top('.\\Art\\sunset ridge'),'Art/Sunset-Ridge.png');
  assert.equal(top('tpc'),'Assets/Stronghold/ThirdPersonCamera.cs');
  assert.equal(top('script Player/it'),'Assets/Player/Items.cs');
  assert.equal(top('player image'),'Art/Player.png');
  assert.equal(top('F:\\Games\\Echo\\Art\\Player.png'),undefined);
});

test('Quick Find scopes filter before paging and keep the last result reachable',()=>{
  const many={entries:Array.from({length:70},(_,i)=>file('Art/Chunk'+i+'.glb','GLB'))};
  const find=(q,scope)=>findDestinations(q,7,projects,many,scope);
  assert.equal(find('','files').total,70);
  const {hits}=find('','files');
  assert.equal(hits.length,70);
  assert.equal(hits.slice(pageSize,2*pageSize)[49-pageSize].file,'Art/Chunk49.glb');
  assert.equal(hits.at(-1).file,'Art/Chunk69.glb');
  assert.equal(find('Chunk69','files').hits[0].file,'Art/Chunk69.glb');
  assert.deepEqual(find('castle','projects').hits.map(h=>h.project),[8]);
  assert.equal(find('GLB','pages').total,0);
  assert.equal(find('director','pages').hits[0].page,'director');
  assert.equal(findDestinations('',null,projects,many,'files').total,0);
});

test('Quick Find reaches Autopilot and grouped pages with or without a project',()=>{
  for(const project of [null,7]){
    const top=q=>findDestinations(q,project,projects,project?game:undefined,'pages').hits[0]?.page;
    for(const q of ['autopilot','three.js','Ollama'])assert.equal(top(q),'autopilot');
    assert.equal(top('game map'),'map');
    assert.equal(top('test lab'),'lab');
    assert.equal(top('shader lab'),'shader');
  }
});

test('Work search resolves a task, piece or failing run only in the active game',()=>{
  const job=(id,p,goal)=>({id,spec:{project_id:p,role:'code',goal},status:'failed',activity:'',reply:'Missing landing sound'});
  const check={check:'Web',at:20,revision:'abcdef',seed:2,ms:6,status:'Failed',detail:'landing cue missing'};
  const records={project:7,jobs:[job(1420,7,'Draft'),job(142,7,'Player'),job(25,8,'Hidden dragon')],
    checks:[check],pieces:[{id:'part1',kind:'Shader',title:'Fade to gray'}]};
  const work=workRecords(7,records);
  const find=(q,p=7)=>findDestinations(q,p,projects,game,'all',[],work).hits[0]?.record;
  assert.equal(find('#142'),'task:142');
  assert.equal(find('landing cue'),'check:'+checkKey(check));
  assert.equal(find('landing sound'),'task:1420');
  assert.equal(find('fade to gray'),'piece:part1');
  assert.equal(find('hidden dragon'),undefined);
  assert.equal(find('landing cue',8),undefined);
  assert.deepEqual(workRecords(8,records),[]);
});

test('Quick Find resolves recent keys against current destinations and keeps exact results first',()=>{
  const recent=[hitKey(results('Items.cs',7,projects,game)[0],7),hitKey(results('rig',7,projects,game)[0],7)];
  const lookup=(project,index,q='')=>findDestinations(q,project,projects,index,'all',recent).hits;
  assert.equal(lookup(7,game)[0].file,'Assets/Player/Items.cs');
  assert.equal(lookup(7,game,'player')[0].file,'Assets/Player.cs');
  assert.equal(lookup(7,game).filter(h=>h.page==='rig').length,1);
  assert.equal(lookup(7,{entries:[]})[0].page,'rig');
  assert.equal(lookup(8,game).some(h=>h.file),false);
  assert.equal(lookup(null,game).some(h=>h.file),false);
});
