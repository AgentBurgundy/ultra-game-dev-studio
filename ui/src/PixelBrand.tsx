// Hand-lettered seven-pixel capitals. The release artwork uses the same paths.
const letters:Record<string,number[]>={
  U:[99,99,99,99,99,99,62], L:[48,48,48,48,48,48,63],
  T:[63,12,12,12,12,12,12], R:[126,99,99,126,108,102,99],
  A:[28,54,99,99,127,99,99], S:[31,48,48,30,3,3,62],
  D:[124,102,99,99,99,102,124], I:[15,6,6,6,6,6,15],
  O:[62,99,99,99,99,99,62]
};
function type(word:string){
  let width=0,d='';
  for(const letter of word){
    const rows=letters[letter];
    const n=Math.max(...rows).toString(2).length;
    rows.forEach((row,y)=>{for(let x=0;x<n;x++)if(row&(1<<(n-x-1)))d+='M'+(x+width)+' '+y+'h1v1h-1z'});
    width+=n+1;
  }
  return {d,width:width-1};
}
const ultra=type('ULTRA'),studio=type('STUDIO');
export function Wordmark({stack=false}:{stack?:boolean}){
  const end=ultra.width+5;
  return <svg className="pixel-type" aria-hidden="true" viewBox={stack?'0 0 '+studio.width+' 19':'0 0 '+(end+studio.width)+' 8'} shapeRendering="crispEdges">
    <g transform={stack?'scale('+studio.width/ultra.width+' 1.11)':undefined}>
      <path fill="#8560c0" d={ultra.d} transform="translate(0 1)"/><path d={ultra.d} fill="#fff5ff"/>
    </g>
    <g transform={stack?'translate(0 11)':'translate('+end+' 0)'}>
      <path fill="#6146bf" d={studio.d} transform="translate(0 1)"/><path d={studio.d} fill="#c0a1ff"/>
    </g>
  </svg>
}
export function Mark(){
  return <svg className="studio-mark" viewBox="0 0 36 32" width="34" height="32" aria-hidden="true" shapeRendering="crispEdges">
    <path fill="#c1acff" d="M2 3h8v18h5v7H7v-4H2zM14 3h8v17h-8z"/>
    <path fill="#8871ff" d="M26 3h8v21h-5v4H15v-7h11z"/><path className="mark-light" fill="#66e4d1" d="M26 3h8v7h-8z"/>
  </svg>
}

// Two-tone 16px menu glyphs. Keep text names alongside the art for keyboard and screen reader users.
const sprites:Record<string,[string,string,string]>={
  teams:['#77dbed','M5 2h6v2h2v3h2v6H1V7h2V5h2z','M5 6h2v3H5zm4 0h2v3H9zm-3 4h4v1H6z'],
  lab:['#7fe5ce','M1 2h6v2H6v7h1v2H6v1H2v-1H1v-2h1V4H1zM9 2h6v2h-1v7h1v2h-1v1h-4v-1H9v-2h1V4H9z','M3 4h2v4H3zm8 0h2v2h-2zM3 10h1v1H3zm9 1h1v1h-1z'],
  pieces:['#80d9ff','M2 2h4v1h1v4H2zM9 1h4v1h1v5H9zM1 9h6v5H1zM9 9h5v5H9z','M2 2h4v1H2zm7-1h4v1H9zM1 9h6v1H1zm8 0h5v1H9z'],
  post:['#79e4d3','M1 3h13v1H1zM1 7h13v1H1zm0 4h13v1H1z','M4 2h3v3H4zm5 4h3v3H9zm-6 4h3v3H3z'],
  director:['#bf9aff','M1 7h2V5h2V3h2V1h4v3H9v2h2v1h3v2H1zM4 10h8v4H4z','M5 10h2v2H5zm4 0h2v2H9zM3 7h9v1H3z'],
  deck:['#ff9fc6','M2 4h12v10H2zM5 2h6v2H5z','M3 6h10v2H3zm4 0h2v4H7z'],
  map:['#6de4c9','M1 4h2V3h3v1h4V3h3V2h2v10h-2v1h-3v1H6v-1H3v1H1z','M5 3h1v10H5zm5 1h1v9h-1zM7 7h2v2H7z'],
  verify:['#93baff','M1 6h1V4h12v2h1v7h-3v-2H4v2H1z','M4 6h1v4H4zM3 7h3v2H3zm7 1h2v2h-2zm2-2h2v2h-2z'],
  chat:['#efacfa','M1 3h11v7H6v2H4v2H3v-4H1zM13 6h2v7H8v-2h5z','M3 6h1v1H3zm3 0h1v1H6zm3 0h1v1H9z'],
  prompts:['#ffbe82','M2 2h11v9h-1v2h2v1H2z','M4 2h1v9H4zM7 4h4v2H7zM4 12h8v1H4z'],
  files:['#ffd18a','M1 3h6v2h8v8H1z','M2 6h12v1H2z'],
  '3d':['#91dbff','M1 5h2V4h2V3h2V2h2v1h2v1h2v1h2v7h-3v1h-2v1H6v-1H4v-1H1z','M2 5h3v1h2v1h2V6h2V5h3v1h-3v1H9v7H7V7H5V6H2z'],
  rig:['#ffa6bf','M3 2h4v4H3zM10 10h4v4h-4zM5 5h2v2h2v2h2v2H8V9H6V7H5z','M2 9h3v3H2zM10 3h2v2h-2z'],
  sprite:['#ffc687','M2 2h12v12H2z','M3 3h4v4H3zm6 0h4v4H9zM3 9h4v4H3zm6 0h4v4H9z'],
  shader:['#a196ff','M5 1h6v2h-1v4h1v2h2v2h1v3H2v-3h1V9h2V7h1V3H5z','M7 3h2v5H7zM6 9h4v1H6zm-2 2h2v1H4z'],
  code:['#71dac7','M1 3h14v10H1z','M3 5h2v1h1v1h1v2H6v1H5v1H3V9h2V7H3zm5 5h5v1H8z'],
  wand:['#ffaece','M2 12h2v-2h2V8h2V6h2v3H8v2H6v2H4v2H2zM11 1h2v2h2v2h-2v2h-2V5H9V3h2z','M3 3h1v4H3zM2 4h3v2H2zm8 7h2v2h-2z'],
  loop:['#6ef3d6','M2 4h2V2h7V0l4 4-4 4V5H5v2H2zm12 8h-2v2H5v2l-4-4 4-4v3h6V9h3z','M7 7h2v2H7z'],
  dice:['#ffca80','M3 2h10v1h1v10h-1v1H3v-1H2V3h1z','M4 4h2v2H4zm6 0h2v2h-2zM7 7h2v2H7zm-3 3h2v2H4zm6 0h2v2h-2z'],
  details:['#bd9bff','M3 3h10v11H3z','M6 1h4v3H6zM5 6h6v1H5zm0 3h6v1H5zm0 2h4v1H5z']
};
export function Glyph({name,size=18}:{name:string;size?:number}){
  const [tone,base,detail]=sprites[name]??sprites.files;
  return <svg aria-hidden="true" className="pixel-glyph" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges">
    <path d={base} fill={tone}/><path d={detail} fill={name==='director'||name==='wand'||name==='loop'?'#fff0cb':'#30224b'}/>
  </svg>
}
