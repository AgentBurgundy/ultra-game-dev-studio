# Windows releases

Push a change to `main` to publish Studio. Pull requests run checks without publishing. A manual run of **Release Windows Studio** on main also publishes a new version.

## How it works

1. The Windows job checks the UI, Director, release scripts and Rust tests. It builds the UI before compiling the native executable.
2. The runner adds the GitHub workflow run number to the patch version in the checkout. The source baseline `0.3.0` produces `0.3.1` on run 1. A rerun keeps its number. No bot commits or manual tags are needed. Increase the source minor or major version for a new series.
3. The packaging step checks the embedded Windows product version and stages `Ultra-Studio-Latest.exe`, a versioned ZIP and `SHA256SUMS.txt`.
4. A separate publishing job verifies the files, creates a GitHub build attestation for the executable and publishes against the tested commit. Older reruns cannot replace a later release. GitHub Actions supplies the token. No personal token belongs in the app.

[Windows download](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Latest.exe) · [Release history](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases) · [Workflow runs](https://github.com/AgentBurgundy/ultra-game-dev-studio/actions/workflows/release.yml)

## Update a portable copy

Open **Updates** in the top bar, then **Update & restart**. Older copies without that menu require a one-time manual download. Studio checks GitHub at startup and every six hours. It does not install unattended. Save edits and let active work finish before restarting. The local preview server will stop during restart.

The app reads public release metadata over HTTPS and requires a newer stable version, the exact repository and asset name, an Actions bot upload and a GitHub SHA-256 digest. It checks the x64 executable header, length and hash before swapping files. The updater trusts the repository and GitHub. The Actions attestation can be checked independently with `gh attestation verify Ultra-Studio-Latest.exe --repo AgentBurgundy/ultra-game-dev-studio`.

Keep the EXE in a writable folder. Studio leaves the prior binary beside it with a versioned `.previous` suffix. A launch error restores the prior file. For manual recovery, close Studio and rename the desired backup to a new name ending in `.exe`, or download a previous release. Projects and user data are separate from that binary. Back up the database before downgrading across schema changes.

## Local builds

Run `pwsh -File harness/run-harness.ps1` for the checks and GUI scenario. The interactive GUI check runs locally. To build a private ZIP, use `pwsh -File scripts/release.ps1`. The script synchronizes both Cargo files, the Tauri manifest and both npm manifests. Normal publishing happens through GitHub Actions on main. Do not manually republish a workflow tag.
