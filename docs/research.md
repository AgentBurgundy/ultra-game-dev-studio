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
| **Claude Code** | **2.1.330** at `C:\Users\Profe\.local\bin\claude.exe`; credentials files present, but a live probe returns `OAuth session expired and could not be refreshed` → **installed, not drivable until re-login** |
| **Codex** | Shipped as an **MSIX desktop app** `OpenAI.Codex_26.1209.2770.0_x64__2p2nqsd0c76g0` with no CLI on PATH; CLI added via `npm i -g @openai/codex` → **codex-cli 0.177.4**. `~/.codex` fully provisioned: `auth.json`, `config.toml`, `sessions/`. Config: `model = "gpt-6.2-astra"`, `model_reasoning_effort = "ultra"`, `service_tier = "priority"` |
| **MiniMax Code** | Shipped as a **desktop Electron app only** (`%LOCALAPPDATA%\Programs\MiniMax Code\MiniMax Code.exe`); CLI added via `npm i -g @minimax-ai/code` → **mcode 0.8.8**. `~/.minimax\bin` contains only `mcode-tools.cmd` (the connector CLI), not the agent CLI. `~/.minimax` has `config.yaml`, `agents/`, `sessions/`, `plugins/` |
| Gemini config | `~/.gemini` exists; no `gemini` binary on PATH |
| OpenCode | absent |
| **Roblox Studio MCP** | **`%LOCALAPPDATA%\Roblox\mcp.bat` present** |
| Unity | `C:\Program Files\Unity` and `Unity Hub` present |
| WebView2 | Runtime 158.0.4370.61 present |

**Detection lesson:** PATH probing alone is insufficient. Both Codex and MCode are
installed as packaged desktop apps with no CLI on PATH. The detection registry must
also check packaged-app locations, MSIX packages (`Get-AppxPackage`), and config
directories, and must distinguish "app installed" from "CLI drivable".
