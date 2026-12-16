// Plain provider ids and names, with no imports, so Node test harnesses can load them.
export const builtinNames:Record<string,string>={codex:'Codex',claude:'Claude Code',mcode:'MiniMax',grok:'Grok',gemini:'Gemini',deepseek:'DeepSeek',ollama:'Ollama',magnitude:'Magnitude'};
// Self-hosted model servers. Each is its own provider with its own saved server.
export const serverProviders=['ollama','magnitude'];
export const isServer=(id?:string)=>!!id&&serverProviders.includes(id);
export const modelName=(id:string)=>id.replace(/^studio-(ollama|magnitude)\//,'');
