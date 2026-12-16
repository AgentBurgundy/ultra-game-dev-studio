# Ultra Cloud and Ultra Teams

> This proposal describes an optional managed service. For current features, see [Cloud & Teams](cloud-teams.md) and [workspace administration on AWS](../cloud/aws/README.md).

Product proposal for the desktop studio and its companion website. No hosted service, price or release date has been announced.

**The first thing worth paying for is a playtest that comes back with an actionable answer.** A developer sends a private build to a friend, closes their laptop and comes back to feedback attached to the right version. They can ask Director to reproduce one issue, make a focused change and invite the same people to try again.

## One workspace model, two reasons to upgrade

| Product | Who it serves | Why they choose it |
| --- | --- | --- |
| Community | Anyone making a game on their own hardware | Create, build, test and ship locally. Bring your own providers. No Ultra account required. |
| Ultra Cloud | One developer working across devices or with outside testers | Keep builds available while the computer is off. Collect private feedback and compare attempts across versions. Add portable project history and verified recovery over time. |
| Ultra Teams | Several people responsible for the same game | All Cloud features in a workspace the studio owns. Give each change a human owner, coordinate specialists and record who accepted which build. |

Offer a workspace selector with **On this computer**, **Personal** and the names of studios the user belongs to. A team subscription includes Cloud. Someone invited to a studio can work there without buying a personal plan. Keep a person's other games and chats private.

**Local is the default.** Signing in lists available workspaces. It uploads nothing. Link an existing game explicitly or create an empty hosted project. Show the destination, people with access and exact items in every first-share confirmation. One local folder can have one active cloud project binding at a time. Moving a personal project into a studio requires a transfer preview, acceptance by the studio owner and a fresh review of invitations.

## The first ten minutes

Imagine a tiny team building *Lantern Harbor*. The question for this playtest is whether a player can reach the ferry without missing the last jump.

1. **Share from the build.** Open **Game build → Test and share**. Keep **Tester ZIP**. Add **Private playtest**. Local export stays available without signing in. If a verified package is missing, show **Package game** or **Collect feedback only**, with the actual blocker. A finished assignment count never unlocks a download.
2. **Check what goes out.** Show Build 42, Windows, package size, file list, controls, known gaps and one question. Separate the package check from the player check. Show whether anyone has tested movement. The developer chooses recipients, download permission and expiry. Default to named invitations, seven days and no access to other builds. Preview the tester page before sending.
3. **Return to work.** Show upload progress, pause, resume, cancel and a retry that preserves completed parts. Send invitations only once the hosted copy is ready. A background transfer still needs the desktop running. Once published, the link works while the developer's machine is off.
4. **Play as a guest.** The tester verifies their email with a code. No Studio installation, subscription, GitHub membership or AI account. The page identifies the sender and platform, shows the controls, known gaps and checksum, and offers a download. A Windows game runs on a Windows machine. A phone can read the brief and submit feedback. Don't imply browser streaming.
5. **Get a useful report.** Ask where they went, what they expected, what happened and what changed on retry. Offer a separate unchecked option to share that attempt with the developer's selected AI provider for a retest. A tester can decline and still submit. Keep testers' identities out of AI context.
6. **Decide what to fix.** In **Playtests → Inbox**, group attempts by build and route. Three people report missing the ferry jump. Two consent to AI use. The developer sees all three and previews the two eligible observations. **Draft retest** prepares a local request to reproduce the miss. Nothing runs until a developer reviews and submits it.
7. **Close the loop.** Keep Build 42 intact. Link Build 43 as a candidate fix, show a comparable run or fresh player evidence and ask the owner before sending new invitations. Keep **Fixed by developer**, **Retested** and **Accepted by reviewer** distinct. A new download never closes a report by itself.

### Why start here

Studio already [packages verified Unreal runtimes](../src-tauri/src/play/share.rs), [captures feedback with consent](../ui/src/playerFeedback.ts) and [supports offline review](../ui/src/PlayerSessions.tsx). Today a tester returns a file manually. The hosted product eliminates that handoff. It can earn revenue before we operate GPU machines or transfer a developer's entire game.

Start with verified Windows Unreal archives because that path exists. For Unity, Roblox, three.js and other targets, let creators open a **feedback-only** session with a version label and player instructions. Clearly mark build identity as unverified. Never attach those observations automatically to an exact-build QA result. Add another downloadable engine when its adapter can check an actual runnable package and the pilot shows demand.

## How the product fits inside Studio

| Surface | Primary decision | Interaction |
| --- | --- | --- |
| Project switcher | Where does this game live? | Show workspace and device. An unlinked game stays local. Opening a hosted project offers review or linking to a local checkout. |
| Director | What needs my attention? | A single inbox item such as “Ferry jump · 3 reports · Build 42” opens evidence. Private chats stay local. Share selected decisions or work requests separately. |
| Test and share | Is this the right build and audience? | Show files, upload size, scan status, expiration and recipients. Offer a test invitation to yourself. |
| Build history | Did we improve the game? | Compare two versions, their route-specific findings, approved screenshots, open feedback and the resulting decisions. |
| People | Who can see or act on this? | Show humans, project access, seat use, pending invites and revoke controls. Keep AI specialists in **Agents**. |
| Workspace settings | What are we paying for? | Show stored bytes by build, monthly transfers, seats, export, retention, billing owner and deletion dates. |

Keep the guest page narrow and mobile friendly. Put the game and build first. Keep navigation, billing and provider configuration out of it. Support keyboard navigation, visible focus and text alongside every status color. Avoid a second chat app or a cloud dashboard that interrupts opening a local game.

## What Teams adds

### A human owns the result

Create a shared work item from an inbox group, a selected asset or a single Director decision. Pin it to a project revision and capture the expected behavior, evidence, human assignee and requested reviewer. A small team can use a list grouped by **Needs owner**, **In progress**, **Ready to test** and **Accepted**. A reviewer can return it to the assignee with a reason.

For the ferry jump, the producer assigns Maya. Maya claims the item on her Windows desktop and chooses her local gameplay specialist. Studio previews the working copy, intended scope, provider and spending limit. Her machine runs the task. Another teammate can see progress and request a change, pause or cancellation. Show **Requested** until the running desktop acknowledges it. If the desktop disconnects, show **Last seen** and require reconciliation before anyone takes over.

When Maya submits Build 43, the reviewer sees the original complaint, the test performed and what remains uncertain. Acceptance applies to the submitted revision. Changing the package resets the release decision. Acceptance grants no permission to merge code, publish to a store or approve a worker command.

### Access by responsibility

| Capability | Owner | Editor | Reviewer | Tester |
| --- | :---: | :---: | :---: | :---: |
| Manage billing, membership and transfer | Yes | — | — | — |
| Change shared direction and assign work | Yes | Yes | — | — |
| Submit a build and invite external testers | Yes | If enabled | — | — |
| Review evidence and request changes | Yes | Yes | Assigned projects | — |
| Accept a specific revision | If designated | If designated | If designated | — |
| Download a build | Granted builds | Granted builds | Granted builds | Invited build only |
| Submit an observation | Yes | Yes | Yes | Invited session only |

Every team project starts private. Owners manage membership. Editors and reviewers need explicit project access. A tester never sees other reports or the member directory. A studio can require an independent reviewer for release candidates. For solo Cloud, the creator makes the decision and the history labels it as self-review.

### Coordinate the game, keep the tools developers use

- **Game direction.** Promote a selected decision to a versioned shared brief. Preview edits against the local brief, then accept or resolve conflicts. Keep exploratory conversations private.
- **Custom agents.** Publish a reviewed name, purpose, base role and prompt as a versioned template. Each project chooses whether Director may assign it. The executing computer chooses its own provider and grants. An edited template cannot silently change an active task.
- **Source and binary assets.** Git or the studio's existing version control owns source. Link a revision and show uncommitted changes separately. Build on the [current reservation UI](../ui/src/TeamPanel.tsx) for named, expiring asset reservations. Show who is editing a map and when the reservation expires. External editors can still write files. Block conflicting Studio dispatches and require reconciliation before integrating offline changes.
- **Ownership continuity.** Offboarding removes access and cancels invitations. Retain studio-owned releases and decisions, show unresolved work and nominate a new assignee. Require ownership transfer before the last owner leaves.

## What Cloud should grow into

| Milestone | Customer promise | Boundary |
| --- | --- | --- |
| Private playtests | Testers can download a reviewed build and leave feedback while you're away. | No source or provider credentials needed. |
| Continue on another device | Review feedback, restore an approved brief, selected references, agent templates and Workshop drafts. | Version conflicts require a choice. Studio shows local dependencies missing from the new machine. |
| Recover a game | Opt into project snapshots that list included files, exclusions, size and verification status. Restore to a new folder and check integrity and engine readiness. | Local undo, a ZIP, a Git commit or a brief alone never earns a “Backed up” badge. |
| Run jobs away from the desk | First use a developer-owned, enrolled build machine with explicit job permissions. Add hosted build minutes only after demand and cost tests. | Separate execution authorization, budgets, licensing review, isolated workers and cancellation. No transfer of personal AI login sessions. |

For recovery, capture a consistent saved revision and flag unsaved editor state. Include required project configuration, source and user-selected large assets. Detect unresolved Git LFS pointers, missing plugins and unredistributable content. Exclude generated caches and credentials. Show **Partial snapshot** whenever essential files are missing. Verify restore on a second computer with real projects before charging for backup. The existing [checkpoint system](../src-tauri/src/checkpoint.rs) serves scoped undo.

## Pricing experiment

Use monthly USD prices as hypotheses. Test them with paying studios before committing to annual plans.

| Plan | Price to test | Included capacity | First reason to pay |
| --- | ---: | --- | --- |
| Community | $0 | Local work uses the developer's own disk and hardware | Keep every existing local workflow |
| Cloud | $15 | 1 creator, 100 GB stored, 500 GB downloads per month | Private links, feedback inbox and version history |
| Teams | $49 | 5 creators including the owner, 300 GB pooled, 1.5 TB downloads per month | Shared ownership, assignments, review and team history |

Reviewers and invited testers do not consume seats. Test $10 per additional editor per month. Keep AI use billed by the developer's provider. Quote any future hosted compute separately, with a hard spending cap. Show usage at 80% and 100%. At the limit, pause new transfers that would exceed the allowance, preserve existing feedback and offer cleanup or an explicit upgrade. Never auto-charge an overage.

For the pilot, offer invited creators one short trial with one build, a 10 GB upload limit and five named testers. No public executable hosting. Start paid uploads at 25 GB per package, show the limit before creating the ZIP and record how often real games exceed it. Large projects can still use offline packages or feedback-only sessions.

**Check the economics with real builds.** At an assumed $0.02 per GB-month, full storage alone costs $2 for Cloud and $6 for Teams. This is a planning allowance, rounded above [R2 Standard's published storage rates](https://developers.cloudflare.com/r2/pricing/). A 25 GB game downloaded by 20 testers consumes 500 GB in one round. Measure that distribution before promising limits. Include scanning, transfer infrastructure, requests, email, payment fees, support, failed uploads and abuse in cost per active workspace. At a proposed 70% contribution margin, total direct costs must stay below $4.50 and $14.70 respectively.

On cancellation, keep access through the paid period. Then disable external links and sharing, offer owner-only export for 30 days and display the deletion date before confirmation. Explain backup retention and any legally required exceptions. A subscription change never removes local games. A revoked link cannot recall copies already downloaded.

## What to build and how to decide

| Order | Deliverable | Exit test |
| --- | --- | --- |
| 1. Prototype | Test the share sheet, guest page and inbox with five developers and five testers. No executable hosting needed. | Four pairs complete the handoff without coaching and can explain who sees what. |
| 2. Private alpha | One personal workspace, a verified Windows package, private named invitations, hosted feedback and an editable retest draft. | Close Studio after upload. A tester reports the problem. Reopen Studio and see it once, on the right build. Revocation, interrupted transfers and AI opt-out all pass. |
| 3. Paid Cloud pilot | Self-service usage, cancellation, export and billing. Invite ten creators who already send builds weekly. | Within 30 days, at least five run a second round and three pay $15. Investigate failures before adding capacity. |
| 4. Teams pilot | Two to five humans per studio, project roles, assignment, review history and transfer. | Three studios complete two rounds with different authors and reviewers. At least two choose to renew at $49. |
| 5. Expansion | Pick cross-device recovery, a second engine adapter or remote execution based on observed lost sessions. | Build the option most often blocking repeat use. Validate restore or compute costs independently. |

Track **projects that get a report on one build and test a follow-up build within 14 days**. Also measure time to first report, successful uploads by size, tester completion, consent withdrawals, monthly active paying workspaces and direct cost per round. Count events without collecting game names, feedback text or chat logs for analytics. The pilot thresholds are decisions for a small experiment, not market forecasts.

Start with [the delivery plan](ultra-cloud-delivery.md). Studio's code is available under the [MIT License](../LICENSE). Before a public service launch, settle hosting terms, privacy and retention policy, abuse handling and rights to distribute builds and included assets.
