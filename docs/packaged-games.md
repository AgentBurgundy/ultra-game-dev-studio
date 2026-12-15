# Packaging a game and checking its display settings

## Get a Windows player from Unreal

1. Open a trusted game folder that contains the intended `.uproject`. In a mixed checkout, select **Unreal** in **Game details**. If the editor association is ambiguous, resolve that first.
2. Choose **Package game**. Studio uses the matching Unreal installation to build, cook, stage and archive a Development player. The project needs a working default map and the local build tools required by its modules and plugins.
3. Watch the phase under the button. **Cancel packaging** stops the job. An interrupted run can leave temporary files, but the previous archive stays available. New archives appear under `Builds/Studio-…` only after verification.
4. Pick the archive under **Game build** when several are available. Use **Play** to try the packaged game. A source project or an editor module alone cannot satisfy the package check.
5. Open **Test and share** for **Run player check** or **Tester ZIP**. Keep the entire archive together. The executable depends on runtime files and cooked content. Review the ZIP contents and distribution rights before sharing.

An approved Unreal game build also checks for a fresh archive at integration. If the worker didn't deliver one, Studio attempts packaging. If this fails, fix the reported cause and choose **Continue build**. Successful assignments can be reused. A changed package needs a new playtest.

If the linker reports a locked DLL, save your work and close the specific editor or game holding that module before retrying. Studio preserves editors it did not start. A build failure, a missing launch target and a failed gameplay check require different repairs.

## Verify control in a packaged game

**Run player check** launches the selected Development package locally. A game with the opt-in `StudioSmoke` route has 90 seconds to report a map, a possessed pawn, a mapped input that moves it at least 1 cm, and a restart within 10 cm of the original spawn. The game writes observations to a per-run receipt. A missing route cannot produce a pass.

The [worker contract](../ui/src/gameSettings.ts) describes the nonce, receipt path and event order. Keep the route disabled in Shipping. Use a normal playtest to check camera framing, animation quality, meaningful choices and the rest of the game. The control check measures only the reported actions.

## Add settings to a game

Open **Game details → In-game settings**. New full-game plans include a Settings screen from Start and Pause. For an existing game, choose **Draft settings update**, review the request and send it to the Director. **Include in gameplay updates** carries the requirement into future updates. An isolated piece such as a shader can stay separate from the game build.

Studio supplies starter code for supported engines. Workers must adapt it, wire the actual game controls and persist the supported preferences. Choosing a profile alone does not change an existing executable.

| Display tests | Required game captures |
| --- | --- |
| Desktop | 1280×720, 1920×1080, 1680×720 |
| Handheld and desktop | 1280×800, 1280×720, 1920×1080 |
| Ultrawide and 4:3 | 1024×768, 1920×1080, 2560×1080 |
| Mobile and tablet | 390×844, 844×390, 1024×768 |

These sizes are test cases. Available resolutions depend on the display and game. On desktop, try a supported mode while paused. Confirm **Keep**, try another mode and let the 15-second countdown restore the confirmed one. Check focus and input after returning to play. On a device-managed display, check resizing or rotation instead.

For the settings review, Studio checks the dimensions of attached PNGs and requires observations for layout at each size, saved preferences after relaunch and rollback where applicable. The report still depends on the tester inspecting the actual game. A screenshot alone cannot demonstrate that volume, controls or a timeout work.
