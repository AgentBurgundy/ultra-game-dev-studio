// Display-referred color grades. Keep scene and comparison controls out of the
// portable settings so a look can be used on a different game or machine.
export const sections = [
  {id:'grade', title:'Color grading', sliders:[
    ['exposure','Exposure',-2,2,.05],
    ['contrast','Contrast',-100,100,1],
    ['saturation','Saturation',-100,100,1],
    ['temperature','Temperature',-100,100,1],
    ['shadows','Shadows',-100,100,1],
    ['highlights','Highlights',-100,100,1],
  ]},
  {id:'bloom', title:'Bloom', sliders:[
    ['intensity','Intensity',0,100,1],
    ['threshold','Threshold',0,100,1],
    ['radius','Radius',0,100,1],
  ]},
  {id:'lens', title:'Lens', sliders:[
    ['vignette','Vignette',0,100,1],
    ['aberration','Chromatic aberration',0,100,1],
    ['grain','Film grain',0,100,1],
  ]},
] as const;

export type Group = typeof sections[number]['id'];
export type Slider = typeof sections[number]['sliders'][number][0];
type Values = Record<Slider | 'mix',number> & Record<Group, boolean>;
const neutral:Values = {
  mix:100,grade:true,exposure:0,contrast:0,saturation:0,temperature:0,shadows:0,highlights:0,
  bloom:true,intensity:0,threshold:72,radius:40,lens:true,vignette:0,aberration:0,grain:0,
};

function look(id:string, name:string, overrides:Partial<Values>){
  return {id,name,values:{...neutral,...overrides}};
}
export const looks = [
  look('neon','Afterglow',{exposure:.1,contrast:14,saturation:22,temperature:-8,shadows:14,highlights:-12,
    intensity:42,threshold:67,radius:54,vignette:28,aberration:12,grain:6}),
  look('amber','Amber hour',{exposure:.35,contrast:8,saturation:10,temperature:68,shadows:20,highlights:-15,
    intensity:36,threshold:58,radius:72,vignette:38,grain:14}),
  look('ice','Polar night',{exposure:-.4,contrast:22,saturation:-28,temperature:-92,shadows:14,highlights:5,
    intensity:30,threshold:66,radius:35,vignette:40,grain:5}),
  look('film','Faded film',{exposure:.2,contrast:-8,saturation:-32,temperature:22,shadows:45,highlights:-18,
    intensity:18,threshold:80,radius:70,vignette:24,grain:38}),
  look('silver','Noir',{exposure:-.1,contrast:46,saturation:-100,shadows:10,highlights:20,
    intensity:22,threshold:68,radius:32,vignette:56,grain:30}),
  look('clean','Original',{}),
];
export type Look = typeof looks[number];

export function serializePost(look:Look):string{
  const {name,id,values:v}=look;
  const effects=Object.fromEntries(sections.map(({id,sliders})=>
    [id, {enabled:v[id], ...Object.fromEntries(sliders.map(([key])=>[key,v[key]]))}]));
  return JSON.stringify({
    format:'ultra-post-processing', version:1, name:name.trim(), preset:id, mix:v.mix,
    units:'Exposure in EV. All other values in percent. Negative temperature cools the image.',
    pipeline:'Sample radial color separation. Add highlight bloom. Apply exposure, tonal balance, temperature, contrast and saturation. Finish with vignette and grain. Blend the result with the original using mix.',
    effects,
  }, null, 2);
}

export function parsePost(text:string):Look|undefined{
  try{
    const data=JSON.parse(text);
    if(data?.format!=='ultra-post-processing'||data.version!==1||typeof data.name!=='string'||
       !Number.isFinite(data.mix)||data.mix<0||data.mix>100)return;
    const preset=looks.find(l=>l.id===data.preset);
    if(!preset)return;
    const values={...neutral,mix:data.mix};
    for(const section of sections){
      const effect=data.effects?.[section.id];
      if(typeof effect?.enabled!=='boolean')return;
      values[section.id]=effect.enabled;
      for(const [key,,min,max] of section.sliders){
        const n=effect[key];
        if(!Number.isFinite(n)||n<min||n>max)return;
        values[key]=n;
      }
    }
    return {id:preset.id,name:data.name.slice(0,80),values};
  }catch{return}
}
