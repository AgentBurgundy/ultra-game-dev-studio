//! Hand an OS-delivered invitation to Studio for review. No navigation,
//! network, clipboard, logging, history, signing or enrollment here.
use std::ffi::OsString;
use std::io::{self, Read, Write};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Manager, WebviewWindow};

const SWITCH: &str = "--studio-team-invite";
const REVIEW: &str = "--studio-review-invite";
const PREFIX: &str = "ultrastudio://join/";
const MAX_AGE: Duration = Duration::from_secs(900);
const MAX_BYTES: usize = 256;

// Match the raw wire format used by the UI. Do not URL-decode or normalize
// command-line text, including percent escapes, whitespace and dot segments.
fn valid(link: &str) -> bool {
    if link.len() > MAX_BYTES { return false; }
    let Some(rest) = link.strip_prefix(PREFIX) else { return false };
    let mut fields = rest.split('/');
    let (Some(api), Some(region), Some(board), Some(code), None) =
        (fields.next(), fields.next(), fields.next(), fields.next(), fields.next())
    else { return false };
    let hex = |b: u8| b.is_ascii_digit() || matches!(b, b'a'..=b'f');
    let mut parts = region.split('-');
    let (Some(country), Some(number)) = (parts.next(), parts.next_back()) else { return false };
    api.len() == 10 && api.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && country.len() == 2 && country.bytes().all(|b| b.is_ascii_lowercase())
        && (1..=3).contains(&parts.clone().count())
        && parts.all(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_lowercase()))
        && (1..=2).contains(&number.len()) && !number.starts_with('0')
        && number.bytes().all(|b| b.is_ascii_digit())
        && board.len() == 36 && board.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => hex(b),
        })
        && code.len() == 64 && code.bytes().all(hex)
}

// Windows and Linux open a new Studio window. Don't redirect ordinary
// launches, test profiles or the provider adapter into a shared instance.
fn launch(mut args: impl Iterator<Item = OsString>) -> Result<Option<String>, ()> {
    let Some(first) = args.next() else { return Ok(None) };
    if first != SWITCH {
        if std::iter::once(first).chain(args).any(|arg| {
            arg == SWITCH || arg == REVIEW || arg.to_str().is_some_and(|s| s.starts_with("ultrastudio:"))
        }) { return Err(()); }
        return Ok(None);
    }
    let link = args.next().ok_or(())?.into_string().map_err(|_| ())?;
    if args.next().is_some() || !valid(&link) { return Err(()); }
    Ok(Some(link))
}

pub(crate) struct Inbox(Mutex<Option<(Instant, String)>>);

// Only the short-lived OS handler sees the URL in argv. Give the new Studio
// process a private, bounded stdin pipe, close the writer and exit immediately.
// No temporary files, environment variables or listeners carry the invite.
fn pipe(link: &str) -> io::Result<io::PipeReader> {
    let (reader, mut writer) = io::pipe()?;
    writer.write_all(link.as_bytes())?;
    Ok(reader)
}

fn receive(reader: impl Read) -> Option<String> {
    let mut link = String::new();
    reader.take(MAX_BYTES as u64 + 1).read_to_string(&mut link).ok()?;
    valid(&link).then_some(link)
}

pub(crate) fn startup() -> Option<Inbox> {
    let mut args = std::env::args_os().skip(1).peekable();
    let adapter = std::env::var_os("UGDS_CODEX_STDIO").is_some();
    if args.peek().is_some_and(|arg| arg == REVIEW) {
        if adapter || args.nth(1).is_some() { return None; }
        return Some(Inbox::new(Some(receive(io::stdin())?)));
    }
    let Some(link) = launch(args).ok()? else { return Some(Inbox::new(None)) };
    if adapter { return None; }
    let _ = Command::new(std::env::current_exe().ok()?)
        .arg(REVIEW)
        .stdin(pipe(&link).ok()?)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    None
}

impl Inbox {
    fn new(link: Option<String>) -> Self {
        Self(Mutex::new(link.map(|s| (Instant::now(), s))))
    }

    pub(crate) fn pending(&self) -> bool {
        self.0.lock().is_ok_and(|slot| slot.is_some())
    }

    fn take(&self) -> Option<String> {
        let (received, link) = self.0.lock().ok()?.take()?;
        (received.elapsed() < MAX_AGE).then_some(link)
    }
}

#[cfg(target_os = "macos")]
pub(crate) fn opened(app: &tauri::AppHandle, urls: &[tauri::Url]) {
    use tauri::Emitter;
    let [url] = urls else { return };
    if !valid(url.as_str()) { return; }
    let inbox = app.state::<Inbox>();
    if let Ok(mut slot) = inbox.0.lock() {
        *slot = Some((Instant::now(), url.as_str().to_owned()));
    }
    // On a cold start there may be no window yet. The initial take still
    // sees this invite. An existing Studio gets only a wake-up signal.
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit_to("main", "studio-team-invite", ());
    }
}

fn studio(window: &WebviewWindow) -> bool {
    window.label() == "main" && window.url().is_ok_and(|url| {
        matches!(url.as_str(), "tauri://localhost/" | "tauri://localhost/index.html"
            | "http://tauri.localhost/" | "http://tauri.localhost/index.html")
    })
}

#[tauri::command]
pub(crate) async fn take_team_invite(window: WebviewWindow) -> Option<String> {
    if !studio(&window) { return None; }
    window.state::<Inbox>().take()
}

#[tauri::command]
pub(crate) async fn team_links_enabled(window: WebviewWindow) -> bool {
    #[cfg(windows)]
    if studio(&window) && windows::available() {
        return windows::enabled();
    }
    let _ = window;
    false
}

#[tauri::command]
pub(crate) async fn enable_team_links(window: WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    if studio(&window) && windows::available() {
        return windows::enable().map_err(String::from);
    }
    let _ = window;
    Err("Open the Windows release to enable links, or paste your invitation here.".into())
}

#[cfg(windows)]
mod windows;

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> String {
        format!("{PREFIX}abc1234567/us-east-1/12345678-1234-1234-1234-123456789abc/{}", "e".repeat(64))
    }

    #[test]
    fn link_must_be_canonical() {
        let link = sample();
        assert!(valid(&link));
        assert!(valid(&link.replace("us-east-1", "us-gov-west-1")));
        for region in ["", "eu-1", "US-east-1", "eu--1", "us-1-1", "us-east-01",
            "us-east-0", "us-east-123", "us-north-east-west-south-1", "../us-east-1"] {
            assert!(!valid(&link.replace("us-east-1", region)));
        }
        for suffix in ["/", "#", "?q=x", "%00", "\n", " ", "e", "\" --studio-director-mcp"] {
            assert!(!valid(&format!("{link}{suffix}")));
        }
        for (from, to) in [("join/", "join:9/"), ("join/", "x@join/"), ("join/", "join\\"),
            ("abc1234567", "abc123456"), ("abc", "Aab"), ("abc", "%61bc"), ("abc", "ábc"),
            ("1234-", "1234_"), ("1234-", "123-"), ("1234-", "123g-"), ("eee", "eeF")] {
            assert!(!valid(&link.replace(from,to)));
        }
        assert!(!valid(&link[..link.len()-1]));
        assert!(!valid(&link.replace("east", &"e".repeat(256))));
    }

    #[test]
    fn only_exact_handler_arguments_deliver_an_invite() {
        let parse = |values: &[&str]| launch(values.iter().map(OsString::from));
        let link = sample();
        assert!(matches!(parse(&[]), Ok(None)));
        assert!(matches!(parse(&["--studio-smoke-test"]), Ok(None)));
        assert!(matches!(parse(&["app-server"]), Ok(None)));
        assert!(parse(&[SWITCH,&link]).is_ok_and(|value| value == Some(link.clone())));
        for args in [vec![SWITCH], vec![&link], vec![SWITCH, "--studio-director-mcp"],
            vec!["app-server",SWITCH,&link], vec![SWITCH,&link,"--studio-smoke-test"],
            vec![SWITCH,&link,&link], vec![SWITCH, "C:\\game"]] {
            assert!(parse(&args).is_err());
        }
    }

    #[test]
    fn review_reads_only_a_single_bounded_invitation_from_the_pipe() {
        let link = sample();
        assert!(receive(pipe(&link).unwrap()) == Some(link.clone()));
        assert!(receive(pipe(&format!("{link}\n")).unwrap()).is_none());
        assert!(receive(pipe(&format!("{link}{link}")).unwrap()).is_none());
        assert!(receive(&[0xff; 16][..]).is_none());
    }

    #[test]
    fn child_inherits_the_invitation_only_through_stdin() {
        // Use the current test runner, never a real Studio process or profile.
        const FIXTURE: &str = "UGDS_TEST_INVITE_READER";
        if std::env::var_os(FIXTURE).is_some() {
            assert!(std::env::args().all(|arg| !arg.contains(PREFIX)));
            assert!(receive(io::stdin()) == Some(sample()));
            return;
        }
        let output = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "team_invite::tests::child_inherits_the_invitation_only_through_stdin"])
            .env(FIXTURE, "1")
            .stdin(pipe(&sample()).unwrap())
            .output().unwrap();
        assert!(output.status.success());
        assert!(String::from_utf8_lossy(&output.stdout).contains("1 passed"));
    }

    #[test]
    fn delivery_is_single_use_and_expires() {
        let inbox = Inbox::new(Some(sample()));
        assert!(inbox.pending());
        assert!(inbox.take() == Some(sample()));
        assert!(!inbox.pending());
        assert!(inbox.take().is_none());
        *inbox.0.lock().unwrap() = Some((Instant::now() - MAX_AGE, sample()));
        assert!(inbox.take().is_none());
        assert!(!inbox.pending());
    }
}
