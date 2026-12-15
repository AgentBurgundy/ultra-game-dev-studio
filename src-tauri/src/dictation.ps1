# Embedded fixed command. Only a readiness byte followed by UTF-8 text goes
# to the parent process. Failures return numeric codes and no diagnostics.
$ErrorActionPreference = 'Stop'
$engine = $null
$failure = 1
try {
    Add-Type -AssemblyName System.Speech
    $failure = 2
    $available = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
    if ($available.Count -eq 0) { exit 2 }
    $preferred = $available[0]
    foreach ($item in $available) {
        if ($item.Culture.Name -eq [Globalization.CultureInfo]::CurrentUICulture.Name) {
            $preferred = $item
            break
        }
    }
    $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($preferred)
    $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
    $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(1200)
    $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(750)
    $failure = 3
    $engine.SetInputToDefaultAudioDevice()
    $failure = 5
    $pipe = [Console]::OpenStandardOutput()
    $pipe.WriteByte(1)
    $pipe.Flush()
    $result = $engine.Recognize([TimeSpan]::FromSeconds(8))
    if ($null -eq $result -or [string]::IsNullOrWhiteSpace($result.Text)) { exit 4 }
    $bytes = [Text.Encoding]::UTF8.GetBytes($result.Text)
    if ($bytes.Length -gt 8192) { exit 6 }
    $pipe.Write($bytes, 0, $bytes.Length)
    $pipe.Flush()
} catch {
    exit $failure
} finally {
    if ($null -ne $engine) { $engine.Dispose() }
}
