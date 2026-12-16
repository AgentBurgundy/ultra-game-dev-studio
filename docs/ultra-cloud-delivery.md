# Ultra Cloud and Teams delivery plan

> This plan covers an optional managed service. For current features, see [Cloud & Teams](cloud-teams.md) and [workspace administration on AWS](../cloud/aws/README.md).

**Proposed architecture** · [Product plan](ultra-cloud-and-teams.md)

The first release should let a developer send a private playtest, shut down Studio, and come back to feedback attached to the right build. A tester needs a browser to respond and a compatible computer to run the downloaded game. The service never runs the game.

## Keep execution on the developer's machine

Cloud gives an individual a private workspace. Teams adds shared membership to the same service. Both use a React guest site, a small Rust API built with Axum, managed identity, PostgreSQL and private R2 storage. Isolated workers inspect uploads. The hosted service has no endpoint for launching an editor, invoking an AI provider or approving a local tool call.

| Existing Studio surface | Integration |
| --- | --- |
| [Test and share](../ui/src/ProjectActions.tsx#L92) and [Tester ZIP](../ui/src/TesterPackage.tsx#L49) | Keep local export available offline. Add **Create private playtest** after preview. Show recipients, files, size, instructions, known gaps and expiry before confirming. |
| [Unreal identity](../src-tauri/src/play/unreal/identity.rs#L121) and [tester package export](../src-tauri/src/play/share.rs#L133) | Start with verified Windows Unreal packages. Preserve the build fingerprint and separately verify the exact ZIP digest. Other engines get feedback-only sessions with a developer-supplied label. |
| [Quality review](../ui/src/QualityReview.tsx#L133) and [player sessions](../ui/src/PlayerSessions.tsx#L5) | Add an inbox keyed by playtest. Attach observations to an existing QA job only when project and build fingerprint match. Never infer identity from the latest job or folder name. |
| [Offline form](../ui/src/playerFeedback.ts#L6) and [template validation](../src-tauri/src/play/share.rs#L65) | Keep the offline v1 template and hash unchanged. Build a separate hosted form with the same route, friction, retry and optional AI consent fields. |

## Identity and authorization

Desktop members sign in through managed OIDC using the system browser and authorization code flow with PKCE. Validate state, nonce, issuer and audience. Store refresh credentials in the OS credential store. Follow [native app OAuth guidance](https://www.rfc-editor.org/rfc/rfc8252). Cloud sign-in is optional for local work.

An **Owner** controls membership, policy, billing and deletion. An **Editor** can triage feedback and prepare playtests in assigned projects. External invitations and publication require an explicit project grant. A **Reviewer** can comment on assigned projects. Only a designated approver can accept a specific revision. A **Tester** can access only the named invitation, its approved download when present and their own submission. A review decision grants no permission to access a workstation, spend credits or publish. Keep [mobile pairing](guide.md#control-studio-from-your-phone) independent.

Give each recipient a separate revocable invitation. Opening its opaque link displays a generic verification page. Require a single-use email code sent to the invited address. Limit attempts and resends, expire codes and store only keyed digests. Exchange the verified invitation for a short-lived, secure, HTTP-only cookie scoped to the guest site. Check origin and CSRF protection on writes. Recheck the grant, workspace, release state and expiry on every request. A forwarded link alone reveals no project data. Never log codes, link secrets or signed URLs.

Use a non-owner PostgreSQL runtime role without `BYPASSRLS`. Set authenticated identity and workspace inside each transaction. Enforce [row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) on tenant tables, including write checks and guest-specific visibility. Use composite foreign keys to prevent cross-workspace associations. Require both API permission checks and database tests under the real runtime role.

## Data and request contracts

Studio stores [local numeric IDs, paths, usage and jobs](../src-tauri/src/store.rs#L98) in SQLite. [Director conversations](../ui/src/useDirector.ts#L193), [custom agents](../ui/src/customAgents.ts#L36) and [Workshop drafts](../ui/src/world/Workshop.tsx#L133) also live in the webview. Keep an explicit local binding from account, workspace and cloud project UUIDs to a local project. An existing [team brief ID](../ui/src/team.ts#L48) can suggest a match for confirmation. Never replicate the database or browser storage wholesale.

| Record | Required contract |
| --- | --- |
| Project and playtest | Workspace and project UUIDs, immutable playtest UUID, creator, mode, label, instructions, expiry, state and revision. Replacements get a new ID linked to the prior playtest. |
| Artifact | Playtest ID, platform, local build fingerprint, expected bytes and SHA-256, opaque object key, upload state, scan result and retention deadline. Absent for feedback-only mode. |
| Invitation and attempt | Scope each grant to a recipient and playtest. Derive playtest identity from the grant. Deduplicate submissions by grant and client attempt UUID. Track AI consent separately from sharing with the studio. |
| Decision and event | Actor, workspace, target ID and revision, action, timestamp. Keep feedback text out of audit records. Record reviewer decisions separately from tester observations. |
| Work item and claim | Pin source observations, expected behavior, project revision, assignee and reviewer. A time-limited execution claim identifies the device, run and claim generation. Protect changes with an expected revision and a unique client request ID. |

The hosted inbox is the primary record for hosted reports. Recheck membership, current consent and the selected fingerprint when generating a draft and again before sending. When disconnected, let the developer write a local request without inserting any hosted reports. Withdrawal blocks future use. Explain that it cannot recall text already shared. Keep contact information in the invitation service. Guest submissions cannot request tools or set their own project, build or review status.

## Shared work without remote desktop access

Use a transactional claim for one work item and one device at a time. A second editor sees the claimant and last heartbeat. On a missed heartbeat, mark the device offline. An owner can reassign after acknowledging the risk of overlapping local work. Increment the claim generation and reject progress or publication from a stale claimant. An offline device may still change its working copy. Require reconciliation with the project revision before accepting its changes.

Project members can request a change or cancellation. The desktop displays the request, handles it using local policy and reports an acknowledgement. Show a stopped state only after the local process confirms it. A shared work item can produce a draft, never a shell command or provider permission. Pin every decision to the reviewed evidence, artifact digest and build revision. Provide a desktop diff and explicit import before adopting a shared [brief](../ui/src/team.ts) or [specialist](../ui/src/customAgents.ts).

## Publication and recovery

Keep three independent state machines. A playtest moves from draft through ready to active, then closes or expires. An artifact moves from pending through uploading and quarantine to approved or rejected. Each invitation moves from pending to verified, revoked or expired. A verified invitation can still be revoked or expire. Closing a playtest overrides every grant. Revoking one guest leaves other guests' access intact.

1. **Create.** On explicit confirmation, `POST /projects/{id}/playtests` with an idempotency key. Check access and reserve capacity. Reusing a key with different input returns a conflict. A feedback-only session can move directly from draft to ready.
2. **Upload.** Move the artifact from pending to uploading. Use [resumable multipart uploads](https://developers.cloudflare.com/r2/objects/upload-objects/) with short-lived grants for individual parts. Persist part receipts locally and reconcile after interruption. Recheck the local digest before resuming. Treat [presigned URLs as bearer credentials](https://developers.cloudflare.com/r2/api/s3/presigned-urls/). Only the service finalizes the upload.
3. **Inspect.** Completion moves bytes into quarantine. Independently recompute size and SHA-256. Bound expansion, reject unsafe paths and inspect malware in disposable workers with no provider credentials or general network access. Follow [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html). Errors keep downloads closed. Promotion requires an unchanged artifact, successful inspection and a still-active request. Show the scope of the checks without promising the game is safe or playable.
4. **Share.** Once ready, activate the playtest and issue only the invitations the developer confirmed. Serve downloads as attachments through an authenticated gateway. Check authorization on each new range request. Revocation stops future access, including resumed requests. Previously downloaded copies remain with recipients.
5. **Respond.** Validate submissions server-side. Sync responses by cursor when Studio reconnects. Reuse [route grouping and retest drafting](../ui/src/playerFeedback.ts#L67). Only consenting observations for the selected build enter a human-reviewed draft. Treat all tester text as untrusted data. Nothing is sent automatically to AI.

Commit state changes and an outbox row together. Workers retry with bounded backoff and deduplicate by event ID. Check revision before applying delayed results. On cancellation or expiry, invalidate affected grants and abort abandoned uploads. Keep a completed artifact private until the owner deletes it or its separate retention deadline passes. On removal, enqueue object cleanup and reconcile reservations with stored bytes. Keep limits in workspace policy. Add Stripe later through [signature-verified, deduplicated webhooks](https://docs.stripe.com/webhooks) and reconcile entitlements against current subscription state.

Before external trials, require verified senders, rate-limit invitations and downloads, add a report-abuse route, and give operators a kill switch for hosted distribution. Run the guest site and untrusted files on separate origins. Never render user-supplied HTML or inspect unpublished builds using a public scanning service. Record aggregate counts, bytes, errors and processing times without project names or private payloads. Alert on stalled scans and quota mismatches. Test restoring the metadata database and reconcile object references before turning downloads back on.

## Release gates

| Slice | Acceptance test |
| --- | --- |
| Private feedback | Invite one tester, close the desktop, submit twice with the same attempt ID and reconnect. One response appears. A forwarded link, expired code and second workspace cannot read it. Offline export still works signed out. |
| Windows Unreal delivery | Interrupt upload, resume and compare final checksums. Changed bytes, a failed scan and revocation during inspection each prevent download. Deletion eventually removes uploaded bytes and releases capacity. |
| Teams review | Two reviewers act on the same revision. Preserve both identities and reject stale edits. Replacing the build carries no approval forward. Removing membership blocks the next request. No provider call occurs until a local user sends a reviewed draft. |
| Team execution | Two devices claim one assignment at once. Exactly one wins. Reassign during disconnection, then reconnect the prior device. Its late completion cannot replace the current revision. |
| Consent and retention | Withdraw AI consent after drafting and before sending. The draft is blocked until rebuilt. Expired invitations cannot download. Owner export stays available through the promised grace period and scheduled deletion releases storage. |

Defer source backup until Studio can show coverage and exclusions, restore into a fresh folder and verify each recovered file. Existing [scoped undo](../src-tauri/src/checkpoint.rs#L1) skips files and caps stored data. A downloadable tester ZIP cannot restore the editable game.
