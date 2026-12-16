# Optional, per-user Sculta CLI for Autopilot. Does not change PATH or install MCP.
# Sculta is distributed separately under GPL-3.0-or-later.
# Archive SHA-256 from https://github.com/wrong-nebula/sculta/releases/tag/v0.4.7
# The executable hash was computed from that verified archive.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:OS -ne 'Windows_NT' -or -not $env:LOCALAPPDATA -or -not [Environment]::Is64BitOperatingSystem) {
    throw 'This installer requires 64-bit Windows.'
}
$bin = Join-Path $env:LOCALAPPDATA 'sculta\bin'
$exe = Join-Path $bin 'sculta.exe'
$exeHash = '9cba7fc88b806b938131be514e0370b28c3f49d01be3ac9f7ffba17a9acfed4f'
if (Test-Path -LiteralPath $exe) {
    if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ne $exeHash) {
        throw "A different Sculta installation already exists at $exe. It was left in place."
    }
    Write-Output "Sculta v0.4.7 is already installed at $exe"
    return
}

$archive = [IO.Path]::GetTempFileName()
$staged = Join-Path $bin ('sculta-' + [guid]::NewGuid().ToString('N') + '.tmp')
try {
    $url = 'https://github.com/wrong-nebula/sculta/releases/download/v0.4.7/sculta-windows-x86_64.zip'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive -TimeoutSec 90
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne 'e3219806d314595138a8cba5ab9cbee6c8dc3f2d212ceaa5bbff75808eb30eea') {
        throw 'The Sculta archive failed SHA-256 verification.'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($archive)
    try {
        [IO.Directory]::CreateDirectory($bin) | Out-Null
        [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('sculta.exe'), $staged, $false)
    } finally {
        $zip.Dispose()
    }
    if ((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash -ne $exeHash) {
        throw 'The extracted executable failed SHA-256 verification.'
    }
    [IO.File]::Move($staged, $exe)
    Write-Output "Installed Sculta v0.4.7 at $exe. Reopen Autopilot to enable Sculta export."
} finally {
    if (Test-Path -LiteralPath $staged) {
        Remove-Item -LiteralPath $staged
    }
    Remove-Item -LiteralPath $archive
}
