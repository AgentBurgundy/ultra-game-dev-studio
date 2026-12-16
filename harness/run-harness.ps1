<#
.SYNOPSIS
    Builds Ultra Game Dev Studio and runs every layer of its test harness.

.DESCRIPTION
    Layers, in order:
      ui    TypeScript type check and the Vite production build
      app   cargo build (debug: the GUI layer drives that executable)
      docs  docs/prompts.md still matches the recipes the app ships, and every
            default prompt passes the prompt checks
      rust  cargo test: unit tests, ACP end-to-end tests, command surface guards
      gui   harness/gui-e2e.mjs drives the real window over the DevTools protocol

    GUI artifacts land in harness/artifacts/<timestamp>/.

.PARAMETER SkipBuild
    Reuse the current UI bundle and executable.
.PARAMETER SkipTests
    Skip cargo test.
.PARAMETER SkipGui
    Skip the GUI end-to-end layer.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File harness\run-harness.ps1
#>
[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [switch]$SkipTests,
    [switch]$SkipGui
)

$ErrorActionPreference = 'Stop'

. (Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts\cargo.ps1')

$repo = Split-Path -Parent $PSScriptRoot
$ui = Join-Path $repo 'ui'
$manifest = Join-Path $repo 'src-tauri\Cargo.toml'
$exe = Join-Path $repo 'src-tauri\target\debug\ultra-game-dev-studio.exe'
if ($env:CARGO_TARGET_DIR) {
    $exe = Join-Path ([System.IO.Path]::GetFullPath($env:CARGO_TARGET_DIR)) 'debug\ultra-game-dev-studio.exe'
    $env:UGDS_EXE = $exe
}
$guiScript = Join-Path $PSScriptRoot 'gui-e2e.mjs'

$results = New-Object System.Collections.ArrayList

function Write-Step {
    param([string]$Text)
    Write-Host ''
    Write-Host ('==> ' + $Text) -ForegroundColor Cyan
}

function Add-Result {
    param([string]$Name, [bool]$Ok, [string]$Detail)
    [void]$results.Add([pscustomobject]@{ Step = $Name; Ok = $Ok; Detail = $Detail })
}

function Invoke-Step {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$FilePath,
        [string[]]$Arguments = @()
    )
    Write-Step $Name
    $start = Get-Date
    & $FilePath @Arguments
    $code = $LASTEXITCODE
    $secs = [int]((Get-Date) - $start).TotalSeconds
    if ($code -eq 0) {
        Add-Result $Name $true ('{0}s' -f $secs)
    } else {
        Add-Result $Name $false ('exit {0} after {1}s' -f $code, $secs)
    }
}

function Invoke-CargoStep {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [string[]]$CargoArgs = @('build')
    )
    Write-Step $Name
    $start = Get-Date
    $code = Invoke-Cargo -ManifestPath $manifest -CargoArgs $CargoArgs
    $secs = [int]((Get-Date) - $start).TotalSeconds
    if ($code -eq 0) {
        Add-Result $Name $true ('{0}s' -f $secs)
    } else {
        Add-Result $Name $false ('exit {0} after {1}s' -f $code, $secs)
    }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'node is not on PATH' -ForegroundColor Red
    exit 1
}

if (-not $SkipBuild) {
    Invoke-Step 'ui: type check' 'node' @(
        (Join-Path $ui 'node_modules\typescript\bin\tsc'),
        '--noEmit',
        '-p',
        (Join-Path $ui 'tsconfig.json')
    )
    Invoke-Step 'ui: build' 'npm' @('--prefix', $ui, 'run', 'build')
    Invoke-CargoStep 'app: build' @('build')
}

Invoke-Step 'docs: prompt pack' 'node' @(
    '--experimental-strip-types',
    (Join-Path $repo 'scripts\export-prompts.mjs'),
    '--check'
)

Invoke-Step 'docs: prompt checks' 'node' @(
    '--experimental-strip-types',
    (Join-Path $repo 'scripts\check-prompts.mjs')
)

if (-not $SkipTests) {
    Invoke-Step 'release: version checks' 'node' @(
        '--test', (Join-Path $repo 'harness\release.test.mjs')
    )
    Invoke-Step 'ui: Director checks' 'node' @(
        '--experimental-strip-types', '--test', (Join-Path $repo 'harness\director.test.mjs')
    )
    $autopilot = Join-Path $repo 'autopilot'
    if (!(Test-Path -LiteralPath (Join-Path $autopilot 'node_modules\three\package.json'))) {
        Invoke-Step 'Autopilot: dependencies' 'npm' @('ci', '--prefix', $autopilot, '--ignore-scripts')
    }
    Invoke-Step 'Autopilot: local game and worker' 'npm' @('test', '--prefix', $autopilot)
    Invoke-Step 'AWS: team service' 'node' @(
        '--test', (Join-Path $repo 'cloud\aws\service.test.cjs'), (Join-Path $repo 'cloud\aws\template.test.cjs')
    )
    Invoke-CargoStep 'rust: tests' @('test')
}


if (-not $SkipGui) {
    if (-not (Test-Path -LiteralPath $exe)) {
        Add-Result 'gui: end to end' $false ('missing ' + $exe + ': run without -SkipBuild')
    } else {
        Invoke-Step 'gui: end to end' 'node' @($guiScript)
    }
}

Write-Host ''
$results | Format-Table -AutoSize | Out-String | Write-Host
$bad = @($results | Where-Object { -not $_.Ok })
if ($bad.Count -gt 0) {
    Write-Host ('FAILED: ' + (($bad | ForEach-Object { $_.Step }) -join ', ')) -ForegroundColor Red
    exit 1
}
Write-Host 'All harness layers passed.' -ForegroundColor Green
exit 0
