# How the game team works

A good test for a rooftop game is simple. Jump just before the last train leaves. Miss it once, retry and catch it. The player should be able to explain why the two attempts ended differently.

## What the Director shares

The Director keeps the current request, previous decisions and approved references together. A plan can add four short fields. Each specialist receives the same design along with a separate assignment and write scope. Existing plans without these fields still work.

| Field | Example for a rooftop race |
| --- | --- |
| Player moment | Take the short jump now or wait for a moving platform and risk missing the train. |
| Visual direction | Use a cool skyline and an amber gate. Keep the landing visible through motion and rain. |
| Shared interface | The simulation owns time. It emits `gateCrossed` with `gateId` and `elapsedMs`. HUD and audio subscribe once. |
| Playtest | From the first checkpoint, miss the train, retry and cross gate 3. Confirm one timer, one chime and one finish. |

Independent jobs can proceed together. The integration engineer owns the launch path and checks which assets and modules the game actually uses. A report leads with paths and interfaces and ends with limitations. Studio preserves both ends when condensing long reports.

## Follow one moment from idea to retest

When the Director hands a conversation to a new planner, it can include a short interpretation of the developer’s choices and inspection results. The original request remains authoritative. An indexed list points to likely entry scenes, controllers, supporting systems, assets and tests. The planner must check their actual use.

For playable work, the planner can add two to four short beats to `slice.beats`. Each names a trigger, response and observable check. Open **What to playtest** on the build card to read them. For example, a courier’s rooftop jump could use the following sequence.

| Trigger | Shared response | What to check |
| --- | --- | --- |
| The train approaches the last gap | A passing light reveals the platform lip. The camera holds the landing in view. | The safe route and the shortcut are both visible before takeoff. |
| The courier lands on the train | The simulation emits one landing event. The knees compress and one bell sounds on contact. | No sound before contact or second bell when the next foot lands. |
| The player comes up short | Wind continues without the bell. Retry restores the train and the approach. | Replaying the same input at the same point reproduces the miss. A later takeoff can succeed. |

Workers see the same planned interaction within their own scope. A parallel audio or UI worker can see who plans to produce the event. When the producer finishes, Studio prioritizes their final message over progress chatter and ranks files they reported among the actual files on disk.

For follow-ups Studio carries a small historical comparison through planning, production, integration and QA. It identifies the earlier run and distinguishes native checks, playtester observations and cited capture paths. An earlier report cannot establish a new pass. This reuses information from existing turns. Choosing to start another build or test can consume provider credits.

## Research behind the briefs

| Area | Decision | Reading |
| --- | --- | --- |
| Coordination | Give workers distinct outputs, prerequisites and boundaries. Measure the result separately from what agents claim. | [Anthropic on multi-agent coordination](https://www.anthropic.com/research/multi-agent-research-system) and [OpenAI on evaluation](https://developers.openai.com/blog/eval-skills) |
| Game feel | Start with a player decision. Try inputs on both sides of the timing window and replay at different frame rates. | [Mechanics, Dynamics, Aesthetics](https://users.cs.northwestern.edu/~hunicke/pubs/MDA.pdf), [Celeste and Forgiveness](https://www.maddymakesgames.com/articles/celeste_and_forgiveness/index.html), [Fix Your Timestep](https://gafferongames.com/post/fix_your_timestep/) |
| World and concept | Check traversal in a rough layout before committing detail. Keep silhouettes, scale and palette consistent across reference views. | [The Level Design Book](https://book.leveldesignbook.com/process/blockout) and [OpenAI image prompting](https://developers.openai.com/api/docs/guides/image-prompting) |
| 3D production | Verify mesh data, joints, vertex weights and animation tracks. Reload an export before handing it off. | [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) and [Khronos skinning tutorial](https://github.khronos.org/glTF-Tutorials/gltfTutorial/gltfTutorial_020_Skins.html) |
| Lighting and UI | Check the same scene with effects on and off. Preserve contrast, focus and player cues over the busiest frame. | [Three.js OutputPass](https://threejs.org/docs/pages/OutputPass.html) and [Xbox accessibility guidelines](https://learn.microsoft.com/gaming/accessibility/guidelines) |
| Engine checks | Compare client and server views on Roblox. Distinguish editor results from performance on a player device in Unity. | [Roblox testing modes](https://create.roblox.com/docs/studio/testing-modes) and [Unity profiling](https://docs.unity3d.com/2022.2/Documentation/Manual/profiler-profiling-applications.html) |
| QA | Exercise start, play, failure and retry. Check game captures and runtime state together. | [OpenAI playtest checklist](https://github.com/openai/plugins/blob/main/plugins/game-studio/references/playtest-checklist.md) and [Anthropic on agent evaluation](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) |

## What Studio verifies

Run `node --experimental-strip-types --test harness/director.test.mjs` after installing the UI dependencies. The tests use fixtures and local Three.js. They do not contact model providers.

| Fixed scenario | Before (`adef084`) | Revised |
| --- | ---: | ---: |
| Assignments receiving the original pitch on the same 15-task plan | 12 | 15 |
| Assignments receiving an instruction intended only for the planner | 12 | 0 |
| Integration prompt with 20 long multilingual reports and 200 file paths | 58,502 bytes | 18,755 bytes |

The native limit is 40,000 bytes. The integration test checks that the prompt fits and each contributor is represented. A separate loader test plays a joint track on a small skinned mesh. The production check covers ordinary embedded GLB data. It cannot certify visual quality, full glTF conformance or use of the model in a specific game.

**QA passed**, **Needs fixes** and **Untested** reflect the playtester's verdict. **Report ready** means no clear verdict was supplied. A successful agent turn alone cannot establish a playable build.

## How to compare game quality

Run the same starting project and budget with each version, holding the provider, model, engine and available tools constant. Repeat each scenario and hide version names from the reviewer. Use the train jump above, a 2D courier with four-direction sprite animation, and an existing game with a broken restart. Record whether a new player can find the goal, predict the outcome, recover from failure and replay without stale state. Check the loaded asset paths, compare captures at the same moment and track time, cost and manual interventions. Count unavailable runs separately from observed defects.

The live briefs are in [specialists.ts](../ui/src/specialists.ts). [workflow.ts](../ui/src/workflow.ts) assembles each assignment. The [prompt library](prompts.md) contains separate recipes for manual use.
