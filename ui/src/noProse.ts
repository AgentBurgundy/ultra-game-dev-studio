// Studio's local /no-prose skill. This is a projection for the agent, never
// the source of permission, engine selection, staffing, or queue commands.
import {fixBuildTypo} from './commands.ts';
export type Part={kind:'Request'|'Keep'|'Avoid'|'Check'|'Limit'|'Question'|'Context';text:string};
const utf8=new TextEncoder();
export const previewRequest=(s:string)=>/^\/no-prose(?:\s+|$)/i.test(s.trimStart())?s.trimStart().replace(/^\/no-prose\b\s*/i,'').trim():undefined;
export function noProseEnabled(id:number){
  try{return localStorage.getItem('no-prose-'+id)!=='off'}catch{return true}
}

// Preserve material whose exact representation may be the assignment. Skipping
// the entire message also protects multiline samples and quoted transcripts.
const literal=/[\x60"“”«»{}<>]|~~~|(?:^|\s)['‘][^\n]+?['’](?:\s|[.,!?]|$)|^(?:[ \t]{2,}|\t|[ \t]*[\/>#|$*]|[ \t]*[-+]\s|\d+[.)]\s|(?:director|assistant|developer|user|system|error|warning|traceback|exception|PASS|FAIL|UNTESTED)\s*:)|\b(?:verbatim|exact(?:ly)?|literal(?:ly)?|translate|translation|transcribe|dialogue|wording|lyrics|subtitle[s]?|markdown|copywriting|log output|stack trace|negative prompt|current developer request|studio planning constraints)\b|^Add this asset to the current game\./im;
const sample=/:\s*(?:\r?\n|$)|^(?:const|let|var|function|class|def|import|export|return|public|private|using)\s+|[;=]\s*$|\b(?:say|says|reads|caption|titled|named|catchphrase|on-screen text|line of text)\b/im;
const imperative=/^(?:add|adjust|animate|apply|author|balance|build|change|check|clean up|compare|create|debug|design|draw|export|explain|extend|find|fix|generate|give|help|implement|improve|inspect|keep|make|model|optimi[sz]e|plan|playtest|polish|preserve|prototype|redo|refine|remove|render|repair|replace|reuse|review|show|test|try|tune|update|use|verify)\b/i;
const greeting=/^(?:hey(?: there)?|hi(?: there)?|hello|director|okay|ok|alright|all right|so|um+|uh+|basically|please|thanks(?: a lot)?|thank you)[,!.\s]+/i;
const wrapper=/^(?:(?:can|could|would) you|i (?:need|want) you to|i(?:['’]d| would) like you to|what i (?:need|want) you to do is)\s+/i;
const signoff=/^(?:thanks(?: a lot| in advance)?|thank you(?: so much)?)[.!]*$/i;
function kind(text:string):Part['kind']{
  if(/\?$/.test(text))return 'Question';
  if(/^(?:keep|preserve|retain|reuse|leave)\b/i.test(text))return 'Keep';
  if(/^(?:avoid|no|never|skip|without|don['’]?t|do not|must not|exclude)\b/i.test(text))return 'Avoid';
  if(/^(?:acceptance|pass if|check|verify|test|playtest|confirm|ensure|make sure)\b/i.test(text))return 'Check';
  if(/\b(?:only|must|at most|at least|maximum|minimum|budget|unless|until|before|require|target|fps|ms)\b/i.test(text))return 'Limit';
  return imperative.test(text)?'Request':'Context';
}
function cleanLead(text:string){
  const body=text.replace(/^good\s+/i,'');
  let candidate=fixBuildTypo(body)!==body?body:text;
  // A question must stay a question. Don't infer orders from uncertainty,
  // conditionals, approvals, commands embedded in examples or other speakers.
  if(/\b(?:if|unless|could we|would it|maybe|perhaps|possibly|might|hypothetical|suppose|example|said|asked|not sure|approved?|cancel|stop|continue|resume)\b/i.test(text))return text;
  for(let i=0;i<12;i++){
    const next=candidate.replace(greeting,'');
    if(next!==candidate){candidate=next;continue}
    if(!text.includes('?')&&wrapper.test(candidate)){
      candidate=candidate.replace(wrapper,'');
    }else break;
  }
  if(text.includes('?'))candidate=candidate.replace(/^((?:can|could|would) you) please (?=\w)/i,'$1 ');
  candidate=fixBuildTypo(candidate);
  if(!imperative.test(candidate)&&kind(candidate)!=='Avoid'&&!/^(?:can|could|would) you .+\?$/i.test(candidate))return text;
  return candidate;
}

const boundary=/((?<=[.!?])[ \t]+|\r?\n+)/;
export function noProse(input:string){
  const unchanged={text:input,saved:0,parts:[] as Part[]};
  if(!input.trim()||input.length>32000||literal.test(input)||sample.test(input))return unchanged;
  const parts:Part[]=[];
  const sentences=input.split(boundary);
  const skipHello=/^(?:hey|hi|hello|okay|ok|alright)(?: director)?[.!]+$/i.test(sentences[0])&&
    !!sentences[2]&&imperative.test(cleanLead(sentences[2]));
  let out='';
  for(let i=skipHello?2:0;i<sentences.length;i+=2){
    const raw=sentences[i];
    if(!raw.trim())continue;
    if(parts.length&&signoff.test(raw)&&!sentences[i+1])continue;
    const text=cleanLead(raw);
    const type=kind(text);
    const last=parts[parts.length-1];
    // Repeating an action can be intentional (jump twice, play two beats).
    if(last?.text===text&&/^(?:keep (?:the|this|my|our|existing|current|all)|preserve|no new|never replace|do not replace)\b/i.test(text))continue;
    parts.push({kind:type,text});
    out+=(out?sentences[i-1]:'')+text;
  }
  if(!out||out===input)return unchanged;
  return {text:out,parts,saved:Math.max(0,utf8.encode(input).length-utf8.encode(out).length)};
}
export const agentInput=(input:string,enabled:boolean)=>enabled?noProse(input).text:input;

// Find complete constraints in the section that a head/tail cut would omit.
// Skip literal data, preserve order, and never include a partial instruction.
export function importantClauses(input:string){
  if(literal.test(input)||sample.test(input))return [];
  const spans:{start:number;end:number}[]=[];
  let start=0;
  for(const text of input.split(boundary)){
    const end=start+text.length;
    if(text.trim()&&['Keep','Avoid','Check','Limit'].includes(kind(text)))spans.push({start,end});
    start=end;
  }
  return spans;
}
