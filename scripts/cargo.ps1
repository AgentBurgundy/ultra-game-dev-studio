<#
.SYNOPSIS
    Shared helpers for running cargo in the MSVC environment.

.DESCRIPTION
    Dot-source this file; it defines two functions and runs nothing.

    Find-VcVars   locates vcvars64.bat.
    Invoke-Cargo  runs cargo inside that environment and returns the exit code.

    Git for Windows ships a GNU link.exe that shadows the MSVC one on PATH, so a
    bare cargo build fails with "link: extra operand". vcvars64.bat has to be
    called in the same cmd session as cargo, which is what the generated batch
    file does.
#>

function Find-VcVars {
    $pf86 = [Environment]::GetFolderPath('ProgramFilesX86')
    $vswhere = Join-Path $pf86 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (Test-Path -LiteralPath $vswhere) {
        $install = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86_64 -property installationPath
        if ($install) {
            $root = ($install | Select-Object -First 1).ToString().Trim()
            $candidate = Join-Path $root 'VC\Auxiliary\Build\vcvars64.bat'
            if (Test-Path -LiteralPath $candidate) { return $candidate }
        }
    }
    foreach ($root in @('C:\Program Files\Microsoft Visual Studio', 'C:\Program Files (x86)\Microsoft Visual Studio')) {
        if (-not (Test-Path -LiteralPath $root)) { continue }
        foreach ($year in @('2022', '2019')) {
            foreach ($edition in @('Community', 'Professional', 'Enterprise', 'BuildTools')) {
                $candidate = Join-Path $root (Join-Path $year (Join-Path $edition 'VC\Auxiliary\Build\vcvars64.bat'))
                if (Test-Path -LiteralPath $candidate) { return $candidate }
            }
        }
    }
    return $null
}

function Invoke-Cargo {
    param(
        [Parameter(Mandatory = $true)][string]$ManifestPath,
        [string[]]$CargoArgs = @('build')
    )
    $vcvars = Find-VcVars
    if (-not $vcvars) {
        Write-Host 'no vcvars64.bat found: install the MSVC build tools' -ForegroundColor Red
        return 1
    }

    # Each line is built on its own first: inside an array literal PowerShell
    # binds the comma tighter than +, so a concatenation written inline becomes
    # one element per operand and cmd receives three broken lines.
    $callVcvars = 'call "' + $vcvars + '" >nul'
    $cargoLine = 'cargo ' + ($CargoArgs -join ' ') + ' --manifest-path "' + $ManifestPath + '"'
    $lines = @(
        '@echo off',
        'set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"',
        $callVcvars,
        'if errorlevel 1 exit /b 1',
        $cargoLine,
        'exit /b %errorlevel%'
    )

    $bat = Join-Path ([System.IO.Path]::GetTempPath()) ('ugds-cargo-' + [guid]::NewGuid().ToString('N') + '.bat')
    Set-Content -LiteralPath $bat -Value $lines -Encoding ASCII
    $code = 1
    try {
        # Out-Host keeps cargo output on the console instead of letting it land
        # in this function's return value.
        & $bat | Out-Host
        $code = $LASTEXITCODE
    } finally {
        Remove-Item -LiteralPath $bat -Force -ErrorAction SilentlyContinue
    }
    if ($null -eq $code) { $code = 1 }
    return [int]$code
}
