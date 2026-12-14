# From an asset idea to a playable result

Open **Prompts** in an existing game, choose an asset recipe, select a source and describe where it belongs. For example, choose a finished crate GLB and enter “Place beside the starting flag, waist high, clear of the path.” **Add to game** starts the Director using your configured providers. **Review in Director** opens a draft instead. **Save prompt** writes the recipe text only.

Finished files go straight to integration and playtesting. For new work, Studio assigns the appropriate specialist and uses the existing reference review process where applicable. It checks for a playable project before dispatch. The selected AI still needs the right local tools to create, import, rebuild and run the game. Files are shared with the selected providers. The attachment limit is 8 MB per file and 256 KB for text or shader source. For larger exports, place a supported file in the project and choose it from the project list.

## What the audit found

Reproductions exposed a collapsed mesh, zero skin weights, repeated poses and a report claiming a pass despite a failed launch. Earlier checks accepted them. See [regression cases](../harness/quality-cases.mjs), [Director dispatch scenarios](../harness/studio-smoke.jsx) and [capture checks](../src-tauri/src/evidence.rs).

The list below counts changes to behavior, instructions, checks and inspection tools. Specialist instructions guide the AI. The automatic checks inspect specific properties of the delivery. A finished assignment means the agent returned work. QA still reports an independent verdict.

The GLB inspector covers embedded, dense, uncompressed production exports. It checks structural plausibility, including whether any supported skeletal motion exists. One moving take cannot establish the quality of every take. Unity text curve checks are heuristic. Binary Unity clips, FBX and external glTF need engine verification. A screenshot can establish that a distinct image was returned. It cannot establish the depicted action, movement quality or enjoyment.

For a useful playtest, watch a new player without coaching. Record the first choice, the first moment of confusion and whether they choose to try again. Change one thing, replay the same route and compare results. Use **Player observations** to capture those notes. Only share them when you choose to send the draft.

## 100 improvements

### Add an asset to a running project

1. Start a Director assignment directly from any of 14 supported asset recipes.
2. Review the request in the Director first if you want to change it.
3. Send the edited description and the separate negative prompt together.
4. Attach a finished export and keep the original as the source.
5. Select a compatible nonempty file from the current project, excluding playtest captures.
6. Describe the placement or let the Director choose a visible use in the first playable area.
7. Keep the selected project engine even when the recipe mentions a different engine.
8. Check that the selected source still exists and matches the requested asset type before launching.
9. Skip concept generation and production assignments for a finished file.
10. Constrain the queue to the requested asset, integration and an independent check after restart.

### Director and specialist briefs

11. Ask the Director for a player choice that could disprove the intended experience.
12. Specify the play camera, controls, target device and frame budget when known.
13. Ask for a cheap playable blockout to test the signature action before expensive polish.
14. Ask the import specialist to trace an input to visible feedback and distinguish shipped behavior from plans.
15. Ask the integration engineer to compare a risky moment before and after a fix with identical inputs.
16. Give specialists an engine-specific check for Unity import settings, Three.js loaders or Roblox bones.
17. Select up to two relevant gameplay experiments from the task and design.
18. Prioritize plausible rig and actor files while excluding sample, fixture, test and backup directories.
19. Keep resumed rig assignments focused on their recorded work instead of unrelated model candidates.
20. Include the specific failed export check when retrying a rejected delivery.

### Art direction and modeling instructions

21. Use a shared scale and test recognition at small size in concept references.
22. Identify one defining shape that must survive the handoff from concept to production.
23. Compare character head ratio, shoulder width, stance and negative spaces before detailing.
24. Inspect profile and rear silhouettes at the intended play camera size.
25. Give the rigger the rest mesh, units, forward axis, socket landmarks and rigid regions.
26. Rotate moving prop parts around their real pivots and check the collision envelope.
27. Stress modular scenery with a repeated row, mirrored corner and sloped join.
28. Hand off level anchors, grid spacing and tested traversal bounds.
29. Compare material seams, mip bleed and highlights in neutral and in-game lighting.
30. Inspect native sprite pixels on light and dark backgrounds and verify gutters, pivots and timing.

### Motion and interaction instructions

31. Reload rig exports from disk and compare bind and rest poses.
32. Stress an asymmetric reach, deep crouch, torso twist and planted foot from two angles.
33. Report the rig path, bone map, socket transforms and worst stress pose to the Animator.
34. Block key poses before polishing curves and identify the first visible response and support change.
35. Measure foot drift relative to the supporting surface, including moving platforms.
36. Try early release, abrupt reversal and interrupted recovery.
37. Reimport every take on its intended rig and report contact time, travel ownership and exit window.
38. Compare authoring and runtime poses at matching times and trace masks and event order through blends.
39. Test edge jumps and buffered landings against collision timing in traversal games.
40. Compare a tap, full action chain, miss and interruption for dropped or repeated gameplay events.

### Gameplay, feedback and reliability instructions

41. Compare two timings or feedback variants on the same playable route.
42. Test navigation without hints and recover from a wrong turn.
43. Compare steering, traction, recovery and camera lag through the same bend at two speeds.
44. Try an invalid puzzle move and verify recovery before attempting a second solution.
45. Check the interface at minimum resolution with long text, alternate input and focus loss.
46. Listen for stacked audio triggers and loops that survive a restart.
47. Toggle shaders at peak intensity and verify that the next decision stays readable.
48. Compare post-processing on matched frames, including reduced motion and exposure changes.
49. Measure warmed frame times and report hardware, sample length, percentiles and the worst hitch.
50. Exercise duplicate network messages and reconnects for repeated rewards.

### Automatic export checks

51. Inspect every applicable export in the supplied delivery list serially.
52. Identify a missing explicitly scoped GLB, Unity clip or PNG by its path.
53. Reject empty exports and show the filename of an unreadable delivery.
54. Reject production GLBs with external resources or malformed chunk boundaries.
55. Check the active GLB scene for missing nodes, cycles and repeated parents.
56. Validate supported accessor types, stride, offsets and byte bounds under a work budget.
57. Reject non-finite vertex positions.
58. Check triangle counts and index ranges.
59. Reject mesh primitives with no nonzero-area triangle.
60. Decode PNG sprite sheets and flag unusable dimensions or uniform sampled pixels.

### Automatic rig and motion checks

61. Check that a skinned mesh is reachable in the active scene.
62. Validate skin joint references against the scene.
63. Check inverse bind matrices for coverage and finite entries when present.
64. Require consistent vertex, joint and weight counts.
65. Check per-vertex joint indices and normalized weight totals across influence sets.
66. Reject duplicate animation targets and unsupported interpolation on inspected transform tracks.
67. Require finite, nonnegative, strictly increasing key times and matching sample counts.
68. Check rotation norms and cubic tangent values.
69. Look for changing transforms on the weighted skeleton or its ancestors, accounting for equivalent opposite-sign quaternions.
70. Check Unity text clips for curves, time order and changing values or slopes, excluding event times.

### Playtest evidence and verdicts

71. Trigger short input-driven capture sequences in the Studio browser playtest, retaining room for periodic samples.
72. Give each Playtester its own capture folder, including native game assignments.
73. Discard stale, future-dated, oversized, tiny and unreadable PNG evidence.
74. Reject blank frames and deduplicate decoded pixel data rather than filenames.
75. Match reported captures to verified filenames from that same task.
76. Require at least two distinct frames for a pass and three for a motion check.
77. Require build, inputs, loop, retry, feel and next-test observations for a pass.
78. Request motion timings and an art comparison when the assignment calls for them.
79. Flag a mismatched Unity target, a missing player or detected gameplay source newer than the player.
80. Withhold a pass for an explicit inability to play and surface observed failures even after a positive heading.

### Director review tools

81. Expand and copy the instructions recorded on a dispatched assignment.
82. Show verified frame count separately from reported retry, motion and art checks.
83. List missing evidence beside a returned report.
84. Explain why a claimed pass is marked Untested.
85. Surface game feel and the proposed next test in the report summary.
86. Compare the current report with a prior completed QA report for the same project.
87. Record what a real player tried, where they hesitated, whether they retried and their own words.
88. Keep optional player notes local to the project and task and clear them with project history.
89. Turn observations into an editable, focused improvement request.
90. Open ten additional Director recipes for initial play, responsiveness, replay, character readability, models, rigs, motion, camera, navigation and effects.

### Model and sprite inspection

91. Rotate a model continuously on a turntable.
92. Switch between studio light, dusk and a flat silhouette.
93. Show or hide a ground grid.
94. Jump to front, side or rear views and reset the camera.
95. See material count and clip durations in the viewer.
96. Play at six speeds from one tenth to double speed.
97. Pause, scrub and restart the selected clip.
98. Step forward or back by one thirtieth of a second.
99. Preview a single sprite row and scrub individual cells.
100. Check sprites against a light backdrop and flag a grid that does not divide the image evenly.

## Research behind the changes

- [GDC Animation Bootcamp](https://www.gdcvault.com/play/1020576/Animation-Bootcamp-Animation-Prototyping-for) and [Games User Research](https://gamesuserresearch.com/find-the-fun-measuring-enjoyment-in-games-user-research/) informed the early playable test and the distinction between reported satisfaction and observed play.
- [Riot on clarity](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/) informed silhouette, facing and gameplay-scale checks. [Khronos validator diagnostics](https://github.com/KhronosGroup/glTF-Validator/blob/main/ISSUES.md) informed the subset of mesh, skin and animation tests.
- [Epic on animation in Lyra](https://dev.epicgames.com/documentation/unreal-engine/animation-in-lyra-sample-game-in-unreal-engine) and [Maddy Thorson on input forgiveness](https://www.maddymakesgames.com/articles/celeste_and_forgiveness/) informed the movement and timing experiments.
- Public X discussions were available through indexed archives. [Jude Morey](https://threadreaderapp.com/thread/1581685116786864128.html) discusses timing and exits. [Chris Wade](https://threadreaderapp.com/scrolly/1848740682254496060) describes frequent team playtests. [Daniel Bystedt](https://threadreaderapp.com/thread/1346618972452622344.html) discusses establishing proportions before detailing. These are practitioner examples.
- [Anthropic on context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) and [OpenAI on testing agent skills](https://developers.openai.com/blog/eval-skills) informed the targeted handoffs and scenario tests. No live model ranking or blind comparison was conducted.
