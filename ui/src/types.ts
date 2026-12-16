export type AgentStatus = {
  id: string;
  name: string;
  installed: boolean;
  path: string | null;
  version: string | null;
  acp: string;
  auth: string;
  drivable: boolean | null;
  catalogReady?:boolean;
  notes: string[];
};
export type ProbeResult = { id: string; ok: boolean; detail: string };
export type ProbeState = {
  id: string;
  checked: boolean;
  ok: boolean;
  detail: string;
  age_seconds: number;
};
export type AgentScan = {
  agents: AgentStatus[];
  probes: ProbeState[];
  probing_disabled: boolean;
};
export type Project = { id: number; name: string; path: string };
export type TurnCoverage = { unpriced_turns?:number; missing_turns?:number };
export type ProjectTotal = TurnCoverage & { project_id: number; name: string; turns: number; cost_usd: number };
export type ConfigChoice = {value?:string;id?:string;name?:string;options?:ConfigChoice[]};
export function choiceValues(choices:ConfigChoice[]=[]):string[]{
  return Array.from(new Set(choices.flatMap(c=>c.options?choiceValues(c.options):[c.value??c.id??'']).filter(Boolean)));
}
export type ConnectInfo = {
  studio_tools?: boolean;
  image_input?:boolean|null;
  image_generation?:boolean|null;
  agent: string;
  session_id: string;
  agent_info: any;
  models: string[];
  model_hints?:Record<string,string>;
  applied: string[];
  warnings: string[];
  current_model?:string;
  settings?:{id:string;currentValue:string;options?:ConfigChoice[]}[];
};
export type PromptOutcome = {
  director_reply?:string;
  missing_usage?:boolean;
  stop_reason: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number | null;
  priced: boolean;
};
export type LedgerRow = TurnCoverage & {
  agent: string;
  model: string;
  turns: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  cost_usd: number;
  priced: boolean;
};
export type WorkerAttempt = {
  job_id:number; build_id:number|null; build_slot:number|null; trial:string|null;
  role:string; agent:string; status:string; applied:boolean; accepted?:boolean|null; started:number; ended:number|null;
  turns:number; cost_usd:number; missing_turns:number; unpriced_turns:number;
};
export type Ledger = {
  attempts?:WorkerAttempt[];
  missing_turns?:number;
  rows: LedgerRow[];
  total_turns: number;
  total_input: number;
  total_output: number;
  total_cache_read: number;
  total_cache_write: number;
  total_cost_usd: number;
  unpriced_turns: number;
};
export type Role = 'you' | 'agent' | 'sys' | 'usage' | 'config' | 'error';
export type LogEntry = { files?: string[]; id: number; role: Role; text: string };
