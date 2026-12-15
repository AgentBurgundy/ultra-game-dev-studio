//! Local, single-phrase dictation. The webview supplies only a request ID.

use std::sync::Mutex;
use tokio::sync::watch;
#[cfg(any(windows, test))]
use std::time::Duration;

#[derive(Default)]
pub(crate) struct Dictation(Mutex<Option<(String, watch::Sender<bool>)>>);

fn allowed(window: &str, id: &str, disabled: bool) -> Result<(), String> {
    if window != "main" || disabled {
        return Err("Dictation is unavailable in this window.".into());
    }
    if !(1..=96).contains(&id.len()) || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("Invalid dictation request.".into());
    }
    Ok(())
}

impl Dictation {
    #[cfg(any(windows, test))]
    fn begin(&self, id: String) -> Result<Request<'_>, String> {
        let mut active = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if active.is_some() {
            return Err("A dictation request is already active.".into());
        }
        let (signal, stop) = watch::channel(false);
        *active = Some((id, signal));
        Ok(Request { owner: self, stop })
    }

    fn cancel(&self, id: Option<&str>) -> Option<watch::Sender<bool>> {
        let active = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let (current, signal) = active.as_ref()?;
        if id.is_some_and(|request| request != current) { return None; }
        signal.send_replace(true);
        Some(signal.clone())
    }

    pub(crate) fn stop(&self) {
        self.cancel(None);
    }
}

// Keep the slot reserved through child termination, including on error or
// a dropped IPC future. Client cancellations can wait for the receiver to drop.
#[cfg(any(windows, test))]
struct Request<'a> {
    owner: &'a Dictation,
    stop: watch::Receiver<bool>,
}

#[cfg(any(windows, test))]
impl Drop for Request<'_> {
    fn drop(&mut self) {
        self.owner.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    }
}

#[cfg(any(windows, test))]
const CANCELLED: &str = "Dictation cancelled.";
#[cfg(any(windows, test))]
const TIMEOUT: &str = "Dictation timed out. Try a shorter phrase.";
#[cfg(any(windows, test))]
const MAX_TEXT: usize = 8192;
#[cfg(any(windows, test))]
const FAILED: &str = "Windows could not recognize speech. Check your speech language and try again.";

#[cfg(any(windows, test))]
fn decode(code: Option<i32>, data: &[u8]) -> Result<String, String> {
    match code {
        Some(0) if data.len() <= MAX_TEXT => {
            let text = std::str::from_utf8(data).map_err(|_| FAILED)?.trim();
            if !text.is_empty() { return Ok(text.to_owned()); }
            Err("No speech recognized. Try speaking after the microphone is ready.".into())
        }
        Some(0 | 6) => Err("That phrase is too long. Try a shorter phrase.".into()),
        Some(1 | 2) => Err("Windows dictation is unavailable. Install a speech language in Windows Settings.".into()),
        Some(3) => Err("Check the default microphone and allow desktop apps to use it in Windows Settings.".into()),
        Some(4) => Err("No speech recognized. Try speaking after the microphone is ready.".into()),
        _ => Err(FAILED.into()),
    }
}

#[cfg(any(windows, test))]
async fn listen(
    child: &mut tokio::process::Child,
    stop: &mut watch::Receiver<bool>,
    limit: Duration,
    ready: impl FnOnce() -> Result<(), String>,
) -> Result<String, String> {
    use tokio::io::AsyncReadExt;
    let result = tokio::select! {
        biased;
        _ = stop.changed() => Err(CANCELLED.to_string()),
        _ = tokio::time::sleep(limit) => Err(TIMEOUT.to_string()),
        result = async {
            let mut pipe = child.stdout.take().ok_or(FAILED)?;
            let mut marker = [0];
            if pipe.read(&mut marker).await.map_err(|_| FAILED)? != 0 {
                if marker != [1] { return Err(FAILED.to_owned()); }
                ready()?;
            }
            let mut bytes = Vec::new();
            pipe.take(MAX_TEXT as u64 + 1).read_to_end(&mut bytes).await.map_err(|_| FAILED)?;
            if bytes.len() > MAX_TEXT { return decode(Some(6), &[]); }
            decode(child.wait().await.map_err(|_| FAILED)?.code(), &bytes)
        } => result,
    };
    if child.id().is_some() {
        let _ = child.kill().await;
    }
    result
}

#[cfg(windows)]
fn powershell() -> Result<tokio::process::Command, String> {
    use std::process::Stdio;
    let system = std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or(FAILED)?).join("System32");
    if !system.is_absolute() { return Err(FAILED.into()); }
    let mut command = tokio::process::Command::new(system.join(r"WindowsPowerShell\v1.0\powershell.exe"));
    crate::spawn::hide_window_async(&mut command)
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command"])
        .current_dir(system).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    Ok(command)
}

#[tauri::command]
pub(crate) async fn start_dictation(
    window: tauri::WebviewWindow, request_id: String, state: tauri::State<'_, Dictation>,
) -> Result<String, String> {
    allowed(window.label(), &request_id, crate::probing_disabled())?;
    #[cfg(not(windows))]
    {
        let _ = state;
        Err("In-app dictation is currently available in the Windows desktop app.".into())
    }
    #[cfg(windows)]
    {
        use tauri::Emitter;
        let mut request = state.begin(request_id.clone())?;
        if !window.is_focused().unwrap_or(false) || *request.stop.borrow() {
            return Err(CANCELLED.into());
        }
        let mut command = powershell()?;
        command.arg(include_str!("dictation.ps1"));
        // The Windows job also terminates the recognizer if Studio exits.
        let (mut child, _tree) = crate::process_tree::spawn(&mut command)
            .map_err(|_| "Could not start Windows PowerShell for offline dictation.")?;
        listen(&mut child, &mut request.stop, Duration::from_secs(30), || {
            window.emit("dictation-ready", &request_id).map_err(|_| CANCELLED.to_string())
        }).await
    }
}

#[tauri::command]
pub(crate) async fn cancel_dictation(
    window: tauri::WebviewWindow, request_id: String, state: tauri::State<'_, Dictation>,
) -> Result<(), String> {
    allowed(window.label(), &request_id, false)?;
    if let Some(signal) = state.cancel(Some(&request_id)) { signal.closed().await; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_can_request_dictation_outside_the_harness() {
        assert!(allowed("main", "voice-123_4", false).is_ok());
        assert!(allowed("preview", "valid", false).is_err());
        assert!(allowed("main", "valid", true).is_err());
        for id in ["", "bad id", "id\n", &"a".repeat(97)] {
            assert!(allowed("main", id, false).is_err());
        }
    }

    #[test]
    fn one_request_at_a_time_and_stale_cancellation_cannot_stop_a_later_phrase() {
        let state = Dictation::default();
        let first = state.begin("first".into()).unwrap();
        assert!(state.begin("second".into()).is_err());
        assert!(state.cancel(Some("other")).is_none());
        assert!(!*first.stop.borrow());
        drop(first);
        let second = state.begin("second".into()).unwrap();
        assert!(state.cancel(Some("first")).is_none());
        assert!(!*second.stop.borrow());
        state.cancel(None);
        assert!(*second.stop.borrow());
    }

    #[test]
    fn transcript_is_utf8_and_failures_do_not_expose_child_output() {
        assert_eq!(decode(Some(0), "  Café noir. \n".as_bytes()).unwrap(), "Café noir.");
        assert!(decode(Some(0), b" \n").is_err());
        assert!(decode(Some(0), &[0xff]).is_err());
        assert!(decode(Some(0), &[b'x'; MAX_TEXT + 1]).is_err());
        for code in [None, Some(1), Some(2), Some(3), Some(4), Some(5), Some(99)] {
            let err = decode(code, b"private recognizer output").unwrap_err();
            assert!(!err.contains("private"));
        }
    }

    // Never load System.Speech or open a recording device in these tests.
    #[cfg(windows)]
    #[tokio::test]
    async fn hidden_helper_signals_ready_and_delivers_one_utf8_phrase() {
        let mut command = powershell().unwrap();
        command.arg(r#"
            $pipe = [Console]::OpenStandardOutput()
            $pipe.WriteByte(1)
            $pipe.Flush()
            $bytes = [Text.Encoding]::UTF8.GetBytes('Caf' + [char]233)
            $pipe.Write($bytes, 0, $bytes.Length)
            $pipe.Flush()
        "#);
        let (mut child, _tree) = crate::process_tree::spawn(&mut command).unwrap();
        let (_signal, mut stop) = watch::channel(false);
        let mut notified = false;
        // Allow the normal dictation budget for cold PowerShell startup on CI.
        let result = listen(&mut child, &mut stop, Duration::from_secs(30), || {
            notified = true;
            Ok(())
        }).await;
        assert_eq!(result.unwrap(), "Café");
        assert!(notified);
        assert!(child.id().is_none());
    }

    fn sleeper() -> (tokio::process::Child, crate::process_tree::ProcessTree) {
        #[cfg(windows)]
        let mut command = powershell().unwrap();
        #[cfg(windows)]
        command.arg("Start-Sleep -Seconds 10");
        #[cfg(unix)]
        let mut command = tokio::process::Command::new("/bin/sleep");
        #[cfg(unix)]
        command.arg("10");
        command.stdout(std::process::Stdio::piped());
        crate::process_tree::spawn(&mut command).unwrap()
    }

    #[tokio::test]
    async fn cancel_and_timeout_reap_the_child_before_releasing_ownership() {
        let state = Dictation::default();
        for cancel in [true, false] {
            let mut request = state.begin("utterance".into()).unwrap();
            let (mut child, _tree) = sleeper();
            let limit = if cancel { Duration::from_secs(3) } else { Duration::from_millis(25) };
            let (reply, _) = tokio::join!(listen(&mut child, &mut request.stop, limit, || panic!("unexpected audio")), async {
                if cancel {
                    tokio::task::yield_now().await;
                    state.cancel(Some("utterance")).unwrap();
                }
            });
            assert_eq!(reply.unwrap_err(), if cancel { CANCELLED } else { TIMEOUT });
            assert!(child.id().is_none());
            assert!(child.try_wait().unwrap().is_some());
        }
    }
}
