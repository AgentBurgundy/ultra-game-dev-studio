# Called only when an Unreal project log is locked. Never emit process
# command lines. The host receives a single state for the selected project.
$ErrorActionPreference = 'Stop'
function Get-UltraProjectActivity($Processes, $Project) {
    $result = 'free'
    foreach ($process in $Processes) {
        if ([string]::IsNullOrWhiteSpace($process.CommandLine)) {
            $result = 'unknown'
            continue
        }
        # Quoted values such as -ExecCmds="... -game ..." are a single argument.
        $tokens = [regex]::Matches($process.CommandLine, '(?:"[^"]*"|[^\s"]+)+')
        $argsList = @($tokens | Select-Object -Skip 1 | ForEach-Object { $_.Value.Trim('"') })
        $path = $argsList | Where-Object { $_ -match '^(?:-project=)?(?:"?[a-z]:[\\/]|"?\\\\).+\.uproject$' } | Select-Object -First 1
        if ($path) {
            $path = ($path -replace '^-project=', '').Trim('"')
            if ([IO.Path]::GetFullPath($path) -ne $Project) { continue }
        }
        # A commandlet can write to Content even when it uses game flags.
        if ($argsList -match '^-(run=|executePythonScript=|runcommandlet=|ExecCmds="?Automation\s)') {
            if ($result -eq 'free') { $result = 'task' }
            continue
        }
        if ($argsList -notcontains '-editor' -and $argsList -notcontains '-AgentMode' -and
            ($argsList -contains '-game' -or $argsList -contains '-server')) { continue }
        if ($path) { return 'editor' }
        # A project can also be opened by name or via the project browser.
        $result = 'unknown'
    }
    return $result
}
