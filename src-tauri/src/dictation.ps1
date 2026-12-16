# Embedded fixed command. Send the readiness byte and each recognized phrase
# as a UTF-8 line. The only input is a byte asking to finalize the last phrase.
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
    $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(10)
    $null = Register-ObjectEvent $engine SpeechRecognized -SourceIdentifier Phrase
    $null = Register-ObjectEvent $engine RecognizeCompleted -SourceIdentifier Complete
    $failure = 3
    $engine.SetInputToDefaultAudioDevice()
    $inputPipe = [Console]::OpenStandardInput()
    $stop = $inputPipe.ReadAsync([byte[]]::new(1), 0, 1)
    $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
    $failure = 5
    $pipe = [Console]::OpenStandardOutput()
    $pipe.WriteByte(1)
    $pipe.Flush()
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $finishing = $false
    $total = 0
    while ($true) {
        foreach ($eventItem in Get-Event) {
            $argsEvent = $eventItem.SourceEventArgs
            Remove-Event -EventIdentifier $eventItem.EventIdentifier
            if ($eventItem.SourceIdentifier -eq 'Complete') {
                if ($null -ne $argsEvent.Error) { exit 3 }
                if ($total -eq 0) { exit 4 }
                exit 0
            }
            if ($eventItem.SourceIdentifier -ne 'Phrase') { continue }
            $line = $argsEvent.Result.Text -replace '[\r\n]+', ' '
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $bytes = [Text.Encoding]::UTF8.GetBytes($line.Trim() + [char]10)
            $total += $bytes.Length
            if ($total -gt 8192) { exit 6 }
            $pipe.Write($bytes, 0, $bytes.Length)
            $pipe.Flush()
        }
        if (!$finishing -and ($stop.IsCompleted -or $timer.Elapsed.TotalSeconds -ge 60)) {
            $finishing = $true
            $engine.RecognizeAsyncStop()
        }
        Start-Sleep -Milliseconds 60
    }
} catch {
    exit $failure
} finally {
    if ($null -ne $engine) { $engine.Dispose() }
}
