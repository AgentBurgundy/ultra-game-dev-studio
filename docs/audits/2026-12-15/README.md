# Ultra Studio • 100 ways to improve the work of making games

Product audit · 15 December 2026 · [Source snapshot a677dd9](https://github.com/AgentBurgundy/ultra-game-dev-studio/tree/a677dd94af1b627c79c14c036ee402131272778d) · [Sortable backlog](backlog.csv) · [Reproduction script](checks.mjs) · [Blind comparison kit](pilot.md)

**Make “play the change” the reason to open Studio every morning.** Let a developer mark the instant a landing feels wrong, hand that moment to the right specialist, play the same jump after the fix, and keep the version they prefer. The useful unit of progress is an interaction the developer can try.

The clearest reason to start here came from your experience of seeing 17 of 18 assignments finished with nothing to play. The current app has since added package checks, recovery actions and verified frame handling. I found a narrower, current failure. With Studio’s selected Unreal package unchanged, changing the executable in an otherwise complete synthetic report to a different one still produced **QA passed**. See [#33](#u33). That makes it harder to trust every later comparison.

## A demo worth building

A teammate opens a courier game from yesterday. Studio offers the last good build, a new untested build and the one action that changed. She plays the jump, marks the frame where the foot slides and writes “Keep the six-frame takeoff. Fix this landing.” The animator gets the time, foot, clip and saved attempt. The sound designer continues working. Studio replays the jump and a deliberate miss, then shows which version lands sooner and whether the sound fired exactly once. She can keep either version, undo the change or give a friend a clean test build.

Start with the current three.js preview for a low-friction replay prototype and an Unreal package for a real native launch test. Prove those paths before promising equivalent replay across engines. Keep **Play**, **Compare**, **Annotate** and **Undo** useful with no provider connected.

## The first ten decisions

I prioritized costly mistakes, issues that affect many later steps and capabilities that could beat a direct coding session. Start with #33 and a small #31 prototype. Measure adoption before committing to the larger bets.

| Rank | Improvement | Why now |
| ---: | --- | --- |
| 1 | [#33 Stop QA from passing a different executable](#u33) | One changed path already fools the verdict. Comparing the two paths is a small, testable fix. |
| 2 | [#31 Make the first playable a real milestone](#u31) | Give the creator something playable before the production queue grows. |
| 3 | [#12 Resolve explicit engine switches before dispatch](#u12) | A wrong engine choice can invalidate an entire plan. |
| 4 | [#14 Apply “start it, but change X” as one decision](#u14) | Apply the last instruction while it can still prevent wasted work. |
| 5 | [#34 Prove the packaged game gives the player control](#u34) | Catch a packaged level with no player before declaring it usable. |
| 6 | [#39 Undo one Director build safely](#u39) | A reversible build makes ambitious changes easier to try. |
| 7 | [#41 Save ten seconds of play as a regression test](#u41) | One reusable attempt becomes the input to every later comparison. |
| 8 | [#42 Point to the bad frame and send one fix](#u42) | Let an artist communicate a precise defect without translating it into code. |
| 9 | [#51 Give every promised interaction a result](#u51) | Show which promise the game kept, missed or never tested. |
| 10 | [#50 Benchmark full games against a plain coding session](#u50) | Measure whether Studio produces games players prefer at equal effort. |

**Follow-up group** · [#01](#u01) · [#03](#u03) · [#05](#u05) · [#13](#u13) · [#15](#u15) · [#21](#u21) · [#24](#u24) · [#27](#u27) · [#32](#u32) · [#35](#u35) · [#37](#u37) · [#38](#u38) · [#43](#u43) · [#52](#u52) · [#53](#u53) · [#54](#u54) · [#61](#u61) · [#84](#u84) · [#91](#u91) · [#98](#u98)

**How to sequence the work**

1. **Protect the result.** Add #33, #52, #53 and #54 as regression cases first. Store the selected target on the job immediately. Add #32 for same-path replacements. Check #12 and #14 on both a saved plan and a plan still being written.
2. **Expose a playable checkpoint.** Pair #31 with #34. The desktop should distinguish source present, packaged, launched, player controlled and retry observed. If a check cannot run, keep its uncertainty visible. Let an artist continue unrelated work during a block.
3. **Make one revision repeatable.** Use #39, #41, #42 and #51 on a single ten-second route. A first version can accept a locally recorded clip and a manual replay before building deterministic engine adapters. #43 is the first tuning experiment once the route is stable.
4. **Decide whether to expand.** Run the comparison in #50 manually before automating it. If the team spends longer or players do not prefer the result, inspect where the advantage disappeared. Delay extra editors and additional engine adapters until at least one existing workflow earns repeat use.

## How to tell whether Studio beats a direct coding session

[Use these three briefs, revision requests and scoring sheets](pilot.md) to run the comparison before investing in an automated benchmark.

Use a matched trial rather than an internal score. Prepare three original briefs with identical starter files and controls. Try a timing-sensitive jump, a readable top-down dodge with a miss and retry, and an existing level with a camera obstruction. Run each through Studio and a direct coding session using the **same provider, model, effort, engine, assets, time cap and spend ceiling**. Repeat independently for a second provider if available. Keep live runs opt-in and show any cost that cannot be measured.

- **Record production effort.** From brief to first controllable build, count wall time, human interventions, retries and known cost. Include failed builds in the denominator. Log the exact build each reviewer received.
- **Watch play.** Give unaffiliated testers randomized A/B order with identical instructions. Hide tools and provider identities. Track unaided first success, voluntary retry, where players hesitate and which build they ask to keep. Allow a tie or rejection of both. Record counts and reasons.
- **Test a second change.** Deliver the same critique to each workflow. Measure time to replay the fixed moment and whether the previous pass still works. This is where persistent context should earn its cost.
- **Check return use.** Offer small teams a second unprompted session with their own project. Count how many choose Studio for the next revision and ask why the others leave. Treat a small pilot as directional. Report results by brief and provider, including incomplete pairs.

A reasonable trial target is **a higher share of playable deliveries, a blind preference for Studio on at least two of three briefs, and fewer manual interventions without higher known spend**. These are proposed decision criteria. No live model comparison or tenfold improvement is claimed.

## Evidence and boundaries

I reviewed the current source and compared the backlog with the [earlier 100 improvements](../../studio-quality.md). The existing tour, game pieces, background engine management, live plan amendments, asset comparisons, local player notes, scope checks and new worker approval switch are starting points. Each entry below describes what to change beyond those features.

- **12 probes** exercise existing TypeScript functions with in-memory fixtures. They show helper behavior at this commit. They do not simulate a full engine, model or commercial game.
- **3 interface observations** come from the local browser preview with mock data and an isolated Windows desktop harness capture. They describe specific states.
- **48 code-review findings** describe a current condition traced in the linked implementation. Impact on real users still needs confirmation.
- **37 product hypotheses** extend an existing surface or propose a new workflow. Source links identify the nearest starting point. User demand and implementation feasibility still need validation.

No live AI turns, private game assets, paid generation, user interviews or fresh native game runs were used for this audit. Test fixtures supply verified-path lists directly to the UI parser. They do not test PNG decoding or demonstrate a defect in the native image verifier.

### Repeat the findings

Use Node 22.6 or newer from the repository root at the audited revision with the accompanying script present.

```sh
node --experimental-strip-types docs/audits/2026-12-15/checks.mjs
```

The script prints observations. Its exit status only describes whether it ran. These are the observed results that future fixes should change.

| Probe | Result at a677dd9 | Related work |
| --- | --- | --- |
| P01 | Both matching and different reported Unreal executable paths returned QA passed. | [#33](#u33) |
| P02 | Three fixture paths plus “Motion: 1 clip exists” returned QA passed. | [#53](#u53) |
| P03 | One harmless line before PASS changed the verdict to Report ready. | [#52](#u52) |
| P04 | Prefixing “Please” made the comparison helper pick 9 instead of the cited 7. | [#54](#u54) |
| P05 | “Switch from Unity to Unreal” with Unity in history returned Unity from the conversation fallback. | [#12](#u12) |
| P06 | A tools-only index returned true for existing game and zero entry points. | [#09](#u09) |
| P07 | LatestSave.ts was grouped under Tests. No coverage suggestion appeared. | [#10](#u10) |
| P08 | Ten long scene paths produced unparsable JSON at the 1,300-character cut. | [#20](#u20) |
| P09 | The staging parser accepted a single .uasset. It cannot infer missing requirements on its own. | [#35](#u35) |
| P10 | A Unity fixture with a scene and a package-only writer was blocked on Builds/Windows. | [#27](#u27) |
| P11 | A 50-hit search returned the first 32 entries. | [#07](#u07) |
| P12 | The Unity text checker raised no issue for 1.0 followed by 1.00 on a constant scalar curve. | [#69](#u69) |

**UI1** · In the 960 × 600 Edge preview, edit the tour’s final dash message, return to the first page and choose rewind. The plan says rewind and the edited message still says dash. [#02](#u02) preserves the edit and surfaces the conflict.

**UI2** · In the desktop harness, inspect the paused HUD recovery scenario in `18-native-hud-recovery.png`. The header says “Build paused” while the composer says “The Director can start work.” [#05](#u05) aligns them.

**UI3** · In the preview’s Prompt library, inspect the main prompt and negative prompt fields. Both lack an associated label or ARIA name in that state. [#08](#u08) supplies the keyboard and assistive technology test.

## Backlog

**First** is the recommended top ten. **Follow-up** is a set of 20 supporting changes. **Queue** holds 42 useful improvements for a later pass. **Later** holds 28 more specialized or exploratory changes. There is no committed schedule. **S** means one bounded behavior, **M** spans multiple screens or layers, **L** requires substantial runtime, storage or integration work. Sizes are relative engineering judgments.

- [1–10 · The first hour](#area1)
- [11–20 · Director and revisions](#area2)
- [21–30 · Engine setup and export](#area3)
- [31–40 · Playable builds and recovery](#area4)
- [41–50 · Game feel and experimentation](#area5)
- [51–60 · Playtest evidence](#area6)
- [61–70 · Character art and animation](#area7)
- [71–80 · World, shader and sound tools](#area8)
- [81–90 · Providers, cost and trust](#area9)
- [91–100 · Team handoff and release](#area10)

<a id="area1"></a>

### The first hour

<a id="u01"></a>

#### 01 · Let people play the sample immediately

**Follow-up** · M · Product hypothesis · [StudioTour.tsx L125](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/StudioTour.tsx#L125)

The tour illustrates a mechanic in a plan and ends in a draft. A solo developer still has to imagine the result.

Bundle one local rooftop room with a jump, dash and restart. Let people adjust dash length and carry the chosen value into the first draft.

**Acceptance check** — On a clean offline install, reach the roof, miss, retry and change the landing point in under two minutes with zero provider calls.

<a id="u02"></a>

#### 02 · Keep the sample pitch and plan in sync

**Queue** · S · Interface UI1 · [StudioTour.tsx L78](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/StudioTour.tsx#L78)

After I edited the draft and chose rewind, the plan used rewind while the draft still described a dash.

Show changed choices beside the edited text and offer a merge that preserves custom sentences.

**Acceptance check** — Change the mechanic after adding “Stay at dusk.” Applying the update preserves that line and replaces dash with rewind exactly once.

<a id="u03"></a>

#### 03 · Explain what “Ready” proves

**Follow-up** · S · Code review · [Connections.tsx L95](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/Connections.tsx#L95) · [provider_setup.rs L10](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/provider_setup.rs#L10)

Model discovery can succeed before a provider has accepted any game request.

Distinguish installed, signed in, models listed and last successful turn. Offer an optional test with a cost warning.

**Acceptance check** — A fake provider lists models then rejects a turn. Show the failed step and remedy. Startup uses no paid prompts.

<a id="u04"></a>

#### 04 · Open on the next useful action

**Queue** · M · Product hypothesis · [panels.tsx L187](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/panels.tsx#L187) · [ProjectActions.tsx L21](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/ProjectActions.tsx#L21)

The project library opens games and the launcher finds builds. Returning creators have to reconstruct where they left off.

Put the last playable build, unresolved decision and most recent change on each pinned project. Preserve the last working version when newer work fails.

**Acceptance check** — Reopen a project after a failed overnight run. Reach the good build or its single blocker in one click each.

<a id="u05"></a>

#### 05 · Give a paused build one clear next step

**Follow-up** · S · Interface UI2 · [DirectorChat.tsx L451](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/DirectorChat.tsx#L451) · [DirectorChat.tsx L221](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/DirectorChat.tsx#L221)

A desktop capture showed “Build paused” above the tasks and “The Director can start work” beside the composer.

Use one status for the header, composer and recovery button. Explain what continues and what waits.

**Acceptance check** — Pause for a HUD dependency. All three surfaces name the same blocker and route to that task, including at 960 × 600.

<a id="u06"></a>

#### 06 · Make search useful in the middle of work

**Later** · M · Product hypothesis · [searchIndex.ts L22](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/searchIndex.ts#L22) · [QuickFind.tsx L37](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QuickFind.tsx#L37)

Quick Find covers pages, saved projects and indexed files. A producer may know only a task number or error phrase.

Search local tasks, game pieces and playtest failures, with results that open the exact record. Limit sensitive text to the open game.

**Acceptance check** — Searching “#142” opens the correct assignment and “landing cue” finds its playtest without exposing another game’s conversation.

<a id="u07"></a>

#### 07 · Let large teams reach every search hit

**Later** · S · Probe P11 · [searchIndex.ts L80](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/searchIndex.ts#L80) · [QuickFind.tsx L43](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QuickFind.tsx#L43)

I matched 50 room files and received only 32 results. The dialog shows a count without paging.

Offer keyboard paging or a virtual list with a stable selection and an explicit end.

**Acceptance check** — Open match 50 without changing the search. Back returns to its position.

<a id="u08"></a>

#### 08 · Make both prompt fields accessible

**Queue** · S · Interface UI3 · [promptlib.tsx L323](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/promptlib.tsx#L323) · [promptlib.tsx L335](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/promptlib.tsx#L335)

In the browser preview, the main textarea and negative prompt lacked associated labels. A heading nearby does not give either field a name.

Bind visible labels to both editors and announce limit errors from the active field.

**Acceptance check** — Both fields can be selected by their distinct accessible names. Tab order and the character warning work without a mouse.

<a id="u09"></a>

#### 09 · Recognize a repository with tools but no game

**Queue** · S · Probe P06 · [iteration.ts L13](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/iteration.ts#L13) · [useDirector.ts L202](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useDirector.ts#L202)

One resize script made the existing-game helper return true with zero entry points. That flag influences the Director’s design flow.

Separate source detected, game detected and runnable target detected. Ask about ambiguous folders before reusing systems.

**Acceptance check** — A tools-only folder starts design. A game with a custom entry can be identified by the creator without moving files.

<a id="u10"></a>

#### 10 · Keep save code out of the test count

**Later** · S · Probe P07 · [game.ts L16](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/game.ts#L16) · [game.ts L41](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/game.ts#L41)

The map classified LatestSave.ts as a test and dropped the coverage suggestion because “latest” contains “test”.

Classify using path segments, test conventions and actual test declarations. Let teams correct an ambiguous result.

**Acceptance check** — LatestSave.ts stays gameplay, save.test.ts counts as a test and a project with only the former gets a coverage prompt.

<a id="area2"></a>

### Director and revisions

<a id="u11"></a>

#### 11 · Give decisions a life beyond chat

**Queue** · M · Code review · [useDirector.ts L163](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useDirector.ts#L163) · [design.ts L168](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/design.ts#L168)

Design fields persist. The saved Director thread keeps 40 lines. Reasons, rejected options and exceptions can drop out.

Save approved decisions with rationale, scope and replacement history. Show which decisions will enter the next brief.

**Acceptance check** — After 100 turns and a restart the planner keeps a pinned camera rule, excludes a rejected idea and cites its replacement.

<a id="u12"></a>

#### 12 · Resolve explicit engine switches before dispatch

**First 3** · M · Probe P05 · [planning.ts L80](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/planning.ts#L80) · [buildReadiness.ts L12](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/buildReadiness.ts#L12)

With Unity earlier in history, the conversation helper returned Unity for “Switch from Unity to Unreal”. This probe exercises the fallback without a live Director call.

Carry the Director’s intended source and destination as structured fields. If that conflicts with saved project settings, show a migration choice before dispatch.

**Acceptance check** — The old engine never silently wins. A comparison question starts no migration and an approved switch hands all new jobs the new target.

<a id="u13"></a>

#### 13 · Point revisions at exact tasks

**Follow-up** · M · Code review · [directorTools.ts L18](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/directorTools.ts#L18) · [buildRevision.ts L16](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/buildRevision.ts#L16)

Director edits identify roles. Two environment artists can share a role even though the scheduler knows their distinct steps.

Pass plan ID, stable task ID and expected version through the edit tool. Show affected dependencies in the preview.

**Acceptance check** — “Redo the third step” revises that artist and its dependents only. A stale task reference refreshes the preview.

<a id="u14"></a>

#### 14 · Apply “start it, but change X” as one decision

**First 4** · M · Code review · [useDirector.ts L467](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useDirector.ts#L467) · [directorTools.ts L31](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/directorTools.ts#L31)

Starting a draft and changing its scope are separate tool operations. A single turn can queue only one change.

Stage the requested edits, exclusions and attachments in a versioned proposal. Validate it before any worker starts and show which parts applied.

**Acceptance check** — With a live planner and with a saved draft, “Start but remove the minimap” removes it from HUD and QA before the first relevant launch.

<a id="u15"></a>

#### 15 · Preserve constraints through a second revision

**Follow-up** · M · Code review · [useBuilds.ts L357](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L357) · [useDirector.ts L440](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useDirector.ts#L440)

A new feedback entry can replace the previous note. The developer has to remember every deliberate limit.

Keep active constraints separately from the newest critique and let a creator replace a specific one. Show the resulting specialist brief.

**Acceptance check** — “Keep takeoff at frame six” survives “soften landing” until the creator explicitly changes takeoff.

<a id="u16"></a>

#### 16 · Give unmatched edits an inbox

**Queue** · M · Code review · [useBuilds.ts L555](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L555) · [useBuilds.ts L570](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L570)

Planning feedback can be cleared from the queue before an ambiguous target is resolved.

Persist each pending edit with its original text, candidate assignments and state. Keep unaffected work moving where dependencies allow.

**Acceptance check** — An ambiguous revision survives a restart. Selecting the correct artist applies it once and a dismissed edit stays dismissed.

<a id="u17"></a>

#### 17 · Revise the shared mechanic everywhere

**Queue** · M · Code review · [useBuilds.ts L251](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L251) · [playDirection.ts L62](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playDirection.ts#L62)

Assignment changes can coexist with original timing in the shared plan and What to playtest panel.

Version the shared mechanic. Show affected gameplay, motion, audio, HUD and QA references together before regenerating briefs.

**Acceptance check** — Change a window from 0.8 to 0.5 seconds. No active brief or acceptance check retains 0.8 except in history.

<a id="u18"></a>

#### 18 · Give specialists the interface they actually need

**Queue** · M · Code review · [playDirection.ts L68](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playDirection.ts#L68) · [briefContext.ts L130](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/briefContext.ts#L130)

The first three planned gameplay scopes may omit the fourth task that owns the event an artist needs.

Select producers by consumed event and attach the declaration, units and owning file where known. Surface incompatible signatures.

**Acceptance check** — An audio assignment receives the fourth task’s landing event. A seconds versus milliseconds mismatch appears before integration.

<a id="u19"></a>

#### 19 · Design experiments from the actual rules

**Later** · M · Product hypothesis · [quality.ts L62](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L62) · [playDirection.ts L49](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playDirection.ts#L49)

Four keyword-selected families supply extra checks. A rhythm puzzle can need a timing experiment no genre label captures.

Let the Director propose a tunable quantity, expected change, failure case and comparison action from the design. Keep proven templates as fallbacks.

**Acceptance check** — A non-English rhythm brief yields an on-beat and late-input check. An abandoned driving idea contributes no steering checks.

<a id="u20"></a>

#### 20 · Keep import context valid on deep projects

**Queue** · S · Probe P08 · [game.ts L28](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/game.ts#L28)

Ten long scene paths produced a malformed 1,300-character JSON excerpt in the import goal.

Budget complete path entries before encoding and include a count of omitted paths. Favor startup and referenced scenes.

**Acceptance check** — The deep-path fixture parses as JSON, every included path is complete and the omitted count plus included count equals ten.

<a id="area3"></a>

### Engine setup and export

<a id="u21"></a>

#### 21 · Find the real game root in a monorepo

**Follow-up** · M · Code review · [importgame.tsx L111](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/importgame.tsx#L111) · [unity_setup.rs L127](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify/unity_setup.rs#L127)

Import can warn about an unfamiliar folder. Unity preparation checks only shallow candidates.

Scan a bounded set of subfolders read-only. Offer each game with its engine markers and proposed working directory.

**Acceptance check** — Select a repo containing games/A/Sky.uproject and games/B/ProjectSettings/ProjectVersion.txt. Both roots appear and neither changes before selection.

<a id="u22"></a>

#### 22 · Resolve mixed-engine projects visibly

**Queue** · M · Code review · [jobs.rs L735](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/jobs.rs#L735) · [verify.rs L187](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify.rs#L187)

Unreal detection takes precedence when a Unity root is also present. A check for the chosen engine can then be skipped.

Display both marker sets. Use one confirmed root and engine for checks, live tools and packaging. Keep migration sources available read-only.

**Acceptance check** — In a mixed checkout, confirm Unity. Unity checks run, Unreal checks stay idle and the source art remains available.

<a id="u23"></a>

#### 23 · Validate the Unreal editor override

**Queue** · S · Code review · [unreal.rs L74](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/unreal.rs#L74) · [unreal.rs L142](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/unreal.rs#L142)

An explicit editor path can win without a matching association check.

Compare the executable version against the project association. Surface conflicts and let teams confirm custom source builds.

**Acceptance check** — A 5.8 override on a 5.9 project with a matching installed editor shows both options and never silently upgrades or rewrites the project.

<a id="u24"></a>

#### 24 · Prove the target can package before staffing art

**Follow-up** · M · Code review · [prerequisites.rs L70](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/prerequisites.rs#L70)

The packaging indicator checks for RunUAT. Compiler and SDK readiness remain reminders.

Check target-specific compiler, SDK and build tooling separately. Show the exact missing component or an unknown state and a recheck action.

**Acceptance check** — Install the automation tool in a fixture without a compiler. Packaging stays unconfirmed and the setup screen names the missing prerequisite.

<a id="u25"></a>

#### 25 · Repair incomplete Unity settings selectively

**Queue** · M · Code review · [unity_setup.rs L111](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify/unity_setup.rs#L111) · [jobs.rs L705](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/jobs.rs#L705)

File presence can accept a malformed manifest or miss an absent settings asset.

Validate essential files and manifest structure. Preview only the missing or corrupt items, back up edits and preserve custom dependencies.

**Acceptance check** — A malformed manifest and absent ProjectSettings.asset are both flagged. A repair preview leaves custom settings unchanged until accepted.

<a id="u26"></a>

#### 26 · Give Unity setup failures different remedies

**Queue** · S · Code review · [unity_setup.rs L218](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify/unity_setup.rs#L218)

Discarded process output leaves several setup failures with the same generic message.

Extract bounded, sanitized error categories for activation, package resolution, editor mismatch and timeout. Link each to its own remedy.

**Acceptance check** — Four fixture failures show four correct actions. Raw logs, credentials and unrelated machine paths stay out of the UI.

<a id="u27"></a>

#### 27 · Let a verified Unity build reach QA

**Follow-up** · M · Probe P10 · [workflow.ts L493](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/workflow.ts#L493) · [useBuilds.ts L812](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L812)

Integration already resolves a Unity player, but the QA handoff drops its path. Even when I supplied that path, the helper rejected a package-only Unity assignment.

Carry the verified Unity player into the QA brief and check that it belongs to the exact assigned output directory.

**Acceptance check** — Builds/Windows/Sky.exe satisfies Builds/Windows after native verification. Builds/WindowsOther/Sky.exe and editor-only projects do not.

<a id="u28"></a>

#### 28 · Remember custom Unreal archive folders

**Later** · M · Code review · [unreal.ts L40](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/unreal.ts#L40) · [play.rs L122](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/play.rs#L122)

The package instruction allows output beneath Builds while discovery favors particular layouts.

Record the approved archive root, check it first and show other valid candidates without following links outside the project.

**Acceptance check** — A cooked build under Builds/Demo/Windows is discoverable. An external linked directory is rejected. A second variant stays separately selectable.

<a id="u29"></a>

#### 29 · Detect a web game that still needs bundling

**Later** · M · Code review · [play.rs L207](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/play.rs#L207) · [play.rs L329](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/play.rs#L329)

HTML discovery can find a source entry that expects a dev server. The local file server does not transpile a TypeScript import.

Distinguish static exports from source entries. Offer a reviewed project build command or a known export, with local launch diagnostics.

**Acceptance check** — An index that imports main.tsx gets build guidance. A valid dist/index.html launches offline. Discovery runs no package scripts.

<a id="u30"></a>

#### 30 · Test an actual Roblox session

**Later** · L · Product hypothesis · [roblox.rs L78](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify/roblox.rs#L78) · [studioBridge.tsx L34](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/studioBridge.tsx#L34)

The smoke runner establishes place loading. Live tool controls still require the creator to translate that into a gameplay check.

Use supported, verified Studio tools to test local spawn, one client action, server receipt and reset. Report unavailable capabilities explicitly.

**Acceptance check** — A place that opens but never spawns passes load only. A working place shows one confirmed server event and a clean respawn without publishing.

<a id="area4"></a>

### Playable builds and recovery

<a id="u31"></a>

#### 31 · Make the first playable a real milestone

**First 2** · L · Code review · [workflow.ts L403](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/workflow.ts#L403) · [quality.ts L21](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L21)

The specialist prompt asks for an early blockout. Scheduling advances on completed assignments and dependencies without a universal player-control check.

For a new full game, offer a fast path to one runnable room using temporary art. Surface Play now and let the creator decide when expensive production proceeds.

**Acceptance check** — A fresh game reaches a controllable room, one meaningful decision and retry before optional art work. A shader-only job skips this milestone.

<a id="u32"></a>

#### 32 · Identify exact builds, including dirty checkouts

**Follow-up** · M · Code review · [play.rs L153](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/play.rs#L153) · [changes.rs L25](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/changes.rs#L25)

Launch discovery uses timestamps and a short revision plus edits can describe different outputs.

Write a build record with target, engine version, code and content digests, source state and launch path. Retain older records.

**Acceptance check** — Repack changed data with the same executable name and Git revision. The new build gets a distinct identity and no inherited QA pass.

<a id="u33"></a>

#### 33 · Stop QA from passing a different executable

**First 1** · M · Probe P01 · [quality.ts L120](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L120) · [workflow.ts L502](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/workflow.ts#L502)

My synthetic report named Elsewhere/Other.exe while Studio selected Builds/Windows/Sky.exe. It still received QA passed.

Store the selected target directly on the QA job. Compare it with the actual launch and report, retaining editor results separately. Adopt the build record from #32 when available.

**Acceptance check** — Changing only the reported Unreal path yields Untested with the mismatch. The matching case still passes and a failed native check always wins.

<a id="u34"></a>

#### 34 · Prove the packaged game gives the player control

**First 5** · L · Code review · [useBuilds.ts L695](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L695) · [visual.rs L78](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/unreal/visual.rs#L78)

A package can exist and an editor startup frame can render while the player has no controlled character. The current startup check correctly limits its claim.

Add an opt-in packaged smoke route that records map, controlled pawn, response to one input and restart. Expose the failed step beside Play.

**Acceptance check** — A beautiful empty map stays unverified. A controlled pawn moves after input and returns to the expected spawn on reset. Manual and headless preferences remain respected.

<a id="u35"></a>

#### 35 · Verify every dependency before handing off assets

**Follow-up** · M · Probe P09 · [unrealPreparation.ts L63](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/unrealPreparation.ts#L63) · [workspace.rs L119](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/workspace.rs#L119)

A receipt listing one .uasset parses successfully. Host checks see the listed files, without a complete expected set for the consuming task.

Declare required meshes, rig and motion streams from the consumer. Check each staged output and its load result before releasing that consumer.

**Acceptance check** — One mesh present, a second absent and a missing motion stream produce two named gaps. Rerun only preparation and affected consumers.

<a id="u36"></a>

#### 36 · Distinguish new work from old files

**Queue** · M · Code review · [useBuilds.ts L744](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L744) · [workflow.ts L415](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/workflow.ts#L415)

Some assignments can be satisfied by nonempty files already in scope. Stronger freshness checks cover selected roles and retries.

Record scoped input digests and expected outputs. Mark each result changed, newly created, verified reuse or still missing.

**Acceptance check** — An untouched unrelated PNG cannot complete a new assignment. An unchanged component backed by the named current runtime check can.

<a id="u37"></a>

#### 37 · Change tactics when a blocker repeats

**Follow-up** · M · Code review · [useBuilds.ts L853](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L853) · [hudRecovery.ts L34](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/hudRecovery.ts#L34)

There are special remedies for some HUD and engine problems. Repeated attempts lack a general record of what changed.

Group attempts by failing check, affected output and relevant setup. Offer the missing prerequisite or a different owner before another paid retry.

**Acceptance check** — Two identical failures with the same inputs produce an explanation and a repair proposal. Successful sibling work stays complete.

<a id="u38"></a>

#### 38 · Recover the exact build after a restart

**Follow-up** · M · Code review · [useBuilds.ts L279](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L279) · [store.rs L112](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/store.rs#L112)

Jobs live in SQLite while plan links and edits rely on a separate browser save that can fail silently.

Persist versioned run state and edit acknowledgments with jobs. Expose save failure and open interrupted work paused.

**Acceptance check** — Simulate full local storage and quit after editing a task. The last acknowledged changes return, no job is duplicated and no request auto-starts.

<a id="u39"></a>

#### 39 · Undo one Director build safely

**First 6** · L · Code review · [useBuilds.ts L844](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L844) · [changes.rs L30](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/changes.rs#L30)

Standalone tasks can use isolated changes. Director jobs launch with isolation disabled. Cancel stops work but keeps files.

Offer a shared worktree or scoped pre-build checkpoint. Preview code and asset changes, then restore only chosen paths whose current bytes still match the generated result.

**Acceptance check** — Start with an pre-existing uncommitted edit, cancel after two writes, then hand-edit a file. Undo preserves both user edits and flags the conflict.

<a id="u40"></a>

#### 40 · Show what is holding up Play

**Later** · M · Product hypothesis · [workflow.ts L403](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/workflow.ts#L403) · [director.tsx L238](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/director.tsx#L238)

The progress count gives a quick total. It does not distinguish the one missing prerequisite from a long list of independent jobs.

Draw the shortest remaining chain to a runnable build, explaining dependency, editor lock, missing file or pending review at each step.

**Acceptance check** — With 17 of 18 tasks returned and no launch target, the first screen names the missing target and owner, and clicking goes to that repair.

<a id="area5"></a>

### Game feel and experimentation

<a id="u41"></a>

#### 41 · Save ten seconds of play as a regression test

**First 7** · L · Product hypothesis · [playtest.tsx L47](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L47) · [capture.js L4](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/capture.js#L4)

A seed and pictures cannot recreate the exact attempt that felt wrong.

Record game actions on simulation ticks with a seed, initial checkpoint and state checks in an opt-in game adapter. Keep text and desktop inputs out.

**Acceptance check** — Replaying a missed landing reaches the same tick and outcome three times. An incompatible build shows the first divergent state instead of scoring the replay.

<a id="u42"></a>

#### 42 · Point to the bad frame and send one fix

**First 8** · M · Product hypothesis · [DirectorAssets.tsx L226](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/DirectorAssets.tsx#L226) · [QualityReview.tsx L68](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QualityReview.tsx#L68)

Screenshot requests already include a file path. The affected area, timing and responsible system are left to prose.

Circle the foot on a selected frame, mark “slides after contact” and attach the time, view, build and expected result. Draft a scoped revision with the saved route.

**Acceptance check** — The animator opens the marked frame and matching attempt. Only opted-in evidence is shared. A retest returns to that same point.

<a id="u43"></a>

#### 43 · Tune the feel with the controller in hand

**Follow-up** · L · Product hypothesis · [playDirection.ts L53](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playDirection.ts#L53) · [playtest.tsx L38](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L38)

Specialists can try timings, but the creator cannot author two parameter sets in the playtest panel.

Expose game-declared, bounded settings such as jump buffer and camera damping. Switch A/B on reset, restore automatically and save the selected tuning as a reviewable diff.

**Acceptance check** — Toggle 60 and 110 ms without a provider call. Exiting restores the original. Accepting changes one named property.

<a id="u44"></a>

#### 44 · Put input, pose, sound and camera on one clock

**Queue** · L · Product hypothesis · [quality.ts L30](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L30) · [capture.js L14](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/capture.js#L14)

Instructions request coordinated feedback. Screenshots alone cannot establish which system responded late.

Show event lanes with simulation and presentation timestamps, including unmeasured lanes. Let a designer select the first drift and draft an owner-specific change.

**Acceptance check** — An injected three-tick audio delay is visible beside an on-time landing pose. Missing audio telemetry stays unknown.

<a id="u45"></a>

#### 45 · Measure the forgiveness window

**Queue** · M · Product hypothesis · [quality.ts L63](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L63) · [playtest.tsx L47](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L47)

A request to test a slightly early input does not describe where it starts or stops working.

Replay the same action at offsets around contact, then graph accepted, buffered and dropped inputs across frame caps.

**Acceptance check** — A known six-tick buffer is measured at its boundary at 30, 60 and 120 fps. A one-tick regression links to the failing attempt.

<a id="u46"></a>

#### 46 · Test camera readability against play

**Later** · M · Product hypothesis · [quality.ts L23](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L23) · [playDirection.ts L49](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playDirection.ts#L49)

Camera notes are mostly verbal. A moving player can disappear at one turn even when static shots look good.

Track subject visibility, screen position and abrupt camera corrections on a recorded route. Let the designer mark intentional occlusion.

**Acceptance check** — A fixture hiding the player for 12 frames identifies that interval and camera angle. A declared cut stays out of the issue count.

<a id="u47"></a>

#### 47 · Find economy dead ends before a long playtest

**Later** · L · Product hypothesis · [quality.ts L39](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L39) · [playtest.tsx L74](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L74)

The economy specialist is asked to trace strategies. The test view compares one seed per run.

Allow a small, game-supplied progression simulator to run a fixed set of player strategies. Plot time to afford an upgrade, resource drought and unwinnable states.

**Acceptance check** — A deliberately unaffordable required item surfaces with a reproducible action sequence. Clearly distinguish simulation from player observations.

<a id="u48"></a>

#### 48 · Run two local players through a bad connection

**Later** · L · Product hypothesis · [quality.ts L38](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L38) · [playtest.tsx L54](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L54)

Netcode instructions cover rejoining and repeated events. A shared multiplayer reproduction still depends on manual setup.

On supported projects launch isolated local clients from a saved scenario, vary latency and disconnect one. Compare authoritative and client state.

**Acceptance check** — A reconnect that grants the same pickup twice produces a repeatable failure with the divergent tick. No public server is involved.

<a id="u49"></a>

#### 49 · Make accessibility promises testable

**Later** · M · Product hypothesis · [planning.ts L42](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/planning.ts#L42) · [quality.ts L33](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L33)

The brief records accessibility choices without turning each one into a persistent playtest case.

Generate checks from chosen requirements for remapping, focus return, subtitle coverage, readable text and reduced motion. Reserve subjective judgments for a reviewer.

**Acceptance check** — With reduced motion and remapping selected, both cases recur on the next build. Residual camera shake or a hard-coded key is reported separately.

<a id="u50"></a>

#### 50 · Benchmark full games against a plain coding session

**First 10** · M · Product hypothesis · [TestLab.tsx L116](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TestLab.tsx#L116) · [trials.ts L88](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/trials.ts#L88)

Test lab supports asset comparisons and shows model and cost details. It cannot establish whether Studio produces a better playable game.

Import matched gameplay runs from Studio and a direct session. Randomize sides, strip identifying labels and reveal cost, time and interventions only after the reviewer locks a choice.

**Acceptance check** — Two local recordings can be judged blind, including a tie or neither. Reveal restores the right mapping. No model call is required.

<a id="area6"></a>

### Playtest evidence

<a id="u51"></a>

#### 51 · Give every promised interaction a result

**First 9** · M · Code review · [playDirection.ts L13](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playDirection.ts#L13) · [QualityReview.tsx L62](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QualityReview.tsx#L62)

What to playtest lists triggers and expected responses. The report evaluates general fields, so one missing beat can disappear.

Give each required beat a stable ID and show observed, failed or untested with evidence, including the miss and retry. Offer a fix for the first failure.

**Acceptance check** — For a three-beat plan and two observations the third remains visibly untested. A generic pass cannot turn it green.

<a id="u52"></a>

#### 52 · Read the final QA answer separately

**Follow-up** · S · Probe P03 · [quality.ts L132](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L132) · [briefContext.ts L85](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/briefContext.ts#L85)

One harmless progress line changed QA passed to Report ready even when the final answer was intact and Studio knew its exact starting position.

Use the saved final-message boundary for the verdict and fields. Keep native failures authoritative and surface unresolved contradictions.

**Acceptance check** — Progress plus an evidenced final report yields the same verdict as the report alone. A real native failure still prevents passing.

<a id="u53"></a>

#### 53 · Require actual motion phases

**Follow-up** · M · Probe P02 · [quality.ts L108](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L108) · [evidence.rs L64](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/evidence.rs#L64)

“Motion: 1 clip exists” plus three cited fixture paths satisfied the motion parser. A number alone cannot show timing.

Require ordered phase observations linked to one action, run and frame set. Record normal and slow playback separately when required.

**Acceptance check** — Unrelated images, reversed phase times and the one-digit fixture cannot pass. A complete sequence reveals the corresponding frames.

<a id="u54"></a>

#### 54 · Keep the selected comparison when a draft is edited

**Follow-up** · S · Probe P04 · [qaBaseline.ts L6](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/qaBaseline.ts#L6) · [QualityReview.tsx L76](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QualityReview.tsx#L76)

Prepending “Please” to a polish draft for playtest 7 made the comparison helper select newer playtest 9.

Store the reference as a removable draft attachment. Show its run, engine and project, and validate it at send time.

**Acceptance check** — Rewording or translating the draft retains 7. Deleting 7 prompts for a new selection and cannot silently substitute 9.

<a id="u55"></a>

#### 55 · Detect changed evidence at the same path

**Queue** · M · Code review · [evidence.rs L64](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/evidence.rs#L64) · [qaBaseline.ts L75](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/qaBaseline.ts#L75)

Images are checked and deduplicated, but the saved evidence list carries paths. A later replacement can look historical.

Persist capture digest, dimensions and run metadata. Recheck on comparison or handoff and retain the original review record.

**Acceptance check** — Replace one PNG in place. Only that frame gets “Changed since review” and is excluded from a new verified comparison.

<a id="u56"></a>

#### 56 · Open the frames that actually informed QA

**Queue** · S · Code review · [captures.ts L9](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/captures.ts#L9) · [DirectorAssets.tsx L180](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/DirectorAssets.tsx#L180)

The run gallery sorts by filename and combines plan and task captures, while the verified report may use a different order.

Default to cited, verified frames in action order. Put startup frames, unused captures and prior plan images in named groups.

**Acceptance check** — Three cited shots appear in the reported order even with shuffled filenames. A startup shot and an older attempt stay separate.

<a id="u57"></a>

#### 57 · Capture short actions and rapid retries

**Queue** · M · Code review · [capture.js L9](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/capture.js#L9) · [play.rs L428](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/play.rs#L428)

The browser sampler schedules a short burst followed by a five-second cooldown. A second fast attempt can miss its decisive frame.

Add opt-in game event markers and reserve a small frame budget for contact and recovery on each attempt. Keep existing canvas-only capture.

**Acceptance check** — A 90 ms cue and a retry two seconds later each yield contact and recovery frames within the configured cap. No raw keys are stored.

<a id="u58"></a>

#### 58 · Retain missing metrics and units

**Queue** · M · Code review · [playtest.tsx L74](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L74) · [playtest.tsx L78](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L78)

The table iterates current measurements only. The evidence draft slices serialized JSON, which can drop prior measurements or break the payload.

Compare the union of keys, carry units and sample sizes, and send a bounded, parseable diff with omissions counted.

**Acceptance check** — Remove one metric and regress another in a long report. Both changes appear and the shared JSON parses without truncating a value.

<a id="u59"></a>

#### 59 · Catch expensive frames on the same hardware

**Queue** · M · Product hypothesis · [quality.ts L37](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L37) · [playtest.tsx L43](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L43)

Timing comparisons use a common check and seed. Hardware, settings, warmup and budget can still differ.

Save a device and graphics profile, warmup policy, frame-time percentiles and hitch timestamps. Show budget crossings on the matching route.

**Acceptance check** — A 40 ms hitch links to its frame on matched hardware. Changing resolution marks results incomparable until the reviewer opts in.

<a id="u60"></a>

#### 60 · Keep the failing test and rerun only that case

**Later** · M · Code review · [verify.rs L155](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify.rs#L155) · [verify.rs L266](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/verify.rs#L266)

Temporary test outputs can disappear after their summary. A generic exit status gives a developer little to work with.

Keep a bounded, sanitized list of failed test names and short causes. Use a targeted rerun when the runner supports it.

**Acceptance check** — One failure in a two-case NUnit report retains its name and reason. Rerun selects only that case or explicitly offers the full suite.

<a id="area7"></a>

### Character art and animation

<a id="u61"></a>

#### 61 · Check the source rig before paying two animators

**Follow-up** · S · Code review · [trials.rs L106](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/trials.rs#L106) · [TestLab.tsx L289](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TestLab.tsx#L289)

The input gate looks for skin attributes on a node. Production validation inspects active bindings and weights more deeply.

Run the relevant skin checks before launching either lane. Call out unsupported inputs and provide the failing joint or vertex.

**Acceptance check** — A detached skin or all-zero weights yields zero worker launches. A valid supported skin reaches both lanes.

<a id="u62"></a>

#### 62 · Verify the specific take that was commissioned

**Queue** · M · Code review · [trials.ts L39](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/trials.ts#L39) · [modelQuality.ts L112](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelQuality.ts#L112)

The rig check returns before animation validation. Motion elsewhere in a file can satisfy an animation check even if the requested take is static.

Compare takes with the input and validate the required deformation test or named new clip on the weighted skeleton.

**Acceptance check** — An old moving idle plus a new static take stays inspectable but cannot win. A new named take with actual joint movement qualifies.

<a id="u63"></a>

#### 63 · Keep the same character through rigging and motion

**Queue** · M · Code review · [TestLab.tsx L78](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TestLab.tsx#L78) · [modelQuality.ts L117](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelQuality.ts#L117)

A changed file digest establishes different bytes. The requested character could still have been replaced.

Compare task-specific invariants such as rest geometry, material slots, bone hierarchy and bind poses. Allow expected rigging edits and report substitutions.

**Acceptance check** — Re-exporting the same mesh with reordered metadata succeeds. Replacing the character or altering a protected bind pose reveals the changed parts.

<a id="u64"></a>

#### 64 · Inspect bone weights on a real character

**Later** · M · Product hypothesis · [assetpreview.tsx L183](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/assetpreview.tsx#L183) · [modelQuality.ts L101](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelQuality.ts#L101)

A skeleton overlay shows placement. Numerical validation alone cannot explain why a sleeve follows the wrist.

Pick a joint, color its influence on the mesh and inspect the weights of a selected vertex. Add isolation and mirrored-joint comparison.

**Acceptance check** — Selecting a wrist reveals an intentionally misplaced torso weight and its exact contribution. Unsupported geometry is labeled.

<a id="u65"></a>

#### 65 · Compare true scale and pivot placement

**Later** · S · Code review · [TrialViewer.tsx L182](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TrialViewer.tsx#L182)

Each lane is independently centered and scaled to fit, hiding size and origin differences.

Keep Fit and add shared world units, ground, axes and pivot markers under one camera.

**Acceptance check** — A one-meter and two-meter pair show a twofold height difference. A displaced pivot stays visible.

<a id="u66"></a>

#### 66 · Compare clips in real time as well as by phase

**Queue** · S · Code review · [TrialViewer.tsx L160](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TrialViewer.tsx#L160) · [playtest.tsx L27](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/playtest.tsx#L27)

Normalized playback stretches different clip lengths. The recording comparison permits a quarter second of drift during playback.

Offer linked elapsed time, contact alignment, frame stepping and hold-at-end alongside normalized pose comparison.

**Acceptance check** — At 500 ms, one- and two-second clips show 50% and 25%. Stepping both recordings advances one source frame at the chosen rate.

<a id="u67"></a>

#### 67 · Measure foot sliding and attachment drift

**Queue** · M · Product hypothesis · [quality.ts L30](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/quality.ts#L30) · [TrialViewer.tsx L290](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TrialViewer.tsx#L290)

Specialists are asked to measure sliding. The side-by-side viewer leaves evaluation to the eye.

Mark plant and contact windows. Measure foot displacement relative to support and hand distance to a prop socket, with a worst-frame link.

**Acceptance check** — A 5 cm planted-foot slip is reported on the correct side. A moving platform cancels out and unmapped joints remain unknown.

<a id="u68"></a>

#### 68 · Preview retargeting on the actual hero

**Queue** · L · Product hypothesis · [MotionLibrary.tsx L132](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/MotionLibrary.tsx#L132) · [motionLibraryData.ts L60](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/motionLibraryData.ts#L60)

The library plays source clips and drafts a retargeting request. A creator can have several possible target rigs.

Choose a target, preview proposed joint mapping and root handling locally, then include that exact mapping, clip and rig in the approved brief.

**Acceptance check** — Two characters produce different named targets. Missing hips blocks the preview with a reason. Browsing consumes no credits and writes no game files.

<a id="u69"></a>

#### 69 · Compare motion numerically in Unity text clips

**Queue** · S · Probe P12 · [delivery.ts L33](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/delivery.ts#L33)

Two keys with values 1.0 and 1.00 passed the changing-value check despite describing the same pose.

Parse supported scalar and vector keys, compare with tolerance and examine actual tangent values. Treat unsupported encodings as requiring engine verification.

**Acceptance check** — Equivalent numbers cannot imply motion. A genuine value change and a measurable tangent-driven curve remain detectable.

<a id="u70"></a>

#### 70 · Tie the winner to reviewed bytes

**Queue** · S · Code review · [trials.ts L65](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/trials.ts#L65) · [TestLab.tsx L112](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TestLab.tsx#L112)

A trial stores ratings and a chosen lane. A fresh digest on reopening can refer to a replaced result at the same location.

Persist the digest at review and check it on reopen and import. Mark just the changed lane stale while retaining prior notes.

**Acceptance check** — Replace A after rating. A needs a fresh review, B retains its score and no stale winner can be imported.

<a id="area8"></a>

### World, shader and sound tools

<a id="u71"></a>

#### 71 · Shade the actual project asset

**Queue** · M · Product hypothesis · [shaderDraft.ts L21](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/shaderDraft.ts#L21) · [shaderpreview.tsx L218](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/shaderpreview.tsx#L218)

Shader lab offers sample preview meshes. A good result there may fail on the game’s UVs or moving clothing.

Load a project GLB and select specific material slots. Preserve skinning, time and lighting when toggling the original material.

**Acceptance check** — Apply a shader to a jacket only. The body and rig still animate and the source GLB stays byte-identical.

<a id="u72"></a>

#### 72 · Build controls from shader declarations

**Later** · M · Product hypothesis · [shaderpreview.tsx L98](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/shaderpreview.tsx#L98) · [shaderDraft.ts L3](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/shaderDraft.ts#L3)

The current draft has a small fixed parameter set. More complex effects require source edits.

Generate supported sliders, color controls and texture pickers from declarations and annotations. Store values with the piece.

**Acceptance check** — Two floats, one color and one sampler generate four working controls. Closing and reopening reproduces the same preview.

<a id="u73"></a>

#### 73 · Export shaders as a complete unit

**Queue** · S · Code review · [shaderpreview.tsx L333](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/shaderpreview.tsx#L333)

Vertex and fragment stages are written sequentially. A later failure can leave a partial pair and settings are separate.

Validate destinations together and save both stages plus parameter bindings through a recoverable write.

**Acceptance check** — Simulate a failure on the second file. Existing files stay intact with no partial export. Successful export reloads the same values.

<a id="u74"></a>

#### 74 · Grade an entire playtest

**Queue** · M · Product hypothesis · [PostStudio.tsx L69](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/PostStudio.tsx#L69) · [PostStudio.tsx L137](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/PostStudio.tsx#L137)

A single frame can look great while the next room loses shadow detail or clips highlights.

Import a capture set, apply one grade across it and show a histogram, clipping overlay and matched before/after views.

**Acceptance check** — Of three test images only the overexposed one is flagged. Scrubbing preserves the grade and split position.

<a id="u75"></a>

#### 75 · Create an effect you can scrub

**Later** · M · Product hypothesis · [pieces.ts L7](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/pieces.ts#L7) · [pieces.ts L15](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/pieces.ts#L15)

Visual effects are a piece category without the structured preview available to shader and grading work.

Build a deterministic burst and trail editor with layered emitters, lifetime curves, blend and event timing. Send one saved version to integration.

**Acceptance check** — Two layers replay identically at the same seed and time. Saving a second version leaves the first usable in another scene.

<a id="u76"></a>

#### 76 · Turn sprite playback into atlas authoring

**Later** · M · Product hypothesis · [assetpreview.tsx L22](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/assetpreview.tsx#L22)

The viewer handles grids, rows and playback. An irregular sheet needs frame rectangles, pivots and individual holds.

Define clips from uneven rectangles, preview onion skins and save pivot, padding and duration metadata alongside the sheet.

**Acceptance check** — Import a padded sheet, mark an idle and a run with different holds and reimport with the foot anchored to the same pixel.

<a id="u77"></a>

#### 77 · Audition sound as a gameplay event

**Later** · M · Product hypothesis · [DirectorAssets.tsx L42](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/DirectorAssets.tsx#L42) · [pieces.ts L10](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/pieces.ts#L10)

A player can hear an individual file. The team still needs to judge a cue under overlap, interruption and retry.

Layer sounds, trim loops, set voice limits and audition an event sequence at gameplay speed. Save the event bindings and source references.

**Acceptance check** — Ten rapid triggers respect a two-voice limit. Pause and retry leave no orphaned loop and the original audio stays untouched.

<a id="u78"></a>

#### 78 · Place world assets where the designer points

**Queue** · M · Code review · [Workshop.tsx L123](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/world/Workshop.tsx#L123) · [Viewport.tsx L86](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/world/Viewport.tsx#L86)

Free placements start at a fixed position. Pan and select do not provide direct positioning.

Drag assets from the palette onto the ground, snap to sockets or grid and manipulate groups with undo.

**Acceptance check** — Three drops appear at their indicated locations. Attached children follow rotation and undo restores all transforms.

<a id="u79"></a>

#### 79 · Sketch the route before generating scenery

**Later** · L · Product hypothesis · [layout.ts L69](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/world/layout.ts#L69) · [layout.ts L113](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/world/layout.ts#L113)

Procedural streets, spawn and gates follow a fixed layout. Designers need to preserve their own playable route through regeneration.

Let designers draw paths, place objectives, mark no-build spaces and lock landmarks while regenerating surrounding geometry.

**Acceptance check** — Create a fork and a shortcut, then change seed. Export preserves authored control points, objective IDs and reserved space.

<a id="u80"></a>

#### 80 · Walk from a warning to the blocked jump

**Later** · M · Product hypothesis · [layout.ts L139](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/world/layout.ts#L139) · [Workshop.tsx L259](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/world/Workshop.tsx#L259)

The workshop already estimates reachability and sightlines. A text finding is hard to locate in a dense layout.

Open a player-height view with route coverage, jump arcs and the first obstructing object highlighted. Label these as estimates.

**Acceptance check** — Selecting an unreachable gate frames the relevant gap. Moving the obstacle recomputes reachability without claiming a runtime pass.

<a id="area9"></a>

### Providers, cost and trust

<a id="u81"></a>

#### 81 · Stop routing on expired model access

**Queue** · S · Code review · [modelRouting.ts L33](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelRouting.ts#L33) · [modelRouting.ts L87](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelRouting.ts#L87)

A previous successful job can qualify a provider for automatic routing even after local access changes.

Label the catalog as cached and verify current availability before dispatch. Keep saved preferences visible when disconnected.

**Acceptance check** — After a model disappears from a provider, unattended work pauses with a replacement picker before sending any game prompt to that model.

<a id="u82"></a>

#### 82 · Make local-only projects enforceable

**Queue** · M · Code review · [modelRouting.ts L77](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelRouting.ts#L77) · [TeamModels.tsx L31](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TeamModels.tsx#L31)

Best available and role overrides can use another provider. A team may have assets that must stay local.

Add a project policy for approved providers and endpoints. Enforce it at dispatch across Director, specialist, trial and retry paths.

**Acceptance check** — A local-only project with an old cloud override sends zero cloud requests. Changing the local endpoint requires a new decision.

<a id="u83"></a>

#### 83 · Preview who can actually do the work

**Queue** · M · Code review · [modelRouting.ts L51](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/modelRouting.ts#L51) · [useBuilds.ts L822](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/useBuilds.ts#L822)

Model ranking uses names and hints. An unavailable override may surface at the moment of assignment.

Before production, list each route, verified tools, missing capabilities and unknowns using live catalogs. Distinguish image ingestion from generation.

**Acceptance check** — A planner with a missing animator override and an image reader assigned to generation highlights both before launching either worker.

<a id="u84"></a>

#### 84 · Show every project with automatic approvals on

**Follow-up** · S · Code review · [ApprovalBar.tsx L71](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/ApprovalBar.tsx#L71) · [WorkerApprovals.tsx L20](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/WorkerApprovals.tsx#L20)

Background workers can remain approved after switching games. The main switch reflects the selected project.

Show the count and list of active projects from the native job manager. Let the creator stop future auto-approvals individually or across all games.

**Acceptance check** — Enable A, switch to B and disable A without opening it. A’s next eligible prompt stays manual and B’s state is unchanged.

<a id="u85"></a>

#### 85 · Keep a redacted permission history

**Queue** · M · Code review · [jobs.rs L455](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/jobs.rs#L455) · [WorkerApprovals.tsx L64](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/WorkerApprovals.tsx#L64)

Generic progress messages do not give the team a durable account of automatic, manual or provider-persistent grants.

Record time, project, provider, job, tool category, decision and duration. Flag provider-retained grants without claiming Studio can revoke them.

**Acceptance check** — Three automatic grants and one manual denial appear as four records after restart. No raw commands, credentials or prompt contents are present.

<a id="u86"></a>

#### 86 · Offer “this build only” approval

**Later** · S · Product hypothesis · [jobs.rs L501](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/jobs.rs#L501) · [WorkerApprovals.tsx L62](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/WorkerApprovals.tsx#L62)

The current project-wide control stays active until quit or explicit shutoff, including unrelated future tasks.

Keep Auto-approve all and add a build-limited option with visible expiration and one-time grants only. Leave permanent-only requests manual in this mode.

**Acceptance check** — The selected build’s children get eligible approvals, an unrelated trial waits, and completion or cancellation clears the build grant.

<a id="u87"></a>

#### 87 · Explain spend while workers are running

**Queue** · M · Code review · [lib.rs L536](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/lib.rs#L536) · [deck.tsx L261](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/deck.tsx#L261)

The budget check reads the posted ledger. Multiple launches can pass the same check while earlier usage is outstanding.

Separate reported estimates, active unreported work and unknown prices. Offer a conservative queue near the chosen limit and explain what it covers.

**Acceptance check** — In conservative mode a second near-limit job waits for the first result. An unknown price and an exceeded limit show different remedies.

<a id="u88"></a>

#### 88 · Keep unknown usage distinct from free work

**Queue** · M · Code review · [store.rs L249](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/store.rs#L249) · [acp.rs L1142](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/acp.rs#L1142)

Absent usage and mixed pricing can distort totals or counts of unpriced turns.

Carry missing telemetry, unpriced usage and known zero separately from collection to the project summary. Show coverage next to the subtotal.

**Acceptance check** — One priced and one unpriced turn in a group yields one unknown plus the known subtotal. A missing report never displays as confirmed zero.

<a id="u89"></a>

#### 89 · Show cost per accepted change

**Later** · M · Product hypothesis · [store.rs L225](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/store.rs#L225) · [usagebutton.tsx L95](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/usagebutton.tsx#L95)

The ledger groups work by project, agent and model. Costly retries can disappear into a single total.

Track estimated cost, time and attempts by build, role, trial and accepted output. Export a local summary with no prompts or paths.

**Acceptance check** — A rejected attempt, retry and accepted change appear separately. The sum reconciles with known usage and labels missing reports.

<a id="u90"></a>

#### 90 · Make retained trial files easy to manage

**Later** · M · Code review · [trials.rs L170](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/trials.rs#L170) · [panels.tsx L222](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/panels.tsx#L222)

Studio stores trial copies separately. The project removal dialog does not explain what happens to those files.

Show Studio-owned copies, sizes and retention when removing a project. Make cleanup explicit and retryable, with game files clearly excluded.

**Acceptance check** — Remove A with cleanup selected. Only A’s trial copies disappear, an imported game asset survives and B stays untouched.

<a id="area10"></a>

### Team handoff and release

<a id="u91"></a>

#### 91 · Put approved direction in the repository

**Follow-up** · M · Code review · [design.ts L35](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/design.ts#L35) · [importgame.tsx L63](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/importgame.tsx#L63)

Design ownership and brief fields are local. A colleague opening a clone may have to infer decisions again.

Export a reviewed project manifest with stable IDs, approved constraints, relative references and engine intent. Preview conflicts on import.

**Acceptance check** — A fresh clone reconstructs the approved brief. Chats, machine paths, permissions, provider settings and private notes are absent.

<a id="u92"></a>

#### 92 · Reconnect a moved project

**Queue** · S · Code review · [lib.rs L68](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/lib.rs#L68) · [jobs.rs L576](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/jobs.rs#L576)

Projects are tied to absolute folders. Reimporting under a different location can separate the work from its history.

Offer Locate moved folder. Check project identity and engine, show differences, then update the location while keeping local IDs.

**Acceptance check** — Move a paused project to another drive. The history and saved brief remain available. An unrelated checkout cannot silently replace it.

<a id="u93"></a>

#### 93 · Detect an incomplete team checkout

**Queue** · M · Code review · [GitHub.tsx L154](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/GitHub.tsx#L154) · [github.rs L134](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/github.rs#L134)

Repository connection and clone do not prove that the mesh data or referenced submodules arrived.

Show branch state, conflicts, absent submodules and pointer-only assets before assigning a specialist. Keep downloads and pulls explicit.

**Acceptance check** — A clone with an LFS pointer and missing art submodule names both problems before rigging. A fully populated clone gets a clean result.

<a id="u94"></a>

#### 94 · Prepare a review package for a teammate

**Later** · M · Product hypothesis · [director.tsx L38](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/director.tsx#L38) · [changes.rs L47](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/changes.rs#L47)

Small text patches are reviewable, but code and binary art changes lack one shared review surface.

Generate a local packet with a scoped diff, before/after thumbnails, tests, unresolved risks and an editable pull request description.

**Acceptance check** — A source edit and changed GLB appear in the packet. An unrelated edit stays private. No upload or push occurs.

<a id="u95"></a>

#### 95 · Coordinate people and agents on binary assets

**Later** · L · Product hypothesis · [jobs.rs L581](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/jobs.rs#L581) · [TeamModels.tsx L7](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/TeamModels.tsx#L7)

Overlap checks see local jobs. A teammate in another checkout can be editing the same rig.

Offer opt-in, time-limited reservations for selected files with owner, task, expiry and release. Explain offline limitations.

**Acceptance check** — Two checkouts request one rig. The second sees who is working, can choose another task and can claim the rig after release.

<a id="u96"></a>

#### 96 · Share editable game pieces between games

**Later** · M · Product hypothesis · [pieces.ts L40](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/pieces.ts#L40) · [Pieces.tsx L168](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/Pieces.tsx#L168)

Export writes a current piece. A collaborator needs a way to retain its identity and history while adapting it.

Add portable piece packages with version, dependency list, preview and fork or update choices. Leave private conversations behind.

**Acceptance check** — Send a version-three grade to a teammate and import their variant as a fork. The original grade and both histories remain usable.

<a id="u97"></a>

#### 97 · Trace shipped assets back to their creators

**Queue** · M · Product hypothesis · [motion_library.rs L153](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/motion_library.rs#L153) · [assetInstall.ts L30](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/assetInstall.ts#L30)

Motion packs save credits. That evidence is less clear after retargeting, trial import or conversion into a runtime asset.

Link shipped outputs to source hashes, authors, recorded license evidence and transformations. Generate a credits draft and a queue for unknowns.

**Acceptance check** — A retargeted clip traces back to its source pack. An unattributed GLB remains unresolved and unused source art is excluded from the shipped list.

<a id="u98"></a>

#### 98 · Prepare a build a friend can actually play

**Follow-up** · M · Product hypothesis · [planning.ts L12](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/planning.ts#L12) · [ProjectActions.tsx L43](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/ProjectActions.tsx#L43)

Studio launches local targets. Delivering an editor-free build with instructions to a tester is a separate workflow.

Create a target-specific local archive from a verified package with controls, build ID, checksum and known gaps. Preview its contents before export.

**Acceptance check** — Extract on a clean machine without Studio or the engine editor. Launch and retry successfully. Exclude source, chats and private inputs.

<a id="u99"></a>

#### 99 · Collect feedback from several real players

**Queue** · M · Product hypothesis · [QualityReview.tsx L6](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QualityReview.tsx#L6) · [QualityReview.tsx L68](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/QualityReview.tsx#L68)

One notes form per job makes it hard to separate attempts, players or versions.

Bundle an offline feedback form with a build. Import anonymous sessions, group repeated friction by route and draft a targeted retest with consent.

**Acceptance check** — Import three sessions twice. Three remain, mismatched builds are separated, and observations stay local unless explicitly shared.

<a id="u100"></a>

#### 100 · Pilot Godot with a complete small game

**Later** · L · Product hypothesis · [specialists.ts L18](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/ui/src/specialists.ts#L18) · [workspace.rs L16](https://github.com/AgentBurgundy/ultra-game-dev-studio/blob/a677dd94af1b627c79c14c036ee402131272778d/src-tauri/src/workspace.rs#L16)

The index recognizes .tscn while the engine selector lacks a Godot target. Recognizing a scene file alone does not support the workflow.

Validate demand with Godot teams, then prototype one adapter covering project detection, a launchable main scene, export and a replayable input check.

**Acceptance check** — On a second machine, open a small Godot project, change jump timing, export the player and replay the change. Keep the adapter experimental until that route works.
