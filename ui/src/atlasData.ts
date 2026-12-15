// Sheet coordinates are pixels from the top left. The pivot is local to its
// rectangle, measured to the same edge in both the editor and the game.
export type Cell={x:number;y:number;w:number;h:number;px:number;py:number;ms:number};
export type Clip={name:string;frames:Cell[]};
export type Sheet={
  format:'studio-atlas-v1';image:string;width:number;height:number;
  padding:number;gap:number;clips:Clip[];
};
export function gridFrames(width:number,height:number,cols:number,rows:number,padding:number,gap:number,fps:number,row=-1){
  if(!bounded(cols,1,64)||!bounded(rows,1,64)||!bounded(row,-1,rows-1)||!bounded(fps,1,120)||
    !bounded(padding,0,65535)||!bounded(gap,0,65535))throw Error('Check grid size, padding and speed.');
  const w=(width-2*padding-(cols-1)*gap)/cols,h=(height-2*padding-(rows-1)*gap)/rows;
  if(!bounded(w,1,width)||!bounded(h,1,height))throw Error('The grid must divide the sheet into whole pixels. Check padding and gap.');
  return Array.from({length:(row<0?rows:1)*cols},(_,i)=>({
    x:padding+(i%cols)*(w+gap),y:padding+(row<0?Math.floor(i/cols):row)*(h+gap),
    w,h,px:Math.floor(w/2),py:h,ms:Math.round(1000/fps),
  }));
}
const bounded=(n:number,a:number,b:number)=>Number.isInteger(n)&&n>=a&&n<=b;
export function validateAtlas(sheet:Sheet,image:string,width:number,height:number){
  if(sheet?.format!=='studio-atlas-v1'||sheet.width!==width||sheet.height!==height||
    typeof sheet.image!=='string'||sheet.image.split('/').pop()!==image.split('/').pop())
    throw Error('Open the image matching this atlas name and size.');
  if(!bounded(sheet.padding,0,65535)||!bounded(sheet.gap,0,65535)||!Array.isArray(sheet.clips)||
    !sheet.clips.length||sheet.clips.length>64)throw Error('Invalid atlas. Use 1 to 64 clips.');
  const names=new Set<string>();
  for(const clip of sheet.clips){
    if(typeof clip?.name!=='string'||!clip.name.trim()||clip.name.length>60||names.has(clip.name.trim()))
      throw Error('Give each clip a different name.');
    names.add(clip.name.trim());
    if(!Array.isArray(clip.frames)||!clip.frames.length||clip.frames.length>4096)
      throw Error('Use 1 to 4,096 frames per clip.');
    for(const f of clip.frames){
      if(!bounded(f?.w,1,width)||!bounded(f.h,1,height)||!bounded(f.x,0,width-f.w)||!bounded(f.y,0,height-f.h)||
         !bounded(f.px,0,f.w)||!bounded(f.py,0,f.h)||!bounded(f.ms,1,60000))
        throw Error('Keep frames inside the image, pivots within their frame and holds within 1–60,000 ms.');
    }
  }
  return {...sheet,image};
}
export function readAtlas(text:string,image:string,width:number,height:number){
  if(new TextEncoder().encode(text).length>256*1024)throw Error('Keep atlas metadata under 256 KB.');
  return validateAtlas(JSON.parse(text),image,width,height);
}
export function previewBounds(frames:Cell[]){
  let left=0,right=0,top=0,bottom=0;
  for(const frame of frames){
    left=Math.max(left,frame.px);right=Math.max(right,frame.w-frame.px);
    top=Math.max(top,frame.py);bottom=Math.max(bottom,frame.h-frame.py);
  }
  return {left,top,width:left+right,height:top+bottom};
}
export function placedFrame(f:Cell,box:ReturnType<typeof previewBounds>){
  return {x:box.left-f.px,y:box.top-f.py};
}
