import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listIdeas,moveIdea} from '../ui/src/gameIdeas.ts';
import {chatDetails,conversation,currentConcept,fillDetails,getDetails,planBrief,retainedDetails,saveDetails} from '../ui/src/design.ts';

function withStorage(t,values){
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  t.after(()=>{
    if(original)Object.defineProperty(globalThis,'localStorage',original);
    else delete globalThis.localStorage;
  });
  const storage=Object.assign(Object.create({
    getItem(key){return this[key]??null},
    setItem(key,value){this[key]=String(value)},
    removeItem(key){delete this[key]},
  }),values);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,writable:true,value:storage});
  return storage;
}

test('the sidebar restores untitled chats, incomplete designs and drafts while ignoring empty chats and saved projects',t=>{
  withStorage(t,{
    'director-0':JSON.stringify({lines:[{who:'you',text:'A cozy\nlighthouse'}]}),
    'director--1':JSON.stringify({lines:[],provider:'test'}),
    'director--2':'{',
    'director-draft--2':'Unsent pitch',
    'design--3':JSON.stringify({title:'Fog',pitch:'Lost at sea'}),
    'direction--4':'Sunset',
    'interview--5':'{}',
    'design-4':JSON.stringify({title:'Existing project'}),
  });
  assert.deepEqual(listIdeas([-6,4]),[
    {id:-6,label:'Untitled idea'},{id:-5,label:'Untitled idea'},
    {id:-4,label:'Sunset'},{id:-3,label:'Fog'},
    {id:-2,label:'Unsent pitch'},{id:0,label:'A cozy lighthouse'},
  ]);
});

test('saving an idea moves only its own conversation, draft, design and settings',t=>{
  const data=withStorage(t,{'director-draft-0':'Legacy draft','design--7':'{}','director-draft--7':'Next move',
    'director--7':'{"lines":[]}','routing--7':'{}','director-draft--8':'Another idea'});
  moveIdea(-7,13);
  assert.deepEqual({...data},{'director-draft-0':'Legacy draft','design-13':'{}','director-draft-13':'Next move',
    'director-13':'{"lines":[]}','routing-13':'{}','director-draft--8':'Another idea'});
  moveIdea(0,14);
  assert.equal(data['director-draft-14'],'Legacy draft');
  assert.deepEqual(listIdeas(),[{id:-8,label:'Another idea'}]);
  assert.throws(()=>moveIdea(13,15));
  assert.throws(()=>moveIdea(-8,0));
});

test('an unsuccessful save leaves the full idea available',t=>{
  const data=withStorage(t,{'director--4':'{"lines":[]}','director-draft--4':'Ship game'});
  data.setItem=function(key,value){
    if(key==='director-draft-8')throw Error('Storage full');
    this[key]=value;
  };
  assert.throws(()=>moveIdea(-4,8),/Storage full/);
  assert.equal(data['director--4'],'{"lines":[]}');
  assert.equal(data['director-draft--4'],'Ship game');
});

test('brainstorming cannot adopt a pitch, and an untitled description is not a name',()=>{
  const pitch='I want a beautiful action game in Unreal Engine 5.9, help me come up with ideas';
  const proposal={title:'GRAVEN (working concept)',genre:'Fantasy',loop:'Switch gravity'};
  for(const designing of [true,false])assert.equal(chatDetails(pitch,proposal,designing),undefined);
  assert.deepEqual(chatDetails('I want a wave survival game',{title:'Wave Survival',loop:'Survive the next wave'},true),
    {loop:'Survive the next wave'});
  assert.equal(chatDetails('Call it Sundown.',{title:'Sundown'},true).title,'Sundown');
  assert.equal(chatDetails('Don’t call it Sundown.',{title:'Sundown'},true),undefined);
  const prompt=conversation(pitch,{},'Unreal',[],'Demo',undefined,false,{sketch:true});
  assert.match(prompt,/compact possibilities/);
  assert.match(prompt,/at most one relevant question/);
  assert.match(prompt,/Omit the details block/);
});

test('a pivot clears old automatic details but preserves user edits, the chat and the new build brief',t=>{
  const data=withStorage(t,{});
  fillDetails(-40,{title:'GRAVEN',pitch:'Cathedral ruins',genre:'Fantasy',art:'Gothic'});
  saveDetails(-40,{...getDetails(-40),art:'Flowing cloth',platform:'PC'});
  const user={who:'you',newConcept:true,text:'Actually I want a game about protecting a garden.'};
  const lines=[{who:'you',text:'I like action games.'},{who:'director',text:'Try GRAVEN.'},user,
    {who:'director',text:'What happens after the last wave?'}];
  const details=retainedDetails(-40,getDetails(-40));
  assert.equal(getDetails(-40).title,'GRAVEN','a cancelled turn can still keep the old design');
  const live=conversation(user.text,details,'Unreal',lines.slice(0,2),'Demo',undefined,false,{sketch:true,newConcept:true});
  assert.match(live,/changed direction/);
  assert.doesNotMatch(live,/GRAVEN|Cathedral ruins/);
  fillDetails(-40,{loop:'Protect a garden',art:'Sci-fi'},undefined,true);
  assert.deepEqual(getDetails(-40),{notes:'',loop:'Protect a garden',art:'Flowing cloth',platform:'PC'});
  data['director--40']=JSON.stringify({lines});
  assert.deepEqual(listIdeas(),[{id:-40,label:user.text}]);
  assert.deepEqual(currentConcept(lines),lines.slice(2));
  moveIdea(-40,20);
  const saved=JSON.parse(data['director-20']).lines;
  assert.equal(saved.length,4);
  for(const prompt of [conversation('What next?',getDetails(20),'Unreal',saved,'Garden'),planBrief(saved,'Build it')]){
    assert.doesNotMatch(prompt,/GRAVEN|Cathedral ruins/);
    assert.match(prompt,/protecting a garden/);
  }
});
