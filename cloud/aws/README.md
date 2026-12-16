# Operate a paid Ultra Teams workspace on AWS

Use one computer to plan work for several installations of Ultra Studio. Each installation runs its own AI provider against its own copy of the game. The AWS service coordinates the team while the owner's computer is offline. It never runs an AI worker, holds a provider login, or copies a game directory.

**The public template starts disabled.** One AWS stack serves one workspace with one registered owner and one paid period. A workspace can hold multiple boards. Every paired computer can read and edit its board. Only the owner can invite or revoke machines. Pair machines separately for each board.

The operator controls the account that hosts a paid workspace. Distributing the source lets someone run their own infrastructure. It gives them no access to your deployed service, your signing identity or your AWS account. Keep production deployment permissions separate from the public repository and its CI jobs.

## First deployment

1. Ask the owner to open a game in **Cloud & Teams → Cloud sync → Advanced setup → Owner fingerprint** and choose **Copy fingerprint**. Verify the 64-character public **OwnerKey** through your normal account verification process. Keep the original Studio profile. Its signing key cannot be exported through the app.
2. In the [AWS CloudFormation console](https://console.aws.amazon.com/cloudformation/home), check the account and Region. Choose **Create stack → With new resources**. Upload the generic [ultra-teams.json](ultra-teams.json) file and enter the owner fingerprint as a stack parameter. Leave **PaidThrough** at its default of `0`. Keep deployment parameters and outputs out of source control.
3. Name the stack, for example `ultra-teams`. Match the fingerprint to the owner's computer. Review the resources, charges and permissions, then acknowledge IAM role creation and submit. The template uses a generated role name and requires `CAPABILITY_IAM`. No AWS key belongs in Studio.
4. Record **TeamEndpoint** and **BoardTable** privately after `CREATE_COMPLETE`. The endpoint rejects signed board operations with HTTP 402 while access is off. After [activation](#activate-renew-or-suspend), send **TeamEndpoint** privately to the verified owner as the **Workspace setup link**.
5. On the registered computer, have the owner choose **Cloud sync → Start a team**, paste the setup link, review **Preview the full board** and choose **Create team**. Studio verifies access automatically. Check **Active until** against the paid period.

## Activate, renew or suspend

1. Verify the settled payment, workspace identity and paid period in your billing records. This pilot uses manual provisioning. Studio has no payment processor or checkout integration.
2. Update that workspace’s existing stack. Preserve **OwnerKey**. Use the previous template for a billing-only change. Set **PaidThrough** to the exclusive end of the paid period as a ten-digit Unix timestamp in seconds, UTC. Convert the date from the verified payment record, including its timezone. For renewals, use the updated end date. For immediate suspension set it to `0`. Never put a customer’s date in the public template.
3. Review the change set. Only the service function should need an update. Stop if the API or table would be replaced. Wait for `UPDATE_COMPLETE`. For an existing board, refresh or reconnect and verify **Active until** or the return to local mode. Upgrades from the original pilot require the new template and an explicit **Reconnect**.
4. After expiry, users see their separate local boards. The service keeps existing shared boards and memberships for reconnection. Suspend access independently of data retention. Disabling the plan does not terminate a running AI job or remove AWS resources.

The desktop verifies the plan before submitting a name, board or invitation. Its saved expiry only controls whether to attempt reconnection. Lambda uses its own clock and the operator's setting on every request. A local flag, fabricated expiry or modified desktop cannot activate a managed workspace. The signed `access` check discloses only the workspace deadline to callers with the endpoint. Board requests also require the appropriate owner, invitation or membership. A new local board contacts no AWS service.

## Verify two machines

The owner chooses **Copy invite link** and sends the link privately. On the second computer, open a local copy of the same game, copy the invite and click **Join team** at the top of **Cloud & Teams**. To review the game and workspace before joining, paste the invite anywhere in Studio instead. [Pairing and optional desktop links](../../docs/cloud-teams.md#pair-computers-on-a-paid-ultra-teams-workspace).

An invite grants board editing access once and expires after 15 minutes. Protect it from [clipboard history and launch logs](../../SECURITY.md#team-invitations). Pairing starts no workers.

1. On the desktop, enable a provider such as Codex, offer **1 worker** and choose **Save availability**. On the laptop, choose a provider such as Claude Code and do the same. Start with the providers you actually have. Each machine uses its own local account, policy and model catalog.
2. Keep **Cloud & Teams** open on both. Verify two machines and two free slots. Status updates approximately every 25 seconds. An installation appears offline after 90 seconds without an update. **Refresh board** checks immediately.
3. In **Assignments**, use **Plan with Director → Try checkpoint example**. Review the file scopes and add the four cards. Choose **Distribute ready**. Check that gameplay goes to the desktop and the HUD goes to the laptop. You can adjust the destinations before **Send to machines**. This reserves the assignment for the destination without launching an AI session.
4. On each machine choose **Claim ready**. A simultaneous edit can produce a stale-board warning. Refresh and claim the remaining card. Confirm the two claims show different owners. This is a complete routing smoke test with no AI generation.
5. To run real work, open **Run ready**, check each provider and prompt, then select and start the worker locally. Provider usage can cost money. Workers run on each computer even when they work on the same milestone. Slots are a planning aid. They do not enforce provider limits, measure remaining subscription credits or isolate source files.
6. Push tested changes through your normal source control. Submit a concise handoff with an optional full Git commit ID. The other computer can accept it or request changes. Integrate the accepted source commits locally before the integration worker starts. The playtester waits for integration acceptance. [More about handoffs](../../docs/cloud-teams.md).

## Operate and recover

- **New assignments and status** appear on the idle board. A change during an open review requires a refresh. Save any draft text separately before refreshing. On a timeout, check Activity before repeating an edit.
- **Machine unavailable** — Select an unclaimed card and choose **Clear route** to redistribute. Confirm a worker has stopped before recovering an existing claim. Revocation, pausing and disconnection cannot terminate a process on another computer.
- **Reconnect** — In the original profile, choose **Cloud sync → Reconnect**. Try this first after a lost response to creation or pairing. If needed, use **Advanced setup → Reconnect with board ID** with the server address and board ID from **Connection details** on a connected computer. Check the system clock if authentication fails.
- **Access removal** — Use **Revoke** on the owner. The service checks membership on every new request. Existing copies of shared text remain on other machines. An unused invitation is a separate grant until consumed or expired. Disconnecting locally leaves membership intact.
- **Key loss** — A new profile has a different signing identity. Invite it as a new machine. Changing the stack parameter authorizes new boards and does not transfer ownership of existing boards. There is no in-app owner recovery. Protect the owner profile and keep an AWS recovery plan for the table.
- **Upgrades** — Update the existing stack with the new template. Retain the original OwnerKey. Review the change set for replacement of the API or table. Each board supports up to 16 machines, 120 assignments and 384 KiB of board text.
- **Costs and removal** — Set a budget and monitor requests, errors, throttles and storage. A public HTTPS endpoint can incur usage charges even for denied traffic. The stack sets request throttles and seven days of Lambda log retention. Deleting the stack removes the API and function. [CloudFormation retains the board table](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html) after a successful deployment. Storage and point-in-time recovery charges may continue. Record the table name, preserve any required data and review retained resources separately.

## What runs in AWS

API Gateway receives signed HTTPS requests on `POST /v1`. An on-demand [Node.js Lambda](https://docs.aws.amazon.com/lambda/latest/dg/lambda-nodejs.html) verifies the P-256 signature, intended endpoint, nonce, timestamp and membership. DynamoDB stores the current board, machine status, invitation digests and short-lived replay records. [Transactional writes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html) check membership and the board revision together. Machine status updates leave the board revision unchanged.

Shared data includes machine names, public identifiers, provider IDs you offer, running and report-ready task IDs, board content and any text you choose to share. Treat shared instructions as untrusted. The signing key lives in the local WebView profile. The public template contains no installation fingerprint or deployed endpoint. This is a small team deployment with trusted writers. It has no public signup, managed AI inference, source hosting or build storage.

## Local verification for contributors

Run these from the repository root with Node and the UI dependencies installed. The service tests inject an in-memory store. The browser test uses two disposable profiles with signed messages and simulated AI providers. They require no live AWS account.

```powershell
node cloud/aws/template.cjs --check
node --test cloud/aws/service.test.cjs cloud/aws/template.test.cjs
node --experimental-strip-types --test harness/collab-aws.test.mjs harness/collab-machines.test.mjs
node harness/aws-teams.mjs
```

After editing the Lambda handler, run `node cloud/aws/template.cjs` to regenerate the standalone template and `node scripts/check-public-cloud.mjs` before staging or pushing. The desktop and GitHub release artifacts do not ship the stack template.
