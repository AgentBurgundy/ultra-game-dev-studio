// Run from the repository root before staging or publishing. This check is
// offline. Never print a matched line, file contents, or a raw parser error.
import {execFileSync} from 'node:child_process';
import {lstatSync,readdirSync,readFileSync} from 'node:fs';

const template='cloud/aws/ultra-teams.json';
const fixtures=new Map([
  ['harness/aws-teams.mjs','abc1234567'],
  ['harness/collab-aws.test.mjs','01234abcde'],
  ['harness/collab-machines.test.mjs','abcdef1234'],
]);
const privatePaths=[
  /(^|\/)(\.aws|\.ssh|\.aws-sam|cdk\.out|\.ugds)\//i,
  /(^|\/)(\.env(?!\.example$)(?:\..*)?|\.npmrc|credentials(?:\.json)?|id_(rsa|dsa|ed25519|ecdsa)|samconfig\.toml)$/i,
  /(^|\/)(\.codex\/(auth\.json|credentials[^/]*)|\.claude\/settings\.local\.json)$/i,
  /\.(key|pem|p12|pfx|tfstate[^/]*|tfvars[^/]*|invite|local\.json)$/i,
  /(^|\/)(UltraTeam\.json|ultra-teams[^/]*\.json|ugds\.sqlite3.*)$/i,
  /^cloud\/aws\/(outputs|parameters)[^/]*\.json$/i,
  /^(CODEX_HANDOFF\.md|spikes\/(dbcheck\.py|inspect-window\.mjs|set-config-(probe|verify)\.mjs|window(check|probe)\.ps1))$/i,
];
const patterns=[
  ['machine fingerprint',/\bowner_?key["']?\s*[:=]\s*["']?[a-f0-9]{64}\b/i],
  ['AWS account ID',/\b(?:aws[_ -]?)?account[_ -]?id["']?\s*[:=]\s*["']?\d{12}\b/i],
  ['AWS account ARN',/\barn:aws[a-z-]*:[a-z0-9-]+:[a-z0-9-]*:\d{12}:/i],
  ['stack identifier',/\b(?:ultra-(?:studio-)?teams-Boards-[A-Z0-9]{12}|cf-templates-[a-z0-9]+-[a-z]+-[a-z-]+-\d+)\b/i],
  ['AWS key or signed URL',/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|X-Amz-Signature=[0-9a-f]{64}/i],
  ['credential assignment',/\b(?:aws_secret_access_key|aws_session_token|SecretAccessKey|SessionToken)["']?\s*[:=]\s*["']?[A-Za-z0-9+/=]{32,}/i],
  ['private key',/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['service token',/\b(?:github_pat_|gh[pousr]_|[rs]k_live_|sk-proj-)[a-zA-Z0-9_-]{20,}/],
];

function publicTemplate(text){
  let stack;
  try{stack=JSON.parse(text)}catch{return false}
  const params=stack?.Parameters;
  const vars=stack?.Resources?.TeamService?.Properties?.Environment?.Variables;
  return params?.OwnerKey?.Type==='String'&&!Object.hasOwn(params.OwnerKey,'Default')&&
    params.PaidThrough?.Default==='0'&&vars?.OWNER_KEY?.Ref==='OwnerKey'&&vars.PAID_THROUGH?.Ref==='PaidThrough';
}

function check(file,text){
  if(file.startsWith('ui/dist/')&&/AWSTemplateFormatVersion|AWS::Lambda::Function|AWS::DynamoDB::Table|PAID_THROUGH/.test(text))
    return 'cloud infrastructure embedded in desktop assets';
  if((file===template||(/\.json$/i.test(file)&&/"OwnerKey"\s*:\s*\{/.test(text)))&&!publicTemplate(text))
    return 'expected an unbound template with paid hosting disabled';
  // Match the board export guard, including percent-encoded and JSON-escaped links.
  const decoded=text.replace(/(?:%(?:25)*|\\u00|\\x)([0-9a-f]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
    .replace(/\\\//g,'/');
  if(/ultra-team-v1\||ultrastudio:\/\/join\/[a-z0-9]/i.test(decoded))return 'team invitation';
  for(const [reason,pattern] of patterns)if(pattern.test(text))return reason;
  for(const [,id] of decoded.matchAll(/\b([a-z0-9]{10})\.execute-api\.[a-z0-9-]+\.amazonaws\.com\b/gi)){
    if(fixtures.get(file)!==id)return 'AWS deployment endpoint';
  }
}

const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024});
const names=(...args)=>git(...args,'-z').split('\0').filter(Boolean);
function inspect(file,staged=false){
  let issue;
  // Even a forced git add must never make the guard read credential files.
  if(file!==template&&privatePaths.some(re=>re.test(file)))issue='private file';
  else if(staged)issue=check(file,git('cat-file','blob',':'+file));
  else{
    const stat=lstatSync(file,{throwIfNoEntry:false});
    if(!stat&&file!==template)return; // A tracked file deleted locally.
    if(!stat?.isFile())issue='expected a regular file';
    else issue=check(file,readFileSync(file,'utf8'));
  }
  if(!issue)return;
  const safeName=/^[\w. /-]+$/.test(file)&&!check('',file)?file:'[private path]';
  console.error('Public Cloud check failed in '+(staged?'index ':'')+safeName+' ('+issue+').');
  process.exitCode=1;
}

try{
  const files=names('ls-files','--cached','--others','--exclude-standard');
  if(!files.includes(template))throw Error();
  if(process.argv.includes('--desktop')){
    const root='ui/dist';
    if(!lstatSync(root).isDirectory()||!lstatSync(root+'/index.html').isFile())throw Error();
    const assets=readdirSync(root,{recursive:true,withFileTypes:true});
    if(!assets.some(entry=>entry.isFile()&&entry.name.endsWith('.js')))throw Error();
    for(const entry of assets){
      if(entry.isSymbolicLink())throw Error();
      if(entry.isFile())files.push((entry.parentPath+'/'+entry.name).replaceAll('\\','/'));
    }
  }
  for(const file of files)inspect(file);
  // A local edit after git add can hide an unsafe staged copy.
  for(const file of names('diff','--cached','--name-only','--no-renames','--diff-filter=ACMT'))inspect(file,true);
  if(!process.exitCode)console.log('Public Cloud check passed. Scanned '+files.length+' paths.');
}catch{
  console.error('Public Cloud check incomplete. Check the Git root, generated template and requested build output.');
  process.exitCode=1;
}
