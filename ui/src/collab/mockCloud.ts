// Browser preview only. Both demo projects share the same repository namespace,
// so switching projects or opening a second tab exercises real revision checks.
const login='studio-demo';
const origin=login+'/cloudhop';
const review=login+'/review';
const repos=[
  {name:origin,private:true},
  {name:login+'/game-jam',private:true},
  {name:review,private:true},
  {name:login+'/showcase',private:false},
];
const key=(repo:string)=>'preview:team:'+repo;
const sample={version:1,id:'d3f92c6b-e7c7-4662-a765-6b80fcb7a76e',name:'Review project',
  engine:'three.js',brief:null,templates:[],tasks:[],events:[]};
const revision=(n:number)=>n.toString(16).padStart(40,'0');

function read(repo:string){
  const entry=repos.find(r=>r.name.toLowerCase()===repo.toLowerCase());
  if(!entry)throw Error('Choose a repository from the browser preview list.');
  if(!entry.private)throw Error('Cloud & Teams requires a private GitHub repository.');
  const status={repo:entry.name,login,writable:entry.name!==review};
  if(!status.writable)return {...status,revision:revision(1),data:JSON.stringify(sample)};
  const raw=localStorage.getItem(key(entry.name));
  if(raw===null)return {...status,revision:null,data:null};
  const saved=JSON.parse(raw);
  if(!Number.isSafeInteger(saved?.generation)||saved.generation<1||typeof saved.data!=='string')
    throw Error('The preview team board could not be read.');
  return {...status,revision:revision(saved.generation),data:saved.data as string};
}

type Write={repo:string;login:string;expected:string|null;data:string};
function publish(args:Write){
  const current=read(args.repo);
  if(!current.writable||current.login!==args.login)throw Error('This account cannot update the team board.');
  if(current.revision!==args.expected)throw Error('Team changed on GitHub. Refresh before saving.');
  if(typeof args.data!=='string'||new TextEncoder().encode(args.data).length>384*1024)
    throw Error('The team board must fit within 384 KiB.');
  const board=JSON.parse(args.data);
  if(board?.version!==1||typeof board.id!=='string'||typeof board.name!=='string'||
      (current.data!==null&&board.id!==JSON.parse(current.data).id))
    throw Error('Invalid team board or project identity.');
  const generation=current.revision===null?1:parseInt(current.revision,16)+1;
  localStorage.setItem(key(current.repo),JSON.stringify({generation,data:args.data}));
  return {...current,revision:revision(generation),data:args.data};
}

export const mockCloud={
  github_status:({projectId}:{projectId?:number})=>({
    disabled:false,installed:true,git:true,login,root:projectId===1?'linked':projectId?'git':'none',
    origin:projectId===1?origin:null,
  }),
  github_repos:()=>structuredClone(repos),
  cloud_team_revision:()=>({head:'a'.repeat(40),missing:[]}),
  cloud_team_read:({repo}:{repo:string})=>read(repo),
  cloud_team_write:(args:Write)=>{
    const locks=globalThis.navigator?.locks;
    return locks?locks.request(key(args.repo.toLowerCase()),()=>publish(args)):publish(args);
  },
};

export const mockTeamPlan=JSON.stringify({suggestions:[
  {id:'move',title:'Add landing recovery',goal:'Give the player a short recovery after a heavy landing.',
    role:'code',scope:'src/game',acceptance:'Confirm recovery scales with the drop from two different heights.',depends:[]},
  {id:'hud',title:'Show the landing window',goal:'Light the jump indicator when the player can jump again.',
    role:'interface',scope:'src/ui',acceptance:'Compare the indicator with the first accepted jump input.',depends:[]},
  {id:'test',title:'Check landing recovery',goal:'Play both jumps and compare the timing with the indicator, then retry.',
    role:'review',scope:'',acceptance:'Record the observed recovery timings on a fresh run.',depends:['move','hud']},
]});
