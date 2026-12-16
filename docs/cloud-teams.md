# Cloud & Teams

Open a game and choose **Cloud & Teams**. The board starts on this computer. Local planning, running your own providers and optional private GitHub boards do not require an Ultra Teams plan. Each provider has its own permissions and costs.

**Cloud sync** shares the board. Paid workspaces also share machine availability and assignment status. Use your normal source control for game files and assets. Share playable builds separately.

## Try a checkpoint feature

Choose **Plan with Director → Try checkpoint example**. Adjust the paths to match your game, then add these assignments. This example uses no AI credits.

| Assignment | Who takes it | What to check |
| --- | --- | --- |
| Restart at the latest checkpoint | You | Reach the second checkpoint and retry twice. Both attempts return there. |
| Show the active checkpoint | A teammate | The HUD shows the name once per activation and retry. |
| Connect checkpoints to the HUD | Either of you, after both handoffs are accepted | The gameplay event reaches the HUD exactly once. |
| Verify checkpoint recovery | A playtester, after integration is accepted | Record the spawn and message before and after each retry. |

For your own milestone, use **New assignment** or enter a goal and choose **Generate plan**. Generation uses your provider and may cost money. Review each specialist, deliverable, file scope, check and prerequisite. Saving adds cards without starting workers.

You can also ask Director “Which assignments are waiting for the HUD?” or “Split checkpoint recovery into work for my teammates.” Director can inspect the active board or open the planner with an editable goal. Check the proposed goal before generating assignments. The regular build plan stays separate.

## Pair computers on a paid Ultra Teams workspace

Hosted sync starts off. The [workspace operator](../cloud/aws/README.md) verifies payment and sets an expiry for the whole workspace. There is no in-app checkout. Studio checks access automatically before sending a board or redeeming an invite.

Open your own copy of the game on each computer. Release or submit local claims before connecting. If the game already uses another board, disconnect it first.

1. **Owner** — For first-time registration, send the operator your public fingerprint from **Cloud sync → Advanced setup → Owner fingerprint**. On that same installation, choose **Cloud sync → Start a team**. Paste the HTTPS workspace setup link the operator supplies. Check **Preview the full board**, then choose **Create team** to share it.
2. **Owner** — Choose **Copy invite link** and send it privately to one teammate. Each link grants edit access to this board, works once and expires after 15 minutes. Create a separate link for each computer.
3. **Teammate** — Copy the trusted invite, open the right game and click **Join team** at the top of **Cloud & Teams**. This reads the clipboard and joins directly. If clipboard access fails, paste into **Team invite** and submit.

**Prefer to review first?** Paste the link anywhere in the Studio desktop app or open it through a registered desktop link handler. Check the game and workspace in the invitation banner, then choose **Join team** or **Dismiss**. Opening a link alone cannot enroll the computer. On Windows, direct opening is optional. In **Cloud sync → Advanced setup → Windows invite links**, choose **Enable invite links on Windows**. Clipboard history, link history and process arguments can expose invites. [Handle invitations safely](../SECURITY.md#team-invitations).

### Split work across machines

1. On each computer choose the providers and worker slots to offer in **Cloud sync**, then **Save availability**. Keep **Cloud & Teams** open to share status. Slots estimate capacity. Check provider limits and costs separately.
2. In **Assignments**, choose **Distribute ready**. For the checkpoint example, route gameplay to the desktop and the HUD to the laptop. Check each provider before **Send to machines**. This routes cards without starting workers.
3. On each computer choose **Claim ready → Run ready**, review the prompts and start selected workers locally. Teammates can see when a report is ready. Share the handoff separately.

If a destination goes offline, choose **Clear route** on an unclaimed card to redistribute it. The owner can **Revoke** another computer’s access. Revocation cannot stop its running workers.

**Reconnect** — After disconnection or expiry, Studio opens the separate local board. Shared edits stay on the workspace. After renewal, use **Cloud sync → Reconnect** in the original profile. If no saved connection appears, use **Advanced setup → Reconnect with board ID** and the server address and board ID from a connected machine’s **Connection details**. A new computer needs an invite.

## Bring in a teammate through GitHub

1. Each person opens their copy of the game and [signs in with GitHub CLI](guide.md#connect-github). Use a private GitHub.com repository with at least one commit. For a public game, use a separate private board repository.
2. Release or submit local claims. In **Cloud sync**, enter `owner/repository` and choose **Check repository**. Verify the account, game and engine. Read the preview before confirming.
3. Choose **Publish board** to copy your board to GitHub, then **Copy join instructions**. Teammates check the same repository and choose **Join team** in the GitHub preview. Everyone’s local board stays separate.

Manage collaborators on GitHub. Readers can view the board. Writers can claim, edit and review work, subject to branch rules. Each save commits `UltraTeam.json` to `ultra-studio-teams`. Keep this single-file branch separate from the default branch. Each repository holds one board of up to 120 assignments and 384 KiB. While the shared board is visible, Studio checks for changes every 45 seconds. Use **Refresh board** to check sooner.

## Claim and run work

Take the first checkpoint card with **Claim assignment** and have your teammate claim the second. Claims belong to an account and device. Cards with overlapping files or folders wait while the other card is in progress or in review. Use comma-separated project-relative paths. Scopes guide workers but cannot isolate their tools or prevent outside edits.

- **One worker** — Check the provider, model and effort. Choose **Review AI assignment**, inspect the prompt, then **Start worker**. Use **View activity** or **Stop worker** on the same computer.
- **Several workers** — Use **Claim ready** to take available work with separate scopes on one computer. Choose **Run ready**, review prompts and select workers. They can run in parallel and use provider credits. Retry a previous run from its card.

## Review and pass the work on

1. Test the changes, then commit and push the game files separately using your usual Git workflow.
2. Choose **Prepare handoff**. Describe changed paths, results and gaps. Edit any worker report you use as a draft. Optionally attach the full 40-character game commit ID, then **Submit for review**. **Use local HEAD** excludes uncommitted edits.
3. A writer checks the result and chooses **Request changes** to reopen the card or **Accept handoff** to unlock dependent work. Acceptance starts no jobs. Once both checkpoint cards pass, integrate the changes locally before connecting the HUD.

For linked commits, open the game at the Git worktree root. Each prerequisite commit must equal or be an ancestor of local `HEAD`. Fetching alone may leave your checkout behind. If your team squash-merges, attach the final merged commit when submitting the handoff.

## Share direction safely

**Brief & agents** lets you compare before sharing or applying. Applying a brief replaces reference selections, skips unavailable images and retires pins missing from the shared brief. Images stay on disk. Install an exact copy of a shared specialist before running its assignment. Installation leaves automatic Director assignment off. Create a new template to change instructions already used by a card.

Paired machines can see shared notes, handoffs and published prompts. GitHub readers can also see earlier versions in repository history. Keep secrets and sensitive paths out of shared text. Logins, model choices, chats, raw reports and approvals stay off the board. Review shared instructions and [worker permissions](guide.md#working-locally) before running. The selected provider can receive shared context and inspect your checkout.

## Recover from a conflict

- **Board changed or save uncertain** — Copy unsaved text before reloading. Refresh, check **Activity** and the affected card, then reapply only missing changes.
- **Claim stuck on another device** — Confirm the old worker has stopped before using **Recover claim**. Recovery cannot stop a remote process.
- **Need to disconnect** — Release or submit claims first. Disconnecting restores your separate local board. It leaves remote claims, history and running workers intact.
