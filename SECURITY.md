# Security at Ultra Studio

**[Report a vulnerability privately on GitHub](https://github.com/AgentBurgundy/ultra-game-dev-studio/security/advisories/new)**. Use this channel for unexpected file access, command execution, exposed project data, pairing problems that grant access, or concerns about a release or update.

Include the Studio version or commit, operating system, affected feature and the smallest steps that demonstrate the problem. Describe what you expected to be protected and what actually happened. Use a disposable project and example data. Keep sensitive details out of public issues, pull requests and screenshots.

Remove tokens, local account names, private game assets, chat history, database files, pairing URLs and QR codes. If a credential was shared, revoke it at the provider. For an exposed phone session, use **Disconnect phone** in Studio and pair again.

For routine crashes, setup questions or design suggestions, use the [public issue forms](https://github.com/AgentBurgundy/ultra-game-dev-studio/issues/new/choose).

## Working with projects and providers

- **Opening a game.** Start with **Local scan only**. Inspect unfamiliar scripts and plugins before starting an agent, engine or playtest. Run untrusted projects in an isolated environment without personal credentials.
- **Sending work.** Agents can run commands and change files. Use a dedicated checkout, keep a recovery point and check the requested paths before approving changes. Assignment folders alone do not isolate a process from your computer.
- **Sharing context.** The selected provider can receive project context and attachments. Check the team’s provider selections and the files you attach. Use the local Studio tour to explore without sending a prompt.
- **Reviewing contributions.** Check workflow changes, build scripts and dependency updates before approving a fork run. Avoid running a contributor’s checkout in a session with access to provider accounts, signing keys or publishing credentials.

## Getting a trusted build

Download from [this repository’s releases](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest). Compare the exact file with the release’s `SHA256SUMS.txt` and follow the [verification and recovery guide](docs/release.md). The Windows executable is unsigned. The macOS app is ad-hoc signed and has no notarization.
