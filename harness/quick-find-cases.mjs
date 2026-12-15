import test from 'node:test';
import assert from 'node:assert/strict';
import {findDestinations,hitKey,results} from '../ui/src/searchIndex.ts';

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

test('Quick Find scopes filter before the result limit and report the true match count',()=>{
  const many={entries:Array.from({length:70},(_,i)=>file('Art/Chunk'+i+'.glb','GLB'))};
  const find=(q,scope)=>findDestinations(q,7,projects,many,scope);
  assert.equal(find('','files').total,70);
  assert.equal(find('','files').hits.length,32);
  assert.equal(find('Chunk69','files').hits[0].file,'Art/Chunk69.glb');
  assert.deepEqual(find('castle','projects').hits.map(h=>h.project),[8]);
  assert.equal(find('GLB','pages').total,0);
  assert.equal(find('director','pages').hits[0].page,'director');
  assert.equal(findDestinations('',null,projects,many,'files').total,0);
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
