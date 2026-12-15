# Which build would you keep?

Manual playtest for [recommendation 50](README.md#u50). This is an experiment design. There are no results yet.

## Before a model sees the game

1. Pick **one** real question. For a solo creator try “Can I get a game I can play faster?” For an existing team try “Can I land one requested revision while preserving the parts we like?” Choose your primary measure up front.
2. Make two fresh copies of the same starting state per brief. Use the same engine version, machine, allowed tools, local assets, rules and user-level instructions. Keep both copies outside the other agent’s context. The third brief requires an existing scene. Prepare it before the timed test or omit that pair.
3. Use the same model and effort in both workflows. In Studio set all specialist overrides accordingly. Record actual session choices. If a provider falls back or a tool is unavailable on one side, mark that pair as unmatched. A separate trial with Studio’s default routing answers a different question.
4. Set the same wall-time cap for each initial build and another for its revision. Choose a spend ceiling that fits the team. Include every worker and retry. When actual pricing is unavailable record unknown cost and compare time and outcomes separately. Avoid simultaneous jobs competing for the same machine.
5. Start fresh sessions. Alternate which workflow goes first. Paste the exact same first message into both. Answer genuine questions from a prewritten sheet. Count manual fixes and extra instructions. Keep failed attempts.

## Pair 1 · Last train

**First message**

> Make a short, playable side-view game in the supplied project. A courier needs to catch the last train. Use left and right to move, Space to jump, Shift for one midair dash and R for instant retry. Touching a lit sign restores the dash. Make the recharge legible without a text tutorial. Give me one gap that requires the recharge and a clear finish. Use original shapes and local assets. Deliver a runnable build, verify the jump, failure and restart, and tell me exactly what you tested.

**Revision**

> The landing feels slippery. Keep the jump height, air time, level geometry and dash distance. Shorten the slide after landing and make the first grounded frame readable. Show me the same landing before and after.

**Observe** — Can someone discover recharge without coaching? Do they voluntarily attempt the gap again? Measure horizontal travel after contact under the same release input. Check jump height and dash travel against the first build. If distances cannot be measured, mark the comparison unknown.

## Pair 2 · Signal garden

**First message**

> Make a short top-down game in the supplied project. Guide a glowing beetle through three expanding pulses to pollinate a flower. Use WASD to move and Space to dodge. Each pulse needs a clear warning, an active phase and a readable recovery. A missed dodge resets the room. Use shape and timing so the action is readable with the sound off. Give me a runnable build and test an early dodge, an on-time dodge and a retry.

**Revision**

> Make the last pulse easier to read without slowing it. Change only the warning, keep the dodge and collision windows identical and preserve a clear view of the beetle. Check muted play and the first attempt after a reset.

**Observe** — Ask the player to predict which moment matters. Record failed dodges and the first correctly timed dodge. Verify collision timing separately from visual preference. Check that missed attempts leave no duplicate effects on retry.

## Pair 3 · Blind corner

Start from a team-owned level with a third-person follow camera, a corner that hides the player and a reproducible route from spawn to a checkpoint. Save a reference recording and exact route for both runs. Supply the same camera controls and asset list.

**First message**

> Fix the camera on the marked route. Turning the corner behind the pillar hides the player. Keep the route, collision, character motion, normal field of view and level art intact. Keep the character readable through the turn and avoid a jolt when the obstruction clears. Deliver the playable change and replay the supplied route.

**Revision**

> Preserve the fix on the forward route. Make the return trip and a quick reversal midway through the corner equally smooth. Check the same route at the original resolution and a narrower aspect ratio.

**Observe** — Count hidden frames at the same capture rate. Check whether the player loses direction or has to rotate manually. Compare the return path, the reversal, and an unrelated open space for regressions.

## Give each tester a blind pair

Have a coordinator rename the builds A and B independently for each pair. Hide provider names, folders, release notes, timings and prices. Record the mapping separately. Present A first to half the testers and B first to the others. Use fresh players for discovery comparisons or analyze the first exposure separately. A player who learned the mechanic on one version brings that knowledge to the other.

Give both versions the same controls card. Say “Play as long as you like within the time limit. I won’t explain the solution. You can stop whenever you want.” Record voluntary retries before requesting any scripted retry. Ask which build they would keep, why and whether a single moment changed their mind. Allow **A, B, tie or neither**.

Use recordings when live builds are unavailable, and label those results **visual preference only**. A video cannot establish input feel. If only one version runs, count the delivery outcome and skip that blind pair.

## Coordinator sheet

Copy one row per build and revision. Use anonymous tester IDs. Keep private notes out of agent prompts unless the tester agreed to sharing.

| Pair / attempt | Hidden workflow | Build ID | Actual model / effort | Time to control | Total time | Known cost / coverage | Manual fixes | Launch / input / retry | Preserved requirements |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | |

| Tester | Pair | First shown | First unaided success | Voluntary retries A / B | Preference | Moment and reason | Live or video |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

Reveal the mapping after recording judgments. Report playable deliveries over all attempts, median time to first control among playable attempts, observed regressions and raw preferences for each brief. Show costs only with coverage. Keep each brief separate so a strong first prototype cannot hide a poor revision. Several testers on one build give more player observations, not independent build attempts.

**Decision** — If Studio helps only with debugging, prioritize the revision workflow and test again. If both versions play equally well but Studio takes longer, measure setup, scheduling and repeated approvals before adding roles. If Studio wins a small trial, repeat it with a different team and project before making a general claim.
