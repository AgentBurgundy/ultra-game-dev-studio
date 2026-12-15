// Only the two read-only calls used here are accepted. The native bridge
// checks advertised schemas again on every request.
type Candidate={name:string;inputSchema:{properties?:Record<string,unknown>;required?:string[]}};
export function missingSessionTools(tools:Candidate[]){
  return ['get_studio_state','get_console_output'].filter(name=>{
    const schema=tools.find(t=>t.name===name)?.inputSchema;
    return !schema?.properties?.studio_id||schema.required?.some(field=>field!=='studio_id');
  });
}
export function sessionResult(nonce:string,consoleOutput:string){
  if(!/^[a-f0-9]{16}$/.test(nonce))throw Error('Create a fresh local test copy.');
  // A new play through the same temporary copy gets its own server ID.
  // Never combine an earlier client's receipt with a different respawn.
  const markers=/\bULTRA_PLAY_([a-f0-9]{16})_([0-9a-fA-F-]{36})_(LOADED|SPAWN|RECEIPT|RESET)\b/g;
  const steps=['LOADED','SPAWN','RECEIPT','RESET'];
  let round='',seen=0;
  for(const [,copy,run,kind] of consoleOutput.slice(-250000).matchAll(markers)){
    if(copy!==nonce)continue;
    if(kind==='LOADED'){round=run;seen=1;continue}
    if(run===round&&kind===steps[seen])seen++;
  }
  return {seen,detail:[
    'No matching live probe yet. Open the test copy, start local Play and check the server console.',
    'Place loaded. Waiting for a living character with a root part.',
    'Spawn confirmed. Press J in the game window to test the client action.',
    'The server received J from the spawned client. Reset that character and check again.',
    'Spawn, client action, server receipt and a fresh living character confirmed.',
  ][seen]};
}

type Response={content?:{text?:string}[];structuredContent?:unknown};
export const sessionText=(response:Response)=>[
  ...(response?.content??[]).map(item=>item.text??''),
  JSON.stringify(response?.structuredContent??{}),
].join('\n');
export function checkSessionState(response:Response,place:string){
  const text=sessionText(response);
  if(!text.trim()||/(\b(edit mode|not playing|stopped)\b|"(?:mode|state)"\s*:\s*"edit"|(?:is_?playing|playing)"?\s*[:=]\s*"?false)/i.test(text))
    throw Error('Local Play is inactive. Start Play in the temporary place first.');
  const id=text.match(/"studio_id"\s*:\s*"([^"]+)"/i)?.[1];
  if(id&&id!==place)throw Error('Studio IDs differ. Select the test copy and retry.');
  if(!/(\b(playing|play mode|playtest running)\b|"(?:is_?playing|playing)"\s*:\s*true|"(?:mode|state)"\s*:\s*"play")/i.test(text))
    throw Error('This Studio version did not confirm Play mode. Live verification is unavailable.');
}
