export type Exposure={bins:number[];high:number;low:number};
export const clipped=(s:Exposure)=>s.high>=0.01||s.low>=0.01;
export function measureExposure(rgba:Uint8ClampedArray,overlay?:Uint8ClampedArray):Exposure {
  const bins=Array<number>(64).fill(0);
  let high=0,low=0;
  for(let i=0;i<rgba.length;i+=4){
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2];
    const y=Math.round(.2126*r+.7152*g+.0722*b);
    bins[y>>2]++;
    if(y>=253)high++;
    else if(y<=2)low++;
    else continue;
    if(overlay){
      overlay[i]=y>=253?255:25;
      overlay[i+1]=y>=253?42:158;
      overlay[i+2]=y>=253?75:255;
      overlay[i+3]=200;
    }
  }
  const pixels=Math.max(1,rgba.length/4);
  return {bins,high:high/pixels,low:low/pixels};
}

export function scopeImage(frame:HTMLCanvasElement,overlay?:HTMLCanvasElement){
  const sample=document.createElement('canvas');
  sample.width=frame.width;sample.height=frame.height;
  const ctx=sample.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(frame,0,0);
  const rgba=ctx.getImageData(0,0,sample.width,sample.height).data;
  if(!overlay)return measureExposure(rgba);
  overlay.width=sample.width;overlay.height=sample.height;
  const colors=ctx.createImageData(sample.width,sample.height);
  const result=measureExposure(rgba,colors.data);
  overlay.getContext('2d')!.putImageData(colors,0,0);
  return result;
}

export type Capture={name:string;load:()=>Promise<Blob>};
export async function decodeCapture(item:Capture,limit=2048){
  const file=await item.load();
  if(!/\.(?:png|jpe?g|webp)$/i.test(item.name)||file.size>25*1024*1024)
    throw Error('Choose PNG, JPEG or WebP screenshots up to 25 MB each.');
  const bitmap=await createImageBitmap(file);
  try{
    const image=document.createElement('canvas');
    const scale=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
    image.width=Math.max(1,Math.round(bitmap.width*scale));
    image.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=image.getContext('2d')!;
    ctx.fillStyle='#10101c';
    ctx.fillRect(0,0,image.width,image.height);
    ctx.drawImage(bitmap,0,0,image.width,image.height);
    return image;
  }finally{bitmap.close()}
}
