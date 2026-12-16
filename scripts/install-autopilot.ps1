<#
.SYNOPSIS
    Install or update the Night Relay worker on a Linux Docker host.
.EXAMPLE
    .\scripts\install-autopilot.ps1 -Target 'user@server'
.DESCRIPTION
    Requires a trusted SSH host key, key-based login and Docker Compose on
    the server. Use a dedicated directory alongside the Magnitude deployment.
    Updates leave the worker's data folder and current run setting intact.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('\A[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}@[A-Za-z0-9][A-Za-z0-9.-]{0,252}\z')]
    [string]$Target,

    # Only plain absolute paths may be embedded in the remote commands.
    [ValidatePattern('\A(/[A-Za-z0-9_][A-Za-z0-9_.-]*)+\z')]
    [string]$Directory = '/mnt/storage/ai/ultra-autopilot'
)
$ErrorActionPreference = 'Stop'
$serverName = $Target.Split('@')[1]
foreach ($label in $serverName.Split('.')) {
    if ($label -notmatch '\A[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\z') {
        throw 'Enter an SSH target in the form user@hostname or user@IPv4.'
    }
}
if ($serverName -match '\A[0-9.]+\z') {
    $address = $null
    if (![System.Net.IPAddress]::TryParse($serverName, [ref]$address) -or $address.ToString() -ne $serverName) {
        throw 'The server address must be a valid IPv4 address.'
    }
}

$options = @(
    '-F', 'none', '-o', 'StrictHostKeyChecking=yes', '-o', 'BatchMode=yes',
    '-o', 'UpdateHostKeys=no', '-o', 'ConnectTimeout=6', '-o', 'ServerAliveInterval=15'
)
$source = Join-Path (Split-Path -Parent $PSScriptRoot) 'autopilot'
$files = @('.dockerignore', 'Dockerfile', 'compose.yaml', 'package.json', 'package-lock.json',
           'worker.mjs', 'engine.mjs', 'ctl.mjs', 'provider.mjs', 'creator.mjs', 'rules.mjs', 'blueprint.mjs', 'check-game.mjs')
$game = @('game/game.mjs', 'game/sim.mjs', 'game/ship.mjs', 'game/prop.mjs',
          'game/sandbox.mjs', 'game/player.mjs', 'game/models.mjs')
Push-Location -LiteralPath $source
try {
    foreach ($file in $files + $game) {
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing worker file $file" }
    }
    Write-Host "Checking Docker access on $Target..."
    $prepare = 'test $(id -u) = 1000 && test $(id -g) = 1000 && ' +
        'docker compose version >/dev/null && docker network inspect magnitude_default >/dev/null && ' +
        "umask 077 && mkdir -p '$Directory' && cd '$Directory' && mkdir -p game data && chmod 700 data"
    & ssh.exe @options -T $Target $prepare
    if ($LASTEXITCODE) {
        throw 'Check SSH access, UID and GID 1000, Docker Compose, the magnitude_default network and directory permissions.'
    }

    Write-Host 'Uploading the worker and game...'
    & scp.exe @options -q @files "${Target}:$Directory/"
    if ($LASTEXITCODE) { throw 'Could not upload the Autopilot worker.' }
    & scp.exe @options -q @game "${Target}:$Directory/game/"
    if ($LASTEXITCODE) { throw 'Could not upload the Night Relay game.' }
} finally {
    Pop-Location
}

Write-Host 'Building and starting Autopilot...'
# Keep Compose diagnostics on the host. A malformed env_file can include
# sensitive values in its error messages.
& ssh.exe @options -T $Target "cd '$Directory' && docker compose -f compose.yaml up -d --build >/dev/null 2>&1"
if ($LASTEXITCODE) { throw "Docker Compose failed. Check the deployment in $Directory on the server." }

$ready = $false
for ($attempt = 0; $attempt -lt 10; $attempt++) {
    if ($attempt) { Start-Sleep -Seconds 2 }
    $reply = '{"action":"create_status"}' | & ssh.exe @options -T $Target 'docker exec -i ultra-autopilot node /app/ctl.mjs 2>/dev/null'
    if ($LASTEXITCODE -or !$reply) { continue }
    try { $status = ($reply -join "`n") | ConvertFrom-Json -ErrorAction Stop } catch { continue }
    if ($status.continuous -is [bool] -and $status.phase) {
        $ready = $true
        break
    }
}
if (!$ready) { throw 'Autopilot did not return a valid status. The saved Studio connection is unchanged.' }

$config = Join-Path $env:USERPROFILE '.config\ultra-game-dev-studio'
[System.IO.Directory]::CreateDirectory($config) | Out-Null
[System.IO.File]::WriteAllText((Join-Path $config 'autopilot-target'), $Target, [System.Text.UTF8Encoding]::new($false))
Write-Host "Autopilot is ready on $Target. Open Autopilot in Ultra Game Dev Studio."
