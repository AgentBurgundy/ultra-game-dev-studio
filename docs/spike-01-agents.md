# Spike 01 — agent and MCP connectivity

Run 13 Dec 2026 on the build machine. Everything below is **observed**, not
inferred from docs. Probes live in `spikes/`.

---

## 1. `mcode exec` — works

```
mcode exec --cwd <dir> --output-format json --timeout 90s --max-steps 3 "<prompt>"
```

Exit 0. Real payload:

```json
{"schemaVersion":1,"type":"exec.result","runId":"exec_turn_mxlhjpk4_551pq1",
 "sessionId":"mvs_6d50e52c4b2a4f5a84e0be21c00e2c3e","turnId":"turn_mxlhjpk4_551pq1",
 "status":"succeeded","output":"OK",
 "requestedModel":{"providerId":"minimax","modelId":"MiniMax-M4","variant":"thinking",
   "providerSource":"provider","providerKind":"minimax-managed"},
 "model":{"providerId":"minimax","modelId":"MiniMax-M4","variant":"thinking"},
 "usage":{"inputTokens":18507,"outputTokens":3,"cacheReadTokens":3200,"totalTokens":21710},
 "usageSource":"completed_responses","usageIncomplete":false,
 "usageTotalIncludesCacheRead":true,"durationMs":2752}
```

### Findings
- **The real schema is richer than the published one.** The docs list
  `usage{totalTokens,inputTokens,outputTokens}`. The wire also carries
  `cacheReadTokens`, `usageSource`, `usageIncomplete`,
  `usageTotalIncludesCacheRead`, and a separate `requestedModel`.
  **The adapter must deserialize permissively and must surface `cacheReadTokens`** —
  it is the only way to measure cache effectiveness.
- **Baseline cost is large.** A one-word answer cost **18,507 input tokens**, of
  which only 3,200 were cache reads. A fresh `mcode exec` carries roughly 15k
  uncached tokens of system prompt and tool definitions. **Session reuse is
  therefore the single biggest token lever**, far ahead of model choice.
- `totalTokens` (21,710) includes cache reads — do not double-count.

---

## 2. `codex exec` — works

```
codex exec --json --skip-git-repo-check --sandbox read-only "<prompt>"
```

Exit 0. JSONL stream:

```
{"type":"thread.started","thread_id":"01a26e2b-..."}
{"type":"turn.started"}
{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"OK","phase":"final_answer"}}
{"type":"turn.completed","usage":{"input_tokens":20516,"cached_input_tokens":13056,
  "cache_write_input_tokens":0,"output_tokens":5,"reasoning_output_tokens":0}}
```

### Findings
- **64% cache hit on a trivial turn** (13,056 of 20,516 input tokens cached).
  Codex's automatic caching is doing real work; measure and preserve it.
- `item.completed` carries `phase: "final_answer"` — use it to distinguish the
  final answer from intermediate items.
- **Codex reads stdin** even with a positional prompt ("Reading additional input
  from stdin..."). The adapter must close or drain stdin deliberately.
- **Approval policy warning:** "This thread is configured to ask a human for
  approval. `codex exec` runs non-interactively and immediately rejects approval
  requests it receives." Suggested remedies are
  `--config 'approval_policy="never"'` or `--config 'approvals_reviewer="auto_review"'`.
  The orchestrator must choose an explicit policy rather than inherit the user's.
- MCP startup noise appears on stderr (e.g. `codex_mcp_startup: MCP server
  unavailable server_name="stripe" reason="authentication required"`). Keep
  stderr separate from the JSONL stream.

---

## 3. `claude -p` — **FAILS, auth expired**

```
claude -p --output-format json "<prompt>"
```

Exit 1. Payload:

```json
{"is_error":true,"terminal_reason":"api_error","subtype":"success","num_turns":1,
 "result":"Failed to authenticate: OAuth session expired and could not be refreshed",
 "total_cost_usd":0,"usage":{"input_tokens":0,"output_tokens":0,
   "cache_read_input_tokens":0,"cache_creation_input_tokens":0},
 "session_id":"522964b7-...","duration_ms":254}
```

### Findings
- Claude Code 2.1.330 is installed at `~/.local\bin\claude.exe` with
  `.credentials.json` present, **but the OAuth session is expired and cannot be
  refreshed**. Presence of the credentials file is therefore **not** a valid auth
  probe for Claude Code.
- **Detection must not infer auth from file presence alone.** It needs a real
  probe (a minimal headless call) or an explicit login-state check, and the UI
  must distinguish "installed" from "drivable".
- The JSON result schema is rich even on failure: `is_error`, `terminal_reason`,
  `subtype`, `num_turns`, `total_cost_usd`, `modelUsage`, `permission_denials`,
  `subagent_stats`, `session_id`. Parse `is_error` first — `subtype` says
  `"success"` even when the run failed.
- **Action required from the user:** re-authenticate Claude Code before it can
  be driven.

---

## 4. `mcode acp` — **works; this is the primary integration path**

```
mcode acp        # JSON-RPC 2.0 over stdio; stdout = protocol, stderr = logs
```

### `initialize` result (abridged)
```json
{"protocolVersion":1,
 "agentCapabilities":{
   "loadSession":true,
   "mcpCapabilities":{"http":true,"sse":true},
   "promptCapabilities":{"image":true,"audio":false,"embeddedContext":false},
   "sessionCapabilities":{"list":{},"fork":{},"resume":{},"close":{}}},
 "agentInfo":{"name":"minimax-code","title":"MiniMax Code","version":"0.8.8"},
 "_meta":{"minimax-code/profile":"default",
   "promptQueueing":{"supported":true},"sideQuestion":{"supported":true},
   "minimax-code/extensions":{"version":1,
     "methods":["session/activate","mcode/session/activate","mcode/session/steer",
       "mcode/session/btw","mcode/session/queue/list","mcode/session/queue/enqueue",
       "mcode/session/queue/update","mcode/session/queue/delete",
       "mcode/session/queue/steer","mcode/session/goal/get","mcode/session/goal/create",
       "mcode/session/goal/patch","mcode/session/goal/clear",
       "mcode/session/delegation/get","mcode/session/delegation/stop",
       "mcode/session/delegation/message","mcode/session/delegation/transcript"],
     "notifications":["mcode/session/current_session_update",
       "mcode/session/queue_update","mcode/session/goal_update",
       "mcode/session/delegation_update"]}}}
```

### `session/new` result — the important part
```json
{"sessionId":"mvs_ac2bab23532244c1ba6ec2d52d8ae483",
 "modes":{"currentModeId":"default","availableModes":[
   {"id":"default","name":"Default"},
   {"id":"plan","name":"Plan","description":"Research and prepare an implementation plan before making changes."}]},
 "models":{"currentModelId":"minimax/MiniMax-M4","availableModels":[ ... ]},
 "configOptions":[
   {"id":"permissionMode","category":"_permission","currentValue":"bypassPermissions",
    "options":[{"value":"default","name":"Ask"},{"value":"auto","name":"Auto"},
               {"value":"bypassPermissions","name":"Full access"}]},
   {"id":"model","category":"model","currentValue":"minimax/MiniMax-M4"},
   {"id":"thinkingEffort","category":"thought_level","currentValue":"high",
    "options":[low, medium, high, xhigh, max]},
   {"id":"contextWindow","category":"model_config","currentValue":"400000",
    "options":[{"value":"400000","name":"400K"},
               {"value":"1000000","name":"1M","description":"Higher usage with this context window."}]}]}
```

Per-model `_meta` (the routing table, straight from the agent):
- `minimax/MiniMax-M4` — `contextLimit` 400,000; `contextWindowOptions`
  [400000, 1000000] with `1000000` hinted `"higher_usage"`; thinking
  `mode: forced_on`, **`defaultEffort: "max"`**, effortOptions low/medium/high/xhigh/max.
- `minimax/MiniMax-M3.1-Flash` — `contextLimit` 512,000; thinking `forced_on`,
  `defaultEffort: "default"`, effortOptions default/low/medium/high/xhigh/max.
- `minimax/MiniMax-M3#none-thinking` and `minimax/MiniMax-M3#thinking` —
  `contextLimit` 512,000; thinking `switchable`.

### Findings that change the design
1. **ACP works end to end** with a hand-rolled JSON-RPC client. No SDK needed.
2. **`permissionMode` defaults to `bypassPermissions` (full access).** An ACP
   session is *not* safe by default. The orchestrator must set `permissionMode`
   explicitly on every session it creates.
3. **M4's `defaultEffort` is `max`.** An unconfigured M4 session spends maximum
   reasoning on every turn — and the docs say over-thinking bills 5–8× the
   visible reply. **The harness must set `thinkingEffort` explicitly per role.**
4. **The model list is machine-readable with cost-relevant metadata**
   (`contextLimit`, `contextWindowOptions`, `defaultEffort`). The routing table
   should be built from `session/new` at runtime, not hardcoded.
5. **`available_commands_update` floods the session with the entire skill
   catalog** — ~50 skills with long descriptions, emitted repeatedly. This is a
   large, recurring context cost. **Do not forward it into worker context**;
   filter it in the adapter.
6. Extensions beyond core ACP are genuinely useful for an orchestrator:
   `mcode/session/steer` (redirect mid-turn), `mcode/session/btw` (side question
   without polluting history), `mcode/session/goal/*` (objectives),
   `mcode/session/delegation/*` (subagent delegation with transcripts), and
   `mcode/session/queue/*` (prompt queueing).

---

## 5. Roblox Studio MCP — **works; 47 tools, docs table is stale**

```
cmd.exe /c %LOCALAPPDATA%\Roblox\mcp.bat
```

`initialize` → `protocolVersion: "2025-06-18"`, `serverInfo: {name:"RobloxStudio",
version:"1.0.0"}`, `capabilities.tools.listChanged: true`.

### Server instructions (verbatim, and they matter)
> "Roblox Studio tools. Much of Roblox is newer than your training: look things up
> instead of relying on memory. Before any Roblox task, call `list_roblox_skills`
> and load each skill that fits with `get_roblox_skill`. Roblox already has most
> systems a game needs, like Server Authority and the Input Action System: use them
> instead of writing your own. Then call `get_best_practices` for what's new and
> what it replaces. Before planning on a feature no skill covers, read its guide
> page in full with `http_get` (no query)."

This is a **mandatory context bootstrap** for any Roblox task. The orchestrator
should run it once per session and cache the result rather than letting each
worker rediscover it.

### Live tool inventory (47)
`upload_image`, `open_cloud_invoke`, `search_game_tree`, `script_search`,
`save_place`, `get_roblox_skill`, `multi_edit`, `list_plugin_actions`,
`submit_feedback`, `get_console_output`, `user_mouse_input`,
`auto_setup_avatar`, `screen_capture`, `list_place`, `store_image`,
`open_place`, `http_get`, `character_navigation`, `execute_luau`,
`list_roblox_studios`, `list_plugin_guis`, `inspect_instance`, `script_read`,
`user_keyboard_input`, `generate_mesh`, `capture_plugin_gui`, `subagent`,
`open_plugin`, `get_studio_state`, `create_skill`, `generate_scene`,
`script_grep`, `wait_job_finished`, `generate_procedural_model`,
`generate_animation`, `segment_mesh`, `list_roblox_skills`,
`generate_texture`, `generate_material`, `generate_avatar`,
`start_stop_play`, `get_best_practices`, `video_capture`, `close_place`,
`search_asset`, `edit_skill`, `insert_asset`.

### Findings
- **The published docs table is incomplete.** The live server adds
  `list_roblox_skills`, `get_roblox_skill`, `create_skill`, `edit_skill`,
  `get_best_practices`, `video_capture`, `generate_scene`, `generate_texture`,
  `segment_mesh`, `auto_setup_avatar`, `open_cloud_invoke`,
  `list_plugin_actions`, `list_plugin_guis`, `open_plugin`, `capture_plugin_gui`.
  **Never hardcode a Roblox tool inventory — call `tools/list` at runtime.**
- `tools/list` succeeds with no Studio instance attached. Whether individual
  tool *calls* require a running Studio is **not yet verified**.
- `generate_avatar`, `auto_setup_avatar`, `generate_animation` and
  `segment_mesh` mean **Roblox can do rigging and animation natively inside the
  MCP session** — this may beat the external Meshy/Tripo rig pipeline for Roblox
  targets specifically. Worth a dedicated spike.
- `subagent` exists server-side: Roblox ships its own subagent capability.

---

## 6. Environment blockers found and resolved

| Blocker | Resolution |
|---|---|
| No Rust toolchain | Installed via rustup → cargo/rustc **1.100.1**, host `x86_64-pc-windows-msvc` |
| No `mcode` CLI (desktop app only) | `npm i -g @minimax-ai/code` → **mcode 0.8.8** |
| No `codex` CLI (MSIX app only) | `npm i -g @openai/codex` → **codex-cli 0.177.4** |
| Git's GNU `link.exe` shadows MSVC's | Build must run under `vcvars64.bat` (MSVC 14.44.35207 present) |
| **No Windows SDK** (`kernel32.lib` absent; only an 8.1 `References` stub) | Installed `Microsoft.WindowsSDK.10.0.26100` → `Lib\10.0.26100.0` |
| Claude Code OAuth expired | **Unresolved — needs the user to re-login** |

## 7. Detection lessons

1. PATH probing is not enough. Both Codex and MCode shipped as packaged desktop
   apps with no CLI on PATH; the CLIs had to be installed separately.
2. Config-dir presence does not prove drivability (Claude Code: credentials file
   present, session expired).
3. MSIX packages need `Get-AppxPackage` to locate.
4. Detection should report three distinct states: **installed**, **authenticated**,
   **drivable** — and verify the last with a cheap real probe.

---

## 8. Full ACP round trip — **works**

`spikes/acp-roundtrip.mjs`: initialize → session/new → session/prompt.

```
=== initialize ok, agent={"name":"minimax-code","title":"MiniMax Code","version":"0.8.8"}
=== session mvs_76fbdcc1d66a42268fa23fa2f79af789
[update] {"sessionUpdate":"session_info_update","updatedAt":"2026-12-13T06:57:23.414Z"}
[update] {"sessionUpdate":"agent_message_chunk","messageId":"13483c0d-...",
          "content":{"type":"text","text":"OK"}}
[update] {"sessionUpdate":"usage_update","used":23784,"size":400000,
          "cost":{"amount":0,"currency":"USD"}}
=== prompt response ===
{ "stopReason": "end_turn",
  "usage": { "totalTokens": 23782, "inputTokens": 17123, "outputTokens": 3,
             "cachedReadTokens": 6656 },
  "_meta": { "minimax-code/turn": { "runId": "acp_e7fe577b-...",
             "turnId": "e7fe577b-...", "model": { "providerId":"minimax",
             "modelId":"MiniMax-M4", "variant":"thinking" },
             "durationMs": 2424, "usageIncomplete": false } } }
```

### Findings
- **The whole pipe works with a hand-rolled JSON-RPC client.** No SDK required.
- **Update kinds observed:** `session_info_update`, `agent_message_chunk`
  (`{messageId, content:{type,text}}`), `usage_update`
  (`{used, size, cost:{amount,currency}}`), `available_commands_update`.
  Chunks carry a stable `messageId` — concatenate by it, do not assume ordering
  of unrelated kinds.
- **`usage_update` reports `size` = the live context window (400000)**, so the
  UI can show real context pressure without guessing.
- **Field naming is inconsistent across surfaces.** `mcode exec` returns
  `usage.cacheReadTokens`; ACP `session/prompt` returns
  `usage.cachedReadTokens`. **The token ledger must normalize this** or it will
  silently mis-count cache reads.
- **`session/set_config_option` rejected `{configOption:{id,value}}`** with
  `-32602 Invalid params`. The validation error exposes the expected shape:
  top-level `configId` (string), `type` (union including `"boolean"`), and
  `value` (boolean or string). **Exact shape still needs one confirming probe** —
  do not ship a guess.
- `available_commands_update` fires at session creation **and again at the start
  of every prompt**. It is large and recurring; the adapter must drop it.
- The turn ran at M4's default effort `max` (the config call failed) and still
  produced only 3 output tokens — but it consumed 17,123 input tokens. Input, not
  output, is the cost centre for short turns.

## 9. ACP adapters for the other two agents

Both install and complete `initialize` via `npx -y`:

| Adapter | Version | Notable capabilities |
|---|---|---|
| `@agentclientprotocol/codex-acp` | 2.14.1 | `auth` (login/logout/status), `quota`, `providers`, `loadSession`, `sessionCapabilities` incl. `resume/list/close/delete/fork/options/title/additionalDirectories/systemPrompt`, `mcpCapabilities` {acp, http} — **no sse** |
| `@agentclientprotocol/claude-agent-acp` | 0.117.1 | `auth`, `quota`, `providers`, `loadSession`, `sessionCapabilities` incl. `status` and `systemPrompt` with `mode.override`, `_meta.steering`, `_meta.sessionRead`, `promptQueueing` — **`authMethods: []`** |

- The Claude adapter's **`authMethods` is empty**. This was initially read as an
  auth signal, but §10 disproves it: the array stays empty after a successful
  re-authentication. **Do not treat it as an auth signal.**
- First `npx` run needs ~20 s to download before it answers `initialize`; the
  connector must allow a long startup window or pre-warm the adapter.
- `systemPrompt` as a session capability means the orchestrator can inject a
  role prompt **without** burning a user turn.

---

## 10. Re-verification after re-authentication (13 Dec 2026, later)

Claude Code was re-authenticated. Headless now works.

**First turn:** exit 0, `is_error: false`, `result: "OK"`,
`terminal_reason: "completed"`, `total_cost_usd` **0.4245**.
`cache_creation_input_tokens` 52,622 — all `ephemeral_1h`, zero
`ephemeral_5m`. `cache_read_input_tokens` 17,421, `input_tokens` 2,
`output_tokens` 4. Model `claude-opus-5-5`, `contextWindow` 1,000,000,
`maxOutputTokens` 128,000. `credential_expires_at` 2027-01-12T00:34:16Z.

**Second identical turn, run immediately after:** `total_cost_usd` **0.39593**
— barely cheaper. `cache_creation_input_tokens` 48,942 (still a 1-hour write),
`cache_read_input_tokens` 21,530.

### Findings
- **A fresh `claude -p` costs ~$0.40 regardless of how trivial the task is.** The
  cost is almost entirely a ~49k-token **1-hour cache write**: 48,942 tokens at
  Opus 5.5's $8/MTok 1-hour write rate (2× base input) ≈ $0.39. This matches the
  published pricing table exactly.
- **The cache is not reused across separate `-p` invocations.** The second run
  still wrote ~49k tokens and read back only ~21k. Spawning a new process per task
  pays the write every single time.
- **Consequence: never spawn a fresh Claude Code process per task.** Reuse one
  session (an ACP session, or `--resume` / `--continue`) and let the prefix
  cache pay off. Same lesson as mcode, but roughly 20× more expensive per mistake.
- **Claude Code defaults to `claude-opus-5-5` with a 1M context window** — the
  most expensive configuration available. The harness must pin a cheaper model for
  cheap roles rather than inherit the default.
- **Correction to §9:** `authMethods` on the Claude ACP adapter is *still* `[]`
  even though headless now works. **An empty `authMethods` does NOT mean
  unauthenticated** — the inference recorded in §9 was wrong. Do not use it as an
  auth signal.
- New stderr noise on some runs: `[mcp-sdk] SEP-2352: stored OAuth credential has
  no 'issuer' stamp`. Keep stderr separate from the JSON stream.
