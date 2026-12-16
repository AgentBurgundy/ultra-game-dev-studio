<#
.SYNOPSIS
    Cuts a release of Ultra Game Dev Studio.

.DESCRIPTION
    A default run is local and touches nothing remote: it syncs the version
    across src-tauri\Cargo.toml, src-tauri\Cargo.lock, src-tauri\tauri.conf.json
    and ui\package.json, runs the test harness as a gate, builds the release
    executable, smoke-tests that executable in the real window, and packages it
    under dist\ with a checksum and generated release notes.

    Publishing is opt-in, one switch per step:
      -Commit   commit the working tree as "Release v<version>"
      -Tag      annotated tag v<version> (needs -Commit)
      -Push     push the branch and the tag (needs -Tag)
      -Publish  manually publish a secondary ZIP only without -Push (needs -Tag)

.PARAMETER Bump
    patch, minor or major. Derives the next version from the current one.

.PARAMETER Version
    An explicit x.y.z. Takes precedence over -Bump. With neither switch the
    current version is packaged as it is.

.PARAMETER SkipTests
    Skip the harness gate and the release smoke test.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump patch

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump minor -Commit -Tag -Push -Publish
#>
[CmdletBinding()]
param(
    [ValidateSet('patch', 'minor', 'major')]
    [string]$Bump,
    [string]$Version,
    [switch]$SkipTests,
    [switch]$Commit,
    [switch]$Tag,
    [switch]$Push,
    [switch]$Publish
)

$ErrorActionPreference = 'Stop'

. (Join-Path $PSScriptRoot 'cargo.ps1')

$repo = Split-Path -Parent $PSScriptRoot
$cargoToml = Join-Path $repo 'src-tauri\Cargo.toml'
$cargoLock = Join-Path $repo 'src-tauri\Cargo.lock'
$tauriConf = Join-Path $repo 'src-tauri\tauri.conf.json'
$uiPkg = Join-Path $repo 'ui\package.json'
$readme = Join-Path $repo 'README.md'
$dist = Join-Path $repo 'dist'
$harness = Join-Path $repo 'harness\run-harness.ps1'
$guiScript = Join-Path $repo 'harness\gui-e2e.mjs'
$releaseExe = Join-Path $repo 'src-tauri\target\release\ultra-game-dev-studio.exe'

function Say {
    param([string]$Text)
    Write-Host ''
    Write-Host ('==> ' + $Text) -ForegroundColor Cyan
}

function Die {
    param([string]$Text)
    Write-Host ''
    Write-Host ('error: ' + $Text) -ForegroundColor Red
    exit 1
}

if ($Tag -and -not $Commit) { Die '-Tag needs -Commit: a tag has to point at a commit that contains the release' }
if ($Push -and -not $Tag) { Die '-Push needs -Tag' }
if ($Publish -and -not $Tag) { Die '-Publish needs -Tag' }

# ---- version ---------------------------------------------------------------

function Get-CurrentVersion {
    $raw = Get-Content -LiteralPath $cargoToml -Raw
    $m = [regex]::Match($raw, '(?ms)^name = "ultra-game-dev-studio"\r?\nversion = "([^"]+)"')
    if (-not $m.Success) { Die 'cannot find the package version in src-tauri\Cargo.toml' }
    return $m.Groups[1].Value
}

function Get-NextVersion {
    param([string]$Current, [string]$Kind)
    $parts = $Current.Split('.')
    if ($parts.Count -ne 3) { Die ('unexpected version shape: ' + $Current) }
    $major = [int]$parts[0]
    $minor = [int]$parts[1]
    $patch = [int]$parts[2]
    if ($Kind -eq 'major') { $major++; $minor = 0; $patch = 0 }
    elseif ($Kind -eq 'minor') { $minor++; $patch = 0 }
    else { $patch++ }
    return ('{0}.{1}.{2}' -f $major, $minor, $patch)
}

$current = Get-CurrentVersion
if ($Version) { $target = $Version }
elseif ($Bump) { $target = Get-NextVersion -Current $current -Kind $Bump }
else { $target = $current }

if ($target -notmatch '^\d+\.\d+\.\d+$') { Die ('version must look like x.y.z, got ' + $target) }

& node (Join-Path $PSScriptRoot 'release-version.mjs') $target
if ($LASTEXITCODE -ne 0) { Die 'could not sync the release version' }

$tagName = 'v' + $target
if ($Tag) {
    $existing = & git -C $repo tag --list $tagName
    if ($existing) { Die ('tag ' + $tagName + ' already exists') }
}

# ---- gate ------------------------------------------------------------------

if (-not $SkipTests) {
    Say 'harness gate: type check, UI build, debug build, cargo test, GUI end to end'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $harness
    if ($LASTEXITCODE -ne 0) { Die 'the harness failed; not building a release' }
}

# ---- release build ---------------------------------------------------------

if ($SkipTests) {
    & npm --prefix (Join-Path $repo 'ui') run build
    if ($LASTEXITCODE -ne 0) { Die 'UI build failed' }
}
Say 'release build'
$code = Invoke-Cargo -ManifestPath $cargoToml -CargoArgs @('build', '--release')
if ($code -ne 0) { Die ('cargo build --release failed with exit code ' + $code) }
if (-not (Test-Path -LiteralPath $releaseExe)) { Die ('missing ' + $releaseExe) }

if (-not $SkipTests) {
    Say 'release smoke test: the real window, release executable'
    $env:UGDS_EXE = $releaseExe
    try {
        & node $guiScript
        $smoke = $LASTEXITCODE
    } finally {
        Remove-Item Env:\UGDS_EXE -ErrorAction SilentlyContinue
    }
    if ($smoke -ne 0) { Die 'the release executable failed the GUI smoke test' }
}

# ---- package ---------------------------------------------------------------

Say 'packaging'
if (-not (Test-Path -LiteralPath $dist)) { New-Item -ItemType Directory -Path $dist | Out-Null }

$lastTag = (& git -C $repo tag --list --sort=-v:refname | Select-Object -First 1)
if ($lastTag) { $range = $lastTag + '..HEAD' } else { $range = 'HEAD' }
$commits = @(& git -C $repo log --pretty=format:'- %s (%h)' $range)

# Built in separate variables on purpose: inside an array literal PowerShell
# binds the comma tighter than +, which would split the header line in two.
$header = '# Ultra Game Dev Studio ' + $tagName
$notesLines = @(
    $header,
    '',
    'Windows x64. Needs the WebView2 runtime, which Windows 11 and current Windows 10 already ship.',
    '',
    '## Changes',
    ''
)
if ($commits.Count -gt 0) { $notesLines += $commits } else { $notesLines += '- (no commits since the last tag)' }
$notesLines += @('', '## Verify', '', 'SHA-256 of the zip is in SHA256SUMS.txt.')
$nl = [Environment]::NewLine
$notes = [string]($notesLines -join $nl)

$stage = Join-Path $dist ('stage-' + $target)
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage | Out-Null

Copy-Item -LiteralPath $releaseExe -Destination (Join-Path $stage 'ultra-game-dev-studio.exe')
if (Test-Path -LiteralPath $readme) { Copy-Item -LiteralPath $readme -Destination (Join-Path $stage 'README.md') }
Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination (Join-Path $stage 'LICENSE')
[System.IO.File]::WriteAllText((Join-Path $stage 'RELEASE-NOTES.md'), $notes, (New-Object System.Text.UTF8Encoding($false)))

$zipName = 'ultra-game-dev-studio-' + $target + '-windows-x64.zip'
$zip = Join-Path $dist $zipName
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
Remove-Item -LiteralPath $stage -Recurse -Force

$latest = Join-Path $dist 'ultra-game-dev-studio.exe'
$latestUpdated = $true
try {
    Copy-Item -LiteralPath $releaseExe -Destination $latest -Force -ErrorAction Stop
} catch {
    # Usually means the previous build is open. The zip is the real artifact,
    # so this is a warning, not a failed release.
    $latestUpdated = $false
    Write-Host ''
    Write-Host ('note: could not update ' + $latest) -ForegroundColor Yellow
    Write-Host '      it is open in another program. Close that app and re-run to refresh it.' -ForegroundColor Yellow
}

$hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
[System.IO.File]::WriteAllText((Join-Path $dist 'SHA256SUMS.txt'), ($hash + '  ' + $zipName), (New-Object System.Text.UTF8Encoding($false)))

$notesPath = Join-Path $dist ('release-notes-' + $target + '.md')
[System.IO.File]::WriteAllText($notesPath, $notes, (New-Object System.Text.UTF8Encoding($false)))

# ---- publish (opt in) ------------------------------------------------------

if ($Commit) {
    Say 'committing'
    & git -C $repo add -A
    if ($LASTEXITCODE -ne 0) { Die 'git add failed' }
    & git -C $repo commit -m ('Release ' + $tagName)
    if ($LASTEXITCODE -ne 0) { Die 'git commit failed' }
}

if ($Tag) {
    Say ('tagging ' + $tagName)
    & git -C $repo tag -a $tagName -m ('Ultra Game Dev Studio ' + $tagName)
    if ($LASTEXITCODE -ne 0) { Die 'git tag failed' }
}

if ($Push) {
    Say 'pushing'
    & git -C $repo push origin HEAD
    if ($LASTEXITCODE -ne 0) { Die 'git push failed' }
    & git -C $repo push origin $tagName
    if ($LASTEXITCODE -ne 0) { Die 'git push of the tag failed' }
}

if ($Publish -and -not $Push) {
    Say ('publishing ' + $tagName)
    & gh release create $tagName $zip (Join-Path $dist 'SHA256SUMS.txt') --title ('Ultra Game Dev Studio ' + $tagName) --notes-file $notesPath --latest=false
    if ($LASTEXITCODE -ne 0) { Die 'gh release create failed' }
}

# ---- summary ---------------------------------------------------------------

$zipSize = [math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 1)
Write-Host ''
Write-Host ('Ultra Game Dev Studio ' + $tagName) -ForegroundColor Green
if ($latestUpdated) {
    $exeSize = [math]::Round((Get-Item -LiteralPath $latest).Length / 1MB, 1)
    Write-Host ('  latest exe   ' + $latest + '  (' + $exeSize + ' MB)')
} else {
    Write-Host ('  latest exe   not updated (still open elsewhere): ' + $latest)
}
Write-Host ('  zip          ' + $zip + '  (' + $zipSize + ' MB)')
Write-Host ('  checksum     ' + (Join-Path $dist 'SHA256SUMS.txt'))
Write-Host ('  notes        ' + $notesPath)
if (-not $Tag) {
    Write-Host ''
    Write-Host 'Nothing was committed, tagged or pushed. To publish this release:'
    Write-Host ('  powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Version ' + $target + ' -Commit -Tag -Push -Publish')
}
exit 0
