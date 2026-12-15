const key=(id:number)=>'report-pin-'+id;
export function readPinnedBaseline(id:number):number|undefined{
  const pin=Number(localStorage.getItem(key(id)));
  return Number.isSafeInteger(pin)&&pin>0?pin:undefined;
}
export function writePinnedBaseline(id:number,qaId?:number){
  if(qaId)localStorage.setItem(key(id),String(qaId));
  else localStorage.removeItem(key(id));
}
