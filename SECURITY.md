# Security at Ultra Studio

**[Report a vulnerability privately on GitHub](https://github.com/AgentBurgundy/ultra-game-dev-studio/security/advisories/new)**. Use this channel for unexpected file access, command execution, exposed project data, pairing problems that grant access, or concerns about a release or update.

Include the Studio version or commit, operating system, affected feature and the smallest steps that demonstrate the problem. Describe what you expected to be protected and what actually happened. Use a disposable project and example data. Keep sensitive details out of public issues, pull requests and screenshots.

Remove tokens, local account names, private game assets, chat history, database files, pairing URLs and QR codes. If a credential was shared, revoke it at the provider. For an exposed phone session, use **Disconnect phone** in Studio and pair again.

For routine crashes, setup questions or design suggestions, use the [public issue forms](https://github.com/AgentBurgundy/ultra-game-dev-studio/issues/new/choose).

## Publishing Cloud and Teams changes

Keep customer boards, invitations, personal CloudFormation downloads and deployment outputs outside the repository. The public [AWS template](cloud/aws/ultra-teams.json) must have no default owner and must ship with paid access disabled. Only the operator of a hosted stack should configure that stack's owner and access period after verifying payment. A client setting cannot authorize access to the hosted service. Anyone running a separate copy controls their own infrastructure.

Before pushing, run `node scripts/check-public-cloud.mjs` from the Git root. It checks tracked files, staged changes and unignored new files for common deployment identifiers, template overrides, invitations and credential files. The check reports the path and category without printing matching content. Review the staged diff too. This check cannot detect every secret or inspect Git history. CI repeats it before packaging, after the code has already reached GitHub.

Use disposable identities and synthetic endpoints in tests.

## Team invitations

**Copy invite link** creates a single-use grant to read and edit a paid board. Send it privately. Anyone with the link can redeem it for 15 minutes. Hiding the link or disconnecting does not invalidate it. If it leaks, monitor **Cloud sync → Team machines** through expiry and use **Revoke** on unfamiliar computers. Revocation cannot stop local workers or recall existing copies.

Only use **Join team** with a trusted link on the clipboard. That button joins directly. Pasting an invite elsewhere in Studio or opening it through the desktop link handler displays a review banner first. Verify the game and destination before joining. Members still choose which workers to run on their computers.

Clipboard managers and synced histories may retain copied invites. Opening links can also expose them in browser or OS history, process arguments and diagnostic logs. Keep invites out of prompts, screenshots, support tickets and shell commands. Windows link handling is optional and per user. See [pairing options](docs/cloud-teams.md#pair-computers-on-a-paid-ultra-teams-workspace).

## Working with projects and providers

- **Opening a game.** Start with **Local scan only**. Inspect unfamiliar scripts and plugins before starting an agent, engine or playtest. Run untrusted projects in an isolated environment without personal credentials.
- **Sending work.** Agents can run commands and change files. Use a dedicated checkout, keep a recovery point and check the requested paths before approving changes. Assignment folders alone do not isolate a process from your computer.
- **Sharing context.** The selected provider can receive project context and attachments. Check the team’s provider selections and the files you attach. Use the local Studio tour to explore without sending a prompt.
- **Reviewing contributions.** Check workflow changes, build scripts and dependency updates before approving a fork run. Avoid running a contributor’s checkout in a session with access to provider accounts, signing keys or publishing credentials.

## Getting a trusted build

Download from [this repository’s releases](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest). Compare the exact file with the release’s `SHA256SUMS.txt` and follow the [verification and recovery guide](docs/release.md). The Windows executable is unsigned. The macOS app is ad-hoc signed and has no notarization.
