# Desktop releases

Push a change to `main` to publish Studio. Pull requests run checks without publishing. A manual run of **Release Ultra Studio** on main also publishes a new version.

Before pushing, review the staged diff and run `node scripts/check-public-cloud.mjs`. After the UI build, use `node scripts/check-public-cloud.mjs --desktop` to scan the files about to be embedded. Keep deployment values, invitations and billing records outside Git. Public desktop builds have no configured Ultra Teams endpoint. Publishing a release never deploys a stack or activates a workspace.

## How it works

Every desktop build includes the [MIT License](../LICENSE) under **Studio updates → MIT License**, including the standalone Windows EXE. The Windows ZIP and Linux tarball also contain `LICENSE`. The Debian package installs it at `/usr/share/doc/ultra-game-dev-studio/copyright` and the Mac app includes it at `Contents/Resources/LICENSE`.

1. Native Windows, macOS and Linux jobs check the UI, Director, release scripts and Rust tests. Each builds the UI before compiling the native executable.
2. The runner adds the GitHub workflow run number to the patch version in the checkout. The source baseline `0.3.0` produces `0.3.1` on run 1. A rerun keeps its number. No bot commits or manual tags are needed. Increase the source minor or major version for a new series.
3. Windows checks the EXE version and packages a ZIP. Linux builds a DEB and a tarball. macOS combines Intel and Apple silicon binaries into an app and verifies its ad-hoc signature and DMG. Linux and Apple silicon each launch the packaged app and check that the Director can reach the native backend. An Intel Mac repeats that check from the mounted DMG.
4. A separate publishing job verifies the files, creates a GitHub build attestation for all five downloads and publishes against the tested commit. Older reruns cannot replace a later release. GitHub Actions supplies the token. No personal token belongs in the app.

[Windows download](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Latest.exe) · [Release history](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases) · [Workflow runs](https://github.com/AgentBurgundy/ultra-game-dev-studio/actions/workflows/release.yml)

## Linux and macOS

[Universal Mac DMG](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-macOS-universal.dmg) · [Linux x64 DEB](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Linux-x64.deb) · [Linux x64 tarball](https://github.com/AgentBurgundy/ultra-game-dev-studio/releases/latest/download/Ultra-Studio-Linux-x64.tar.gz)

- macOS 13 or newer on Apple silicon or Intel. Drag Ultra Studio into Applications. The ad-hoc signature provides local code integrity only. No Apple Developer ID or notarization is configured, so Gatekeeper may prevent launch.
- On Ubuntu 22.04+ or Debian 12+, run `sudo apt install ./Ultra-Studio-Linux-x64.deb` in the download folder. For the tarball, install GTK 3, WebKitGTK 4.1, xdg-utils and curl. Extract it and run `./Ultra-Studio/ultra-game-dev-studio`. The Linux binary targets glibc 2.35 or newer.
- Open **Updates → Download update**, quit Studio, then replace the application or reinstall the package. The app checks the release metadata via the system curl and opens a versioned GitHub download in your browser. Verify a downloaded file against `SHA256SUMS.txt` with `sha256sum` on Linux or `shasum -a 256` on macOS.
- Install Node.js and npm for the Codex and Claude adapters. Desktop launchers also check common user and Homebrew tool locations. For a custom PATH, launch from your configured terminal. The built-in Roblox Studio MCP bridge currently requires Windows.

## Update a Windows portable copy

Open **Updates** in the top bar, then **Update & restart**. Older copies without that menu require a one-time manual download. Studio checks GitHub at startup and every six hours. It does not install unattended. Save edits and let active work finish before restarting. The local preview server will stop during restart.

The app reads public release metadata over HTTPS and requires a newer stable version, the exact repository and asset name, an Actions bot upload and a GitHub SHA-256 digest. It checks the x64 executable header, length and hash before swapping files. The updater trusts the repository and GitHub. The Actions attestation can be checked independently with `gh attestation verify Ultra-Studio-Latest.exe --repo AgentBurgundy/ultra-game-dev-studio`.

Keep the EXE in a writable folder. Studio leaves the prior binary beside it with a versioned `.previous` suffix. A launch error restores the prior file. For manual recovery, close Studio and rename the desired backup to a new name ending in `.exe`, or download a previous release. Projects and user data are separate from that binary. Back up the database before downgrading across schema changes.

## Local builds

On Linux install the WebKitGTK and GTK development packages in [the CI workflow](../.github/workflows/ci.yml). On macOS install Xcode command line tools. Use Node.js 22+ and stable Rust. At the repository root run the following commands.

```sh
npm ci --prefix ui
npm --prefix ui run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo build --locked --release --manifest-path src-tauri/Cargo.toml
```

For release packaging see [package-unix.sh](../scripts/package-unix.sh). It expects an empty staging directory and, on an Apple silicon runner, an additional `x86_64-apple-darwin` release build.

Run `pwsh -File harness/run-harness.ps1` for the checks and GUI scenario. The interactive GUI check runs locally. To build a private ZIP, use `pwsh -File scripts/release.ps1`. The script synchronizes both Cargo files, the Tauri manifest and both npm manifests. Normal publishing happens through GitHub Actions on main. Do not manually republish a workflow tag.
