[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [string]$Exe,
    [string]$Output
)
$ErrorActionPreference='Stop'
$repo=Split-Path -Parent $PSScriptRoot
if (!$Exe) { $Exe=Join-Path $repo 'src-tauri\target\release\ultra-game-dev-studio.exe' }
if (!$Output) { $Output=Join-Path $repo 'dist\publish' }
if ((Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion -ne $Version) {
    throw 'The executable version does not match the release tag.'
}
if ((Test-Path -LiteralPath $Output) -and (Get-ChildItem -LiteralPath $Output -Force)) {
    throw 'Choose an empty release staging directory.'
}
New-Item -ItemType Directory -Path $Output -Force | Out-Null
$app=Join-Path $Output 'Ultra-Studio-Latest.exe'
$archive=Join-Path $Output "ultra-game-dev-studio-$Version-windows-x64.zip"
Copy-Item -LiteralPath $Exe -Destination $app
Compress-Archive -LiteralPath $app,(Join-Path $repo 'README.md'),(Join-Path $repo 'LICENSE') -DestinationPath $archive
$lines=foreach ($file in $app,$archive) {
    (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()+'  '+(Split-Path -Leaf $file)
}
[System.IO.File]::WriteAllText((Join-Path $Output 'SHA256SUMS.txt'),($lines -join [char]10)+[char]10,[System.Text.UTF8Encoding]::new($false))
