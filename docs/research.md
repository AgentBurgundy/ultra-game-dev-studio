# Research — AI game-dev harnesses

Verified December 2026 against primary sources where possible. Every claim is
marked **verified** (primary source read) or **unverified** (secondary, inferred,
or not confirmed).

---

## 1. Agent CLIs: detection and headless driving

| Agent | Version probe | Headless | ACP | Auth probe (never reads secrets) |
|---|---|---|---|---|
| Claude Code | `claude --version` | `claude -p --output-format stream-json` | adapter `@agentclientprotocol/claude-agent-acp` | `~/.claude/.credentials.json` exists |
| Codex CLI | `codex --version` | `codex exec --json` | adapter `@agentclientprotocol/codex-acp` (wraps `codex app-server`) | `codex login status` exit 0; `~/.codex/auth.json` exists |
| MiniMax Code | `mcode --version` | `mcode exec --output-format stream-json` | **native** `mcode acp` | `~/.minimax/config.yaml` exists |
| Gemini CLI | `gemini --version` | `gemini -p --output-format json` | `--experimental-acp` | `~/.gemini/settings.json` exists |
| OpenCode | `opencode --version` | `opencode run --format json` | none | `~/.config/opencode/` exists |

### Claude Code (verified)
- Install: `npm i -g @anthropic-ai/claude-code` or `winget install Anthropic.ClaudeCode`.
- Config: `~/.claude/settings.json` (user), `.claude/settings.json` (project),
  `~/.claude.json` (global + user-scope MCP servers).
- Headless flags: `-p/--print`, `--output-format text|json|stream-json`,
  `--input-format stream-json`, `--continue`, `--resume [id]`, `--model`,
  `--effort`, `--permission-mode`, `--allowedTools`, `--max-turns`,
  `--mcp-config`, `--settings`, `--add-dir`.
- JSON output includes session ID and `total_cost_usd`.
- Small/fast model is a separate env var: `ANTHROPIC_DEFAULT_HAIKU_MODEL`.
- **Windows gotcha:** closed stdout kills background work ("Nothing reads the
  output any more") — always drain pipes.
- Source: https://code.claude.com/docs/en/headless.md · https://code.claude.com/docs/en/cli-reference.md

### Codex CLI (verified)
- Install: `irm https://chatgpt.com/codex/install.ps1 | iex` or `npm i -g @openai/codex`.
- Config: `~/.codex/config.toml` (`$CODEX_HOME`), project `.codex/config.toml`,
  profiles `$CODEX_HOME/<name>.config.toml`.
- Headless: `codex exec` (`codex e`), `--json` (JSONL: `thread.started`,
  `turn.started`, `turn.completed`), `-o/--output-last-message`, `--ephemeral`,
  `--skip-git-repo-check`, `--sandbox read-only|workspace-write|danger-full-access`,
  `--worktree`, `--image`, `--output-schema`, prompt via `-` (stdin).
- `--full-auto` is **no longer supported**; use `--sandbox workspace-write`.
- Sessions: `codex resume`, `codex exec resume [--last|--all]`, `codex exec fork <id>`.
- `codex mcp-server` standalone binary was removed; use the app server.
- Source: https://learn.chatgpt.com/docs/non-interactive-mode.md · https://learn.chatgpt.com/docs/config-file/config-reference.md

### MiniMax Code (verified, read directly)
- Install: `npm i -g @minimax-ai/code` (Node 22.19+/24/25/26) or
  `irm https://filecdn.minimax.chat/public/install.ps1 | iex`.
- Data root `~/.minimax`, override `MINIMAX_DATA_DIR` (legacy `MAVIS_DATA_DIR`).
  `config.yaml` holds `defaultModel`, `defaultModelVariant`, `permissionMode`,
  `minimaxModelSource`.
- `mcode exec` options: `--cwd`, `--output-format text|json|stream-json`,
  `--output-schema`, `-o/--output-last-message`, `--input -` +
  `--input-format json`, `--file` (≤10 files, ≤100 MB), `--model provider/model[#variant]`,
  `--effort`, `--prompt-mode tui|coding|work`, `--session <id>`, `--continue`,
  `--config`, `--permission smart|full|off`, `--timeout`, `--max-steps`.
- `stream-json` emits versioned NDJSON: `exec.started/completed`,
  `session.started/resumed`, `turn.started/completed/failed`,
  `item.started/updated/completed`. Process by `sequence`; tolerate unknown types.
- `json` returns one `ExecResult`: `schemaVersion`, `runId`, `sessionId`,
  `turnId`, `status` (`succeeded|failed|timeout|cancelled|limit_exceeded`),
  `output`, `model`, `usage{totalTokens,inputTokens,outputTokens}`, `durationMs`.
- Exit codes: 0 ok · 2 invocation · 3 config · 4 runtime/task · 6 timeout ·
  7 limit exceeded · 70 internal · 130 cancelled · 141 broken pipe.
- Headless **rejects `--permission ask`** (no interactive host).
- `mcode acp` runs an ACP server over stdio; stdout is protocol-only, logs to stderr.
  Supports `--profile` / `MINIMAX_PROFILE`. Host can receive replies, reasoning,
  tool status, diffs, permission prompts, cancellation, model/Plan controls,
  side questions (`mcode/session/btw`), and `contextWindow` usage.
- Also `mcode init` (generates `AGENTS.md`), `mcode provider list --json`,
  `mcode plugin list --json`, `mcode acp login --region <cn|global>`.
- **Windows:** data dir must be on a filesystem supporting hard links (NTFS).
- Source: https://agent.minimax.io/docs/cli/automation.md · https://agent.minimax.io/docs/cli/reference.md · https://agent.minimax.io/docs/cli/integrations.md

### Gemini / OpenCode (verified)
- Gemini: `gemini -p`, `--output-format text|json|stream-json`, `--approval-mode
  default|auto_edit|yolo|plan`, `--include-directories`, `--allowed-mcp-server-names`,
  `--experimental-acp`, resume `-r <id>|latest`. Requires Windows 11 24H2+.
- OpenCode: `opencode run`, `--model provider/model[#variant]`, `--format json`,
  `--session`, `--continue`, `--fork`. **Windows has no package-manager install**
  (standalone zip only). Shares a background server unless `--standalone`.
  `opencode debug paths` prints db/home/data/config/state paths.

### Cursor CLI (status change — verify before relying on it)
`cursor.com/docs/cli/*` now serves Grok Build docs; the terminal CLI is `grok`,
not `cursor-agent`. `cursor-agent` survives only as the self-hosted worker CLI.
Config moved to `~/.grok/config.toml`. **Unverified** against a Cursor primary page.

---

## 2. Agent Client Protocol (ACP) — the unifying layer

JSON-RPC 2.0 over stdio, governed by Zed + JetBrains, modelled on LSP.
Protocol v1 stable; v2 entered Preview 20 Nov 2026; latest schema v1.35.0.
Clients include Zed, JetBrains IDEs, Neovim, Emacs, VS Code, Visual Studio,
Sublime Text, Qt Creator.

Why it matters here: one protocol gives streaming replies, reasoning, tool status,
diffs, permission prompts, cancellation, and model control — across agents —
instead of one bespoke integration per CLI.

Adoption for our three targets:
- **MiniMax Code**: native `mcode acp`. No extra runtime.
- **Claude Code**: no native mode; use the adapter
  `@agentclientprotocol/claude-agent-acp` (renamed from
  `@zed-industries/claude-code-acp`). Built on the official Claude Agent SDK.
  Apache-2.0, open sourced by Zed.
- **Codex**: no native mode; use `@agentclientprotocol/codex-acp`
  (`npx -y @agentclientprotocol/codex-acp`), which starts `codex app-server`.
- **Gemini CLI**: `--experimental-acp`.

**Cost:** the Claude and Codex adapters are npm packages, so ACP-first implies a
Node runtime on the user's machine. Design: ACP preferred, per-CLI headless as
automatic fallback.

Sources: https://agentclientprotocol.com/llms-full.txt · https://zed.dev/blog/claude-code-via-acp · https://zed.dev/blog/codex-is-live-in-zed · https://www.npmjs.com/package/@zed-industries/claude-code-acp

---

## 3. Roblox Studio MCP

### The obvious repo is dead
`github.com/Roblox/studio-rust-mcp-server` was **archived 3 Apr 2026**. Its README:
"This MCP Server is no longer being actively developed… We've shifted ongoing
engineering investment to the built-in MCP Server included with Roblox Studio,
which we recommend as the best way to connect external AI tools going forward."
Useful only as an architecture reference (axum web server + Studio plugin long-poll
+ rmcp stdio server).

### The built-in server (verified)
- Runs as a local process; **stdio transport**, no port to discover.
- Enable: Assistant → ⋯ → Manage MCP Servers → "Enable Studio as MCP server".
- Windows config:
```json
{ "mcpServers": { "Roblox_Studio": {
    "command": "cmd.exe",
    "args": ["/c", "%LOCALAPPDATA%\\Roblox\\mcp.bat"] } } }
```
- Quick connect supports Antigravity, Codex CLI, Claude Code, Claude Desktop,
  Cursor, Gemini CLI, VS Code.
- **Multi-instance:** every tool call takes a `studio_id`; discover with
  `list_roblox_studios`. IDs change when a place closes.

### Tool surface (from official docs)
- Scripts: `script_read`, `multi_edit`, `script_search`, `script_grep`
- Assets: `generate_animation` (R15 from prompt, ≤10 s), `generate_mesh`,
  `generate_material`, `generate_procedural_model`, `generate_avatar` (rigged R15),
  `search_asset`, `insert_asset`, `upload_image`, `store_image`, `wait_job_finished`
- Data model: `search_game_tree`, `inspect_instance`, `subagent` (explore, playtest)
- Luau: `execute_luau` (requires `datamodel_type`: Edit | Client | Server)
- Playtest: `get_studio_state`, `start_stop_play`, `get_console_output`,
  `screen_capture` (can record video)
- Input sim: `character_navigation`, `user_keyboard_input`, `user_mouse_input`
- Docs/skills: `http_get` (allowlisted Roblox URLs only), `skill`
- Places: `list_place`, `open_place`, `save_place` (**never publishes**), `close_place`
- Session: `list_roblox_studios` · Feedback: `submit_feedback` (fires without asking)

The official plugin README lists a superset (`list_skills`, `generate_texture`,
`generate_scene`, `auto_setup_avatar`, `segment_mesh`, `create_skill`,
`edit_skill`, `open_cloud_invoke`). **The docs table may lag — verify against a
live `tools/list` before hard-coding an inventory.**

Cannot: publish to production; read non-allowlisted docs; open a second place in
one Studio instance; use Open Cloud scopes the user hasn't enabled.

### Permissions (verified)
- User must be signed into Studio; the server runs inside their session.
- "Your client can only use the scopes you've enabled… it never sees or handles
  credentials. Only you can change your permissions."
- Per-game access levels: Safe / Balanced (default) / Full access / Custom, via
  MCP → MCP Permissions. Applies to external MCP clients only.
- Security warning, verbatim: "MCP clients can read and modify content in any
  place you can open in Studio, not only the place you have open. Make sure to
  only connect clients you trust." Tool results are sent to the AI provider.
- Uploads are permanent and owned by the game's owner.

### Roblox constraints to encode in agent context
- Luau derives from Lua 5.1; dynamically typed by default; optional strict typing.
- Instances are **server-authoritative** — to replicate, create on the server.
- RemoteEvent/RemoteFunction are reliable and ordered; UnreliableRemoteEvent is not.
  **"Remotes aren't secured by default. Always validate data that the server
  receives from clients."**
- Server authority opt-in via `Workspace.AuthorityMode = Server` (documented as beta).
- Physics ownership: server owns anchored BaseParts always; unanchored auto-assigned
  to nearby clients; `SetNetworkOwner()` is server-side.
- Importer accepts `.fbx`, `.gltf`, `.obj`; Rig Type = R15 | Custom | No Rig.
  Advanced R15 needs `HumanoidRigDescription` + `DigitsRigDescription` for
  Marketplace/animation. Adaptive Animation plugin remaps custom-rig joints.
- Open Cloud Assets: one asset per call, **max 20 MB**; animations `.rbxm/.rbxmx` only;
  images < 8000×8000.

### Roblox's stated ideal agent loop (verbatim)
> "In Roblox Studio, creators can connect an agent, make changes, run a playtest,
> inspect the logs, and repeat until the game works the way you intended… That loop
> of generate, play, observe, and fix is exactly what game creation requires."
— [Building The Next Era of Creation on Roblox](https://about.roblox.com/newsroom/2026/11/building-the-next-era-of-creation-on-roblox), 13 Nov 2026

### Script Sync (verified)
Mirrors `ServerScriptService/`, `ReplicatedStorage/`, `StarterPlayerScripts/` to disk
for Git-based editing (File → Beta Features). MCP covers what Script Sync cannot
reach, such as StarterGui and StarterPack. **Hybrid is Roblox's own guidance:**
files for code, MCP for everything else.

Sources: https://create.roblox.com/docs/en-us/studio/mcp.md · https://create.roblox.com/docs/en-us/ai/coding-harness.md · https://create.roblox.com/docs/en-us/studio/mcp-open-cloud.md · https://github.com/Roblox/roblox-studio-agent-plugin

---

## 4. What actually makes AI game dev work

### "Your Game Is A Harness" — Kyle Kukshtel (primary, author essay)
Structurally, LLMs are bad at reading games: most of a game isn't code — assets,
scenes, animation and feel are opaque to a model. The fix is to engineer the
*game* as the agent's test harness. Five practices:

1. **Make the game reproducible** — one seeded RNG source for all nondeterminism;
   save/load from day one.
2. **Keep rules away from the engine** — simulation as a plain library testable
   without opening the editor.
3. **Turn changes into commands** — every change is a replayable command, so the
   agent tests without recompiling.
4. **Give the agent text, not pictures** — profiler output as text; screenshots
   compared by similarity score, not fed raw. "Naively throwing screenshots at
   models can muddy their own sense of progress… its own form of context rot."
5. **Keep the loop to seconds** — "The faster the agent can run and check, the
   more it gets right."

Source: https://kylekukshtel.com/ai-harness-engineering-game-development-claude-code

### Verification is the highest-leverage practice (primary, Anthropic)
> "Give Claude something it can run that comes back pass or fail… it makes the
> change, runs the check, and if something broke it reads the output and fixes it
> before running the check again."

Escalation ladder: prompt instruction → `/goal` checker → `Stop` hook (exit 2 sends
it back) → fresh `/code-review` subagent that hasn't seen your reasoning.
Always ask for evidence: the command and its output, or the screenshot.
Source: https://code.claude.com/docs/en/best-practices.md

### Plan first, then implement (primary, Anthropic)
Interview until the spec could be written, write it to `SPEC.md`, then **start a
fresh session** to build from it "so the build begins with a clean context and a
written definition of done. It's also the file you'll point the reviewer at later."

### Project instruction file
Claude Code reads `CLAUDE.md`, and `AGENTS.md` in its place. Keep under 200 lines;
only write what can't be derived from the repo.
Source: https://code.claude.com/docs/en/memory.md

A concrete game template (secondary, Get Playtests):
```markdown
- Pitch: A ship dodges asteroids. One hit ends the run.
- Stack: Vite + Phaser 4. Run with `npm run dev`. Build with `npm run build`.
- Controls: Arrow keys or WASD move. Space fires. R restarts.
- Rules: One change per request. Do not add libraries without asking.
  All tuning numbers live in `src/config.js`.
  Use the seeded random function in `src/rng.js`, never `Math.random`.
- Done means: the game boots, a full run can be played, and the smoke test passes.
- Lessons: (add a line here every time the agent repeats a mistake)
```

### One change per prompt, commit discipline (secondary, consistent across sources)
- Vague: "Make the controls better." Specific: "On the second jump the player clips
  into the floor tile at the left edge of level 1. Fix it so the player always
  lands on top of the tile, then tell me what caused it."
- "Commit every version that plays. When an attempt goes sideways, **roll back
  instead of asking the agent to untangle its own mess**."
- "If two corrections in a row fail, start a fresh session with a sharper prompt."
- One feature, one branch, one agent; `git worktree` to give parallel agents
  separate folders; Git LFS for binaries.

Sources: https://getplaytests.dev/guides/how-to-vibe-code-a-game · https://ai-game.dev/blog/vibe-coding-games

---

## 5. Multi-agent orchestration

### Claude Code subagents and agent teams (primary)
- Subagents run in their own context window with a custom system prompt, specific
  tool access, and permission rules. Startup context is fresh: no conversation
  history, no already-invoked skills, no already-read files.
- **Subagent descriptions consume main-context tokens; >15,000 tokens across
  subagents triggers a startup warning** — move detail into each system prompt.
- Delegate when: independent work, noisy output you'll never reference, an
  independent reviewer, or a narrow tool set (reviewer with Read/Grep/Glob).
- Agent teams: "use significantly more tokens than a single session… token usage
  scales with the number of active teammates."
- **"Two teammates editing the same file leads to overwrites. Break the work so
  each teammate owns a different set of files."**
- Size tasks: too small = coordination overhead exceeds benefit; just right =
  self-contained units with a clear deliverable. 5–6 tasks per teammate; start
  with 3–5 teammates. Start with research and review.
- Teammates don't inherit the lead's history → put task detail in the spawn prompt.
- Limits: no nested teams, fixed lead, one team per session, `/resume` doesn't
  restore in-process teammates, task status can lag and block dependents.
- Antidote to anchoring: "Have them talk to each other to try to disprove each
  other's theories."
- Cache gotcha: "An in-process teammate's requests fall outside the main
  conversation's cache TTL bucket, so its cache holds for five minutes by default…
  set `subagentPromptCacheTtl` to `1h`."
Sources: https://code.claude.com/docs/en/sub-agents.md · https://code.claude.com/docs/en/agent-teams.md

### OpenAI (primary)
"Use subagents for independent tasks… **Keep short tasks and dependent steps in
the main agent. Agents that edit the same files must coordinate their changes.**"
Enable with `multi_agent: { enabled: true, max_concurrent_subagents: 2 }`.
Source: https://developers.openai.com/api/docs/guides/agents-api/multi-agent

### Prior art worth reading
- **superharness** — multi-agent coordination across Claude Code/Codex/Gemini/OpenCode/Pi;
  SQLite-backed shared contract; queue-based delegation; task lifecycle with
  handoffs so another session can pick up where the last stopped; explicit
  "Prevent Overlaps: Different agents won't edit the same files at the same time";
  auto-archives stale tasks, auto-fails deadlines. **Closest prior art to an
  orchestrator/worker split with task lifecycle.**
  https://github.com/artificemachine/superharness
- **GameStudio** — 55 subagents / 182 skills / 13 hooks; harness-neutral canonical
  `.agents/` with per-harness adapters (`AGENTS.md`, `.codex/`, `.cursor/rules/`);
  7-phase pipeline with director gates; verification-driven development.
- **everything-game-dev-code** — 42 agents / 51 commands / 86 skills;
  planner → design/tech lead → implementation → reviewer/QA → docs.

---

## 6. Token and cost economics

### Anthropic (verified, USD per MTok)

| Model | Input | 5 m write | 1 h write | Cache hit | Output |
|---|---|---|---|---|---|
| Fable 5.2 | $8 | $10 | $16 | $0.20 (0.025×) | $40 |
| Opus 5.5 | $4 | $5 | $8 | $0.20 (0.05×) | $20 |
| Sonnet 5.5 | $2 | $2.50 | $4 | $0.10 (0.05×) | $10 |
| Haiku 5.5 (≤100k) | $0.10 | $0.125 | $0.20 | $0.01 (0.1×) | $0.50 |

Multipliers: 5-minute write = **1.25×**, 1-hour write = **2×**, cache read =
**0.1×** base input (0.025× on Fable/Mythos 5.1/5.2; 0.05× on Opus 5.5 / Sonnet 5.5).
Source: https://docs.anthropic.com/en/docs/about-claude/pricing

### OpenAI (verified)
Cached input 0.1× standard (0.05× on Astra/Sol/Terra); cache write 1.25× for the
default 30-minute lifetime, 2.5× for a 12-hour minimum. **Batch = 50% of standard.**
"At the 0.1× read rate with 30-minute writes, writing a prefix once and fully
reusing it once costs 1.35× its ordinary input cost, compared with 2× for
processing it twice without caching."
Source: https://developers.openai.com/api/docs/guides/prompt-caching

### Cache mechanics that drive prompt layout (verified)
- Prefix order is `tools → system → messages`. Each level invalidates itself and
  everything after it. **Changing tool definitions invalidates the entire cache.**
- "Cache writes occur only at your breakpoint"; reads look backward up to 20 blocks.
- Common mistake: putting the breakpoint on content that changes every request
  (timestamps, per-request text) so the prefix hash never matches. Put stable
  content first, variable content last, breakpoint at the end of the stable region.
- Minimum cacheable prefix exists per model; "expanding the cached content to reach
  the threshold is often worthwhile."
- Claude Code's `/usage` shows a "Prompt cache (main)" line: requests, % of input
  from cache, misses with likely cause, warm/cold TTL.
Source: https://platform.claude.com/docs/en/build-with-claude/prompt-caching.md · https://code.claude.com/docs/en/costs.md

### MiniMax Code specifics (verified, read directly)
- **M4 defaults to a 400K context window; M3.1 Flash to 512K.** The 400K window
  saves **60–75% of quota** versus 1M. 1M shows a "Higher usage" hint.
- Two-stage loss-aware compaction: Stage 1 archives bulky tool outputs to local
  files once cumulative tool-result text exceeds **256 KiB**, protecting the latest
  5 complete tool rounds, every error result, and control states — zero
  summarization loss, no LLM call. Stage 2 triggers a structured 8-section
  checkpoint at 95% of remaining capacity: **285K (71.25%)** for a 400K window
  (hard cap 380K), **828.4K (82.84%)** for 1M (hard cap 950K).
- The 8-section handoff: Goal, Constraints & Preferences, Completed Work, Current
  State, Blockers, Key Decisions, Pending User Asks, Critical Context & Relevant
  Files. Failed approaches are logged so they aren't retried.
- Four deterministic host backstops appended verbatim after the summary: Todo &
  Plan state; subagent/background task states; latest typed user requests; local
  paths to pre-compaction JSONL transcripts and archived tool outputs.
- **Prefix cache binds to model + reasoning level.** "Switching levels mid-thread
  forces a full-price recompute of your entire history."
- **Runaway over-thinking bills 5–8× the visible reply in output tokens.** M4 has a
  128K single-turn output cap shared across thinking + reply + tool calls.
- Reasoning levels: low / medium / high / xhigh / max. `medium`/`high` match `max`
  quality on simple and standard tasks at far lower spend. **"Select `max` directly
  from turn 1 for 3D, game development, and your hardest engineering challenges."**
- Pairing: M4 handles planning and pre-commit review; M3.1 Flash handles scouting and
  implementation. Escalate reasoning level first, then advisor, then switch model.
  "Switch once per stage, protect your cache."
Sources: https://agent.minimax.io/docs/code/get-started/context-and-compaction.md · https://agent.minimax.io/docs/code/get-started/thinking-and-effort.md · https://agent.minimax.io/docs/code/get-started/model-pairing.md · https://platform.minimax.io/docs/m-plan/model-pairing-guide.md

### Other levers (verified)
- Model routing: "Start with Opus for most coding… switch to Sonnet… for lighter,
  well-scoped tasks. For simple subagent tasks, specify `model: haiku`."
- Context hygiene: `/clear` between unrelated tasks; `/compact` with focus
  instructions; custom compaction instructions in `CLAUDE.md`.
- Retrieval over dumping: MCP tool definitions are deferred by default; prefer CLI
  tools over MCP servers ("still more context-efficient… don't add any per-tool
  listing").
- Hooks to shrink context: a PreToolUse hook filtering a 10,000-line log to matching
  lines cuts "context from tens of thousands of tokens to hundreds."
- Cost caps: `--max-budget-usd`, `--max-turns`, `--model`, `--allowedTools`,
  `--output-format json`.
- OpenAI: Batch 50%; background/extended-completion windows 30–40% below Standard;
  `reasoning_effort` control.

---

## 7. Netcode knowledge worth encoding as agent context

From the GameForge "Game Multiplayer (Grade A)" skill (secondary, internally
consistent, not independently validated):

1. **Decide before gameplay code** — "Retrofitting multiplayer into a finished
   single-player game usually means rewriting the gameplay layer."
2. **Clients send intent; the authority decides outcomes.** "Scores, damage,
   inventory, currency and purchases are never accepted from a client."
3. **Simulate on a fixed tick**, independent of render frame rate; rendering
   interpolates between ticks.
4. **Design for the bad network** — develop with simulated latency and loss on.
   "A useful default is 100–200 ms round trip with 1–3% loss (rule of thumb, not a
   standard)."
5. **Bandwidth is a budget** — count bytes per entity per tick before choosing
   send rates.
6. **No secrets in the client** — "Everything shipped to a player is readable."
7. **Every handler validates** — sender identity, authority, rate, ranges, state
   preconditions, every time.
8. **Pick the boring stack** — custom transport only when profiling proves you must.
9. **Friends before strangers** — matchmaking needs player density; lobbies/invites
   suit indies.
10. **Plan the end** — how the game stays playable if servers close.

### Game type → sync model → tick rate

| Case | Topology | Sync model | Tick |
|---|---|---|---|
| Turn-based | relay | command log | — |
| Co-op PvE 2–4 | listen server | snapshot interpolation + local prediction | 20–30 Hz |
| Competitive action | dedicated authoritative | prediction/reconciliation + server-side lag compensation | 30–60 Hz |
| Fighting, 1v1 | P2P | rollback (GGPO-style), small input delay | 60 Hz fixed |
| RTS, many units | P2P or relay | deterministic lockstep, inputs only | 10–20 Hz turns |
| MMO-lite | dedicated | interest management + snapshot interpolation | 10–20 Hz |

### The determinism trap (encode verbatim)
> "Floating-point results can differ across platforms, compilers and browsers.
> Simon Willison's Battle Drones (Oct 2026) desynced replays because `Math.sin`/`Math.cos`
> differed between Chrome and Safari, fixed with custom functions. Lockstep and
> rollback need fixed-point or carefully controlled math, plus per-tick state
> checksums to detect desync."

### The prompt that works (verbatim)
> "Implement player movement as server-authoritative: the client sends inputs with a
> sequence number at 30 Hz, predicts locally, and reconciles from server snapshots
> by replaying unacknowledged inputs. The server clamps speed and rejects inputs
> older than 1 s. Add a debug overlay showing RTT, last acked input and correction
> distance. Test with 120 ms latency and 3% loss and report correction distances
> before saying done."

### Guardrails against vibe debt
- Put the **authority map** in the project's `CLAUDE.md`/`AGENTS.md`.
- Reject diffs that move logic from server to client "to fix lag"; fix lag with
  prediction.
- Reject any client code holding an API key, database service key, or bot token.
- One protocol definition (schema file) shared by client and server; no ad hoc JSON.
- After each networking change, run a multi-client session under simulated latency
  before commit.

Source: https://www.skillsdirectory.com/skills/alterlab-ieu-game-multiplayer

### Game feel (secondary)
A diagnostic method, not a juice checklist: "Treat it as a measured chain, not a
checklist of shake, flash, freeze, particles, and sound." Freeze one mechanic and
context; capture the baseline chain `intent → device event → input read →
simulation decision → state change → rendered motion → feedback channels → return
to control`; name the first weak link; design one controlled variant changing the
earliest causal variable. Hard constraints: "Camera shake moves a visual camera
layer, not the authoritative body. Hit pause must not duplicate actions, deadlock
scaled timers, violate multiplayer authority, or discard buffered input. Every
transient effect must return to a known rest state."
Source: https://www.skillsdirectory.com/skills/akillness-game-feel

---

## 8. 3D asset generation and rigging

### Generation is commodity (verified)

| Service | Endpoint | Formats | Polycount | Rigged output |
|---|---|---|---|---|
| **Meshy** | `api.meshy.ai`, `POST /openapi/v2/{text-to-3d,image-to-3d,multi-image-to-3d,rigging,rigging/check,animations}` | glb, obj, fbx, stl, usdz | `target_polycount`, `decimation_mode`, quad/triangle topology | Yes |
| **Tripo** | `openapi.tripo3d.ai/v3`, `/v3/generation/{text,image,multiview}-to-model`, `/v3/animations/{rig,rig-check,retarget}` | GLB default, FBX; up to 2M polys | fine-grained face limit | Yes |
| **Rodin** | `api.hyper3d.com/api/v2/rodin` | GLB, FBX, OBJ, USDZ, STL | up to 2M | Not documented |
| **Sloyd** | `api-dashboard.sloyd.ai` | GLB/OBJ/3MF | ≥500K = +10 credits | No (animation "soon") |
| **Local** | Hunyuan3D-2.1 FastAPI `/generate` | glb | `face_count` default 40000 | No |

Meshy details: `target_polycount` range depends on mesh builder (remeshed
100–300,000 default 30,000; smart-topology 100–30,000 default 15,000); textures
2K/4K/8K; `enable_pbr`; credits 20 mesh / 30 @2K / 35 @8K; **rig 5, rig-check 1,
animation 3/action**. Meshy ships a CLI, remote MCP, local MCP, and `llms-full.txt`.
Tripo ships official SDKs including a **Rust SDK `tripo3d-sdk`**; API v2 shut down
31 Oct 2026, SDK 1.x uses v3.

### Rigging is not commodity
- **Meshy rigging:** `animation_type` biped|quadruped; `skeleton_template` =
  meshyrig|mixamo|ue5_mannequin|max_biped|unity_humanoid|maya_human_ik|
  blender_rigify_basic_human|cc5_hd_neutral_base|daz_genesis9; `include_fingers`;
  **hard cap 380,000 triangles**; model must face **+Z**; every rig returns
  Walking + Running.
- **Tripo rigging:** `rig_type` biped/quadruped/hexapod/octopod/avian/serpentine/
  aquatic/others; `spec` bone naming (tripo/mixamo/actorcore/unity/unreal/vrm).
- **MeshyRig** (Oct 2026) — a VLM agent drives a geometry engine at three levels:
  templates, skeleton primitives, custom algorithms in a sandbox. Validates skeleton
  hierarchy, skinning weights, pose deformation, animation plausibility; **skeleton
  validation failures block export**; the human confirms the skeleton *before* weight
  computation. Case studies: pig (34 joints, 12 clips), tank (125 joints, 0.8% track
  slip), mech (41 joints; interpenetration 92→28 triangles on Stomp via CCD IK).
  Admitted limits: experimental, residual interpenetration.
- **UniRig** (Tsinghua + Tripo, SIGGRAPH'25, MIT) — open skeleton + skinning
  prediction; the lineage behind Tripo's rig API.
- **Blender MCP** — `ahujasid/mcp-for-blender`: socket server inside Blender
  (port 9876) + stdio MCP server; object manipulation, materials, **visual
  verification** (multi-angle/wireframe/X-ray/animation-strip), AI writes Blender
  Python directly. **The addon socket has no authentication — keep it on localhost.**
  `nirholas/blender-mcp` is headless with no GUI/add-on.
- **Mixamo ceiling:** bipedal humanoids only; needs distinguishable head/body/limbs,
  neutral pose, centered at origin, no floating parts.
- **Realistic ceiling:** auto-rigging is reliable for humanoids and common
  quadrupeds; everything else needs the agent loop and still ends with human
  confirmation. Weight quality on AI-generated meshes is the common failure — weld
  before binding.

### Benchmark reality check
**3AGameFactory-GameBench** (arXiv 2612.01413; 60 specs, 4 engines, 12 genres):
Tripo edges Meshy on requirement compliance and reference fidelity; Meshy wins
intrinsic quality. **Motion is the weak link — all four agent×backend configurations
score below the midpoint of 1–5.** Refinement shows "animations may have incorrect
skeleton bindings" and texturing as the worst category. Conclusion: "high-quality
standalone assets do not guarantee playability."

Sources: https://docs.meshy.ai/en/api/v2/text-to-3d · https://docs.meshy.ai/api/v2/rigging · https://developers.tripo3d.ai/en/docs/animations-rig · https://huggingface.co/blog/meshy-ai-team/meshyrig-agent-driven-rigging · https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1

---

## 9. Desktop stack (verified versions, read from registries Dec 2026)

### GUI framework
| Framework | Version | Verdict |
|---|---|---|
| **Tauri v2** | `tauri` 2.13.1 | **Chosen.** Only realistic path to a polished multi-pane IDE UX without reimplementing docking, theming, virtualized trees. WebView2 required (preinstalled Win10 1803+/Win11). |
| gpui | 0.3.0 (2026-12-09) | Genuinely standalone and Windows-native (DirectX 11), Apache-2.0 — but pre-1.0, breaking changes, no MSRV guarantee, no ready-made docking. |
| egui/eframe | 0.38.0 | Good fallback for a simpler tool, not a multi-pane IDE. |
| iced | 0.14.0 (2025-12-07) | ~14.5-month release gap. Avoid. |
| Slint | 1.19.1 | No dockable panels; "not in our short term roadmap." Avoid. |
| Dioxus desktop | 0.7.10 | wgpu/Freya renderers still experimental. |

### 3D viewport
**three.js 0.187.0** (MIT) in the webview. `GLTFLoader` returns `gltf.animations`
and skinned meshes; `AnimationMixer` + `SkeletonUtils` cover playback. Rust ships
GLB bytes over `tauri::ipc::Channel<InvokeResponseBody>` → JS `ArrayBuffer`.
Core bundle ~186 KB gzip (addons not included — **total unverified**).

Native `wgpu` 31.0.1 + `gltf` 1.4.1: the `gltf` crate is a **parser only** — GPU
skinning, morph targets, animation blending and PBR shading are yours to write.
Weeks of work. Only justified for heavy scenes.

**Windows caveat:** Tauri's webview background API ignores alpha on Windows 7 and
replaces any alpha ≠ 0 with 255 on Windows 8+ — a transparent 3D viewport over
native UI is not possible. The viewport must be opaque. Fine for this design.

### Code view
**CodeMirror 6** (`@codemirror/view` 6.44.3 + per-language packages) — far lighter
than Monaco (0.58.0), sufficient for viewing plus light editing. Native fallback
would be `syntect` 5.3.0 or `tree-sitter-highlight` 0.27.2.

### Process orchestration
`tokio` 1.54.2 + `process-wrap` 11.1.0; **`win32job` 2.1.0** for Windows job
objects (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) so orphaned grandchildren die with
the app. `portable-pty` 0.9.0 (ConPTY, from WezTerm) only if a real terminal view
ships — stable but quiet since Feb 2025. `notify` 9.0.0 for file watching.

### Storage and IPC
`rusqlite` 0.44.0 (bundled SQLite) for the studio DB; `redb` 5.0.1 for
high-churn cache. **Do not use `sled`** (alpha, dormant since 2024-10-11).
Tauri v2 IPC: `invoke` for request/response, `emit`/`listen` for state changes,
`Channel` for ordered streaming including binary payloads.

### Packaging
Tauri bundler: NSIS (`-setup.exe`) and WiX v3 MSI. WebView2 install modes:
`downloadBootstrapper` (default, 0 MB, needs internet), `embedBootstrapper`
(~1.8 MB), `offlineInstaller` (~127 MB), `fixedVersion` (~180 MB).
Auto-update via `tauri-plugin-updater` 2.14.1 (signature verification cannot be
disabled). No MSIX target in Tauri's bundler; Microsoft documents a first-party
`winapp` CLI workflow for Tauri → MSIX. winget via a `microsoft/winget-pkgs` PR.
**Buy an OV code-signing cert early** — SmartScreen reputation accrues per file,
and EV no longer buys instant trust since 2024.

---

## 10. Probe results — this machine (13 Dec 2026)

| Item | Result |
|---|---|
| Rust toolchain | Was absent → installed via rustup: **cargo/rustc 1.100.1**, host `x86_64-pc-windows-msvc` |
| Node / npm | v22.22.0 / 10.9.4 (`C:\nvm4w\nodejs`) |
| git | present |
| **Claude Code** | Installed in a per-user directory. An installed CLI can still require a fresh sign-in. |
| **Codex** | The packaged desktop app provided no CLI on PATH. Installing the CLI separately made it discoverable. |
| **MiniMax Code** | The desktop app and connector tools were present. The agent CLI needed a separate install. |
| Gemini config | The settings directory existed even though the binary was missing from PATH. |

---

## 11. Prompt craft for assets (verified against vendor docs, 13 Dec 2026)

### The four-part formula for a 3D model prompt
Meshy's official prompting guide: an effective prompt combines four parts,
`[Subject] + [Material/Texture] + [Art Style] + [Technical Constraints]`, with the
example *a medieval knight's helmet with scratched iron surface in dark fantasy art
style, low-poly, game-ready asset*. The same page adds that a longer prompt is not
always better and that the first words carry the most weight.
Source: https://docs.meshy.ai/en/webapp/guides/prompting

Meshy's own tutorial lists twelve rules: put key details first; describe one object,
not a scene; stick to three to six core details; name real materials; use style
references; state technical constraints such as `low-poly`, `game-ready` or a face
budget like `5000 faces`; cut empty adjectives; do not stack materials; avoid
non-physical elements such as smoke, glitter or magic energy; write exclusions into
the prompt; specify T-pose or A-pose for a character you plan to rig; iterate.
Source: https://www.meshy.ai/tutorials/3d-prompt-guide

Tripo's Studio guide asks for five kinds of information: object identity, major
structure, materials, style and exclusions. It says to describe structure before
style, to mention the pose for characters (standing T-pose), and not to over-describe:
five to ten key attributes rather than fifty adjectives. Its FAQ says English produces
the best results.
Source: https://www.tripo3d.ai/product-doc/studio/model-generation/text-to-3d

Tripo's troubleshooting tutorial uses a slightly different order: subject, then key
parts and materials, then style, then the intended use if it affects the shape.
Source: https://www.tripo3d.ai/tutorials/text-to-3d-troubleshooting-guide

### Exclusions are tool-specific — do not generalise
Meshy's docs say to exclude unwanted elements by writing a negative phrase into the
prompt (`no background elements`, `without floating particles`, `no text or labels`).
Meshy's Help Center prompt guide says the opposite: negative prompts are not
supported, and positive descriptors should be used instead. Tripo's API has a separate
`negative_prompt` field. Any prompt pack has to branch on the tool.
Sources: https://docs.meshy.ai/en/webapp/guides/prompting ·
https://help.meshy.ai/en/articles/11972484-meshy-prompt-guide-best-practices-and-templates-by-asset-type ·
https://developers.tripo3d.ai/en/docs/generation-text-to-model/p

### Limits that shape the prompt
| Tool | Prompt limit | Budget control | Notes |
|---|---|---|---|
| Tripo text-to-model | 1024 characters, `negative_prompt` 255 | `face_limit`: P1-20260311 50–20,000; P2-20260801 48–50,000 triangles, 48–25,000 with `quad=true` | API asks for shape, material, style and scale |
| Roblox `generate_mesh` | text **or** image, not both | `maxTriangles`, `size`, `segmentation` auto / none / explicit with up to 8 `partNames` | a selected Part is used as the bounding box |
| Roblox Prompt-to-Avatar | text | — | see the avatar formula below |
| Meshy 7.5 text-to-3D | 600 characters (secondary source) | remesh 100–300,000 faces, default 30,000 | source is a partner's model page, not Meshy |

Sources: https://developers.tripo3d.ai/en/docs/generation-text-to-model/p ·
https://create.roblox.com/docs/studio/mcp ·
https://create.roblox.com/docs/assistant/guide ·
https://help.scenario.com/articles/5709143930-meshy-the-essentials

### Avatars and rigging
Roblox's Prompt-to-Avatar guidance gives a formula: `<style anchor>, full body,
<proportions>, <character>, <outfit, top to bottom>, <2–3 colors and one accent>`.
It says to open with a style anchor and proportions because style words steer the
result more than anything else, to watch for build and face words that fight the
anchor, that long prompts work but early details can fade, and to retry the same
prompt before rewriting it when a 3D build fails.
Source: https://devforum.roblox.com/t/studio-beta-generate-game-characters-with-prompt-to-avatar/4964945

Rigging inputs are narrower than generation inputs. Section 8 records Meshy's hard cap
of 380,000 triangles, the +Z facing requirement and the skeleton templates; the prompt
side of that is the pose line (T-pose or A-pose) plus a single welded mesh with no
floating parts. Roblox's `generate_avatar` takes a text prompt and returns a rigged R15
avatar; `generate_animation` takes a text prompt with a duration of up to 10 seconds in
the official page.
Sources: https://docs.meshy.ai/api/v2/rigging · https://create.roblox.com/docs/studio/mcp

### Workflow change worth re-checking
Meshy's Help Center says the Text to 3D tab was retired on 31 October 2026 and that
text-to-3D now happens in Meshy Agent, which generates an image first and then the
model. That is the web app; whether the `/openapi/v2/text-to-3d` endpoint in section 8
is still served was not verified.
Sources: https://help.meshy.ai/en/articles/9996858-how-to-use-meshy-text-to-3d ·
https://help.meshy.ai/en/articles/11972484-meshy-prompt-guide-best-practices-and-templates-by-asset-type

| OpenCode | absent |
| **Roblox Studio MCP** | **`%LOCALAPPDATA%\Roblox\mcp.bat` present** |
| Unity | `C:\Program Files\Unity` and `Unity Hub` present |
| WebView2 | Runtime 158.0.4370.61 present |

**Detection lesson:** PATH probing alone is insufficient. Both Codex and MCode are
installed as packaged desktop apps with no CLI on PATH. The detection registry must
also check packaged-app locations, MSIX packages (`Get-AppxPackage`), and config
directories, and must distinguish "app installed" from "CLI drivable".

## 12. Shader authoring (verified against vendor docs, 13 Dec 2026)

### three.js
- `ShaderMaterial` is "A material rendered with custom shaders. A shader is a small program written in GLSL". Built-in attributes and uniforms are passed to the shaders along with the code; `RawShaderMaterial` is the one that does not prepend them. Both work only with `WebGLRenderer`.
- Uniforms are `{ value }` definitions and are refreshed on every frame. Fog needs `UniformsUtils.merge([UniformsLib['fog'], ...])` and `fog: true`.
- `glslVersion` is typed `GLSL1 | GLSL3`; the source initialises it to `null`.
- Colour space is a shader chunk, not automatic: `colorspace_fragment` is exactly `gl_FragColor = linearToOutputTexel( gl_FragColor );`. `colorspace_pars_fragment` supplies `LinearTransferOETF`, `sRGBTransferEOTF` and `sRGBTransferOETF`. `WebGLRenderer` defaults to sRGB output.
- Tone mapping runs only under `#if defined( TONE_MAPPING )`.
- In the installed three.js 0.187 (`src/renderers/webgl/WebGLProgram.js`), every `ShaderMaterial` source is compiled as `#version 300 es` with `#define varying in`, `layout(location = 0) out highp vec4 pc_fragColor; #define gl_FragColor pc_fragColor`, `#define texture2D texture`, and the built-in uniforms `viewMatrix`, `cameraPosition` and `isOrthographic` in the fragment stage (the matrices and `position`, `normal`, `uv` in the vertex stage). The Shader tab mirrors this prefix so that its compile check agrees with three.js.

Sources: https://threejs.org/docs/pages/ShaderMaterial.html · https://threejs.org/docs/pages/RawShaderMaterial.html · https://github.com/mrdoob/three.js/blob/dev/src/renderers/shaders/ShaderChunk/colorspace_fragment.glsl.js · https://github.com/mrdoob/three.js/blob/dev/src/renderers/webgl/WebGLProgram.js

### Unity
- A `Shader` wraps Properties, one or more SubShaders, an optional custom editor and a Fallback; URP, HDRP, custom SRP and Built-in are all supported.
- HLSL programs are written inside a `Pass` block, introduced with the `HLSLPROGRAM` directive.
- A minimal URP shader needs `Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" }`, `#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"`, `TransformObjectToHClip` and `half4 frag() : SV_Target`. With Depth Priming Mode enabled on the URP asset, that minimal shader renders opaque objects as invisible.
- SRP Batcher: every material property in a single constant buffer named `UnityPerMaterial`, and no `MaterialPropertyBlock` on the object.
- Performance guidance for custom shaders: watch texture bandwidth, buffer bandwidth and ALU cost; use math instead of sampling textures, pack textures, keep mipmaps.

Sources: https://docs.unity3d.com/6000.0/Documentation/Manual/SL-Shader.html · https://docs.unity3d.com/6000.0/Documentation/Manual/SL-ShaderPrograms.html · https://docs.unity3d.com/6000.0/Documentation/Manual/urp/writing-shaders-urp-basic-unlit-structure.html · https://docs.unity.com/en-us/engine/6000.0/manual/analysis/graphics-performance-profiling/in-urp/reduce-draw-calls-urp/srpbatcher/srpbatcher-materials · https://docs.unity3d.com/6000.0/Documentation/Manual/SL-ShaderPerformance.html

### Roblox
- No creator-facing shader API appears in the documentation. The materials page says base material shaders work differently from the `MaterialVariant` shader, "so you can't create custom materials that look exactly like base material". The documentation index lists no page with "shader" in its name.
- `MaterialVariant` objects only work as descendants of `MaterialService`; `SurfaceAppearance` applies PBR maps to a single `MeshPart`.
- Studio MCP `generate_material` "Generates a custom material variant. Returns the base material and material variant name to apply to parts." It makes a variant, not shader code.

Sources: https://create.roblox.com/docs/parts/materials · https://create.roblox.com/docs/reference/engine/classes/MaterialVariant · https://create.roblox.com/docs/reference/engine/classes/SurfaceAppearance · https://create.roblox.com/docs/studio/mcp

### What a shader prompt has to state
Neither Anthropic nor OpenAI publishes shader-specific prompt guidance; the general guidance applies: be clear and direct, be specific about the output format and constraints, give the context the model needs, and include examples (Anthropic suggests three to five). The engine fields the documentation makes mandatory are therefore what a prompt has to name: the GLSL version, uniform names and types, the colour-space chunk, the tone-mapping define, the URP pipeline tag and `Core.hlsl` include, the `UnityPerMaterial` CBUFFER, and the target platform.

Sources: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices · https://platform.openai.com/docs/guides/prompt-engineering

### Portability
MDN WebGL best practices (a secondary source): an `int` passed between shaders must be `highp` to be 32-bit; iOS requires `highp sampler2D` for float textures; `highp float` support in WebGL 1 fragment shaders is optional; using `highp` unconditionally in fragment shaders prevents content from working on some older mobile hardware.

Source: https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices

### Conflicts
- The three.js documentation restricts `ShaderMaterial` and `RawShaderMaterial` to `WebGLRenderer`, while the official TSL wiki describes TSL as keeping the renderer agnostic.
- The `glslVersion` documentation lists only `GLSL1 | GLSL3`; the source default is `null`.

### Not verified
- Whether `NodeMaterial` requires `WebGPURenderer`.
- Any `ShaderMaterial.precision` property: absent from the documentation page and from the source. Do not assert it exists.
- GLSL ES 3.00 body rules: the specification PDF could only be read as far as its table of contents.
- A statement in those words that Roblox does not support custom shaders; the documentation only says what is quoted above.

## 13. 2D art: sprites, pixel art and textures (verified against vendor docs, 13 Dec 2026)

### Sprite sheets
- Unity: Sprite Mode must be `Multiple` to divide a texture into several sprites. `Automatic` slicing needs transparent pixels between the sprites; `Grid By Cell Size` slices equal cells. Sprite Atlas `Padding` "Sets how many pixels Unity uses between individual sprites. The default value is 4", and `Alpha Dilation` expands edge colours into the transparent area.
- Godot: `Sprite2D.Hframes` and `Vframes` are "the number of horizontal and vertical frames in your sprite sheet"; `AtlasTexture.filter_clip` is "clipped to avoid bleeding of the surrounding texture pixels".
- Roblox: "Sprite sheets can be implemented through the use of `ImageRectOffset` and `ImageRectSize`".
- Aseprite CLI: `--sheet-type`, `--border-padding`, `--shape-padding`, `--extrude`, and `--data` with `--format json-hash`.
- Tiled: tilesets support a margin around tiles and spacing between them, for images "that have extruded the border pixels of each tile to avoid color bleeding".

Sources: https://docs.unity.com/en-us/engine/6000.0/manual/unity2d/sprite/import-images-sprites · https://docs.unity3d.com/6000.0/Documentation/Manual/sprite/sprite-editor/sprite-editor-window-reference.html · https://docs.unity3d.com/6000.0/Documentation/Manual/class-SpriteAtlas.html · https://raw.githubusercontent.com/godotengine/godot-docs/master/tutorials/2d/2d_sprite_animation.rst · https://create.roblox.com/docs/reference/engine/classes/ImageLabel.md · https://aseprite.org/docs/cli/ · https://doc.mapeditor.org/en/stable/manual/editing-tilesets/

### Pixel art
- Nearest filtering: Unity `TextureImporter.filterMode`; Godot `TEXTURE_FILTER_NEAREST` "reads from the nearest pixel only"; Roblox `ImageLabel.ResampleMode` `Pixelated` "preserves the sharp edges".
- Godot: `Detect 3D` compression damages pixel art; import it lossless.
- Scaling in code: Pillow `Resampling.NEAREST` "Pick one nearest pixel from the input image"; canvas `imageSmoothingEnabled` has to be turned off.
- Roblox textures: png, jpg, tga, bmp, "up to 4096×4096"; UVs "must be created within a 0:1 space".

Sources: https://docs.unity3d.com/6000.0/Documentation/ScriptReference/TextureImporter-filterMode.html · https://raw.githubusercontent.com/godotengine/godot/master/doc/classes/CanvasItem.xml · https://raw.githubusercontent.com/godotengine/godot-docs/master/tutorials/assets_pipeline/importing_images.rst · https://create.roblox.com/docs/reference/engine/classes/ImageLabel.md · https://pillow.readthedocs.io/en/stable/handbook/concepts.html · https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/imageSmoothingEnabled · https://create.roblox.com/docs/en-us/art/modeling/texture-specifications.md

### Texture and material prompts
- Tripo: prompt "up to 1024 characters. Describe shape, material, style, and scale"; `negative_prompt` up to 255 characters; `model_seed` — "same seed with the same input will produce an identical 3D mesh". Texture input is text, an image or images, and exactly one of them; a style image should be at least 256×256.
- Meshy retexture: "Generate new textures for an existing 3D model from a text prompt or reference images". A style input is required unless `image_style_url` or `multiview_image_urls` is sent; a style image is at most 20 MB and at least 32 pixels on each side; a `text_style_prompt` over the cap returns `400`.
- Roblox Studio MCP `generate_material`: "Generates a custom material variant. Returns the base material and material variant name to apply to parts."

Sources: https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard.md · https://developers.tripo3d.ai/en/docs/models-texture · https://docs.meshy.ai/en/api/text-to-texture · https://create.roblox.com/docs/studio/mcp

### Image generation
- OpenAI: size, quality, format, compression and background are output controls, with background "Transparent, opaque, or automatic". Documented limits: the model "can still struggle with precise text placement and clarity", "may occasionally struggle to maintain visual consistency for recurring characters or brand elements across multiple generations", and "may have difficulty placing elements precisely in structured or layout-sensitive compositions".
- Midjourney: `--ar` sets the aspect ratio (1:1 by default); `--seed` is "for testing and experimenting" and "Seeds are 99% identical in V8.X"; text is added "with double quotation marks"; Omni Reference keeps a character consistent.

Sources: https://developers.openai.com/api/docs/guides/image-generation.md · https://docs.midjourney.com/hc/en-us/articles/31894244298125-Aspect-Ratio · https://docs.midjourney.com/hc/en-us/articles/32604356340877-Seeds · https://docs.midjourney.com/hc/en-us/articles/32502277092109-Text-Generation · https://docs.midjourney.com/hc/en-us/articles/36285124473997-Character-Reference

### Conflicts
- Roblox texture specifications, on the same page: "up to 4096×4096 pixel texture resolutions (4K)" against "up to 1024×1024 pixel spaces for texture maps" under UV mapping. The page does not resolve the difference.
- Godot: the project setting `rendering/textures/canvas_textures/default_texture_filter` defaults to `1`, and `TEXTURE_FILTER_NEAREST` is `1` in `CanvasItem`; that the default is nearest is only visible by reading both files.

### Not verified
- Meshy's exact prompt character limit.
- Whether Meshy retexture exposes a negative prompt at all.
- Unity's default `maxTextureSize`.
- Any vendor guidance on limited palettes, palette ramps or silhouette readability.
- Aseprite's JSON field names.
