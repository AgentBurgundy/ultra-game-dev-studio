export function insertSpeech(value:string,start:number,end:number,spoken:string,limit:number){
  const text=spoken.trim();
  if(!text)throw Error('No speech detected. Try the microphone again.');
  const before=value.slice(0,start),after=value.slice(end);
  const gap=(a:string,b:string)=>a&&b&&!/[\s([{“‘/]$/u.test(a)&&!/^[\s.,!?;:)\]}”’/]/u.test(b)?' ':'';
  const prefix=before+gap(before,text)+text;
  const next=prefix+gap(text,after)+after;
  if(limit>=0&&next.length>limit)throw Error('That phrase is too long for this message. Shorten the draft and try again.');
  return {value:next,caret:prefix.length};
}
