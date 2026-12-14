//! Blocking transport for the built-in motion catalog. The caller selects a
//! pinned URL from Rust data and verifies the downloaded bytes before use.
use std::{
    io::Read,
    path::PathBuf,
    process::{Command, Stdio},
};

const TOO_LARGE: &str = "The animation download exceeded its expected size.";

fn catalog_url(url: &str) -> bool {
    let Some(path) = url.strip_prefix("https://raw.githubusercontent.com/") else {
        return false;
    };
    !path.contains(['?', '#', '@', '\\'])
        && path.bytes().all(|b| b.is_ascii_graphic())
        && path.split('/').all(|part| !matches!(part, "" | "." | ".."))
}

// Allow three extra bytes for curl's final status code. Read one extra to
// catch oversized chunked responses on older versions of curl.
fn read_bounded(stream: impl Read, limit: usize) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    stream
        .take(limit.saturating_add(4) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read the animation download.")?;
    if bytes.len() > limit.saturating_add(3) {
        return Err(TOO_LARGE.into());
    }
    Ok(bytes)
}

// --fail alone accepts redirects, which are never valid catalog responses.
fn response_body(mut bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    if bytes.len() <= 3 || !bytes.ends_with(b"200") {
        return Err("The animation source did not return the requested file.".into());
    }
    bytes.truncate(bytes.len() - 3);
    Ok(bytes)
}

pub(crate) fn download(url: &str, max_bytes: usize) -> Result<Vec<u8>, String> {
    if !catalog_url(url) || max_bytes == 0 {
        return Err("Invalid animation catalog entry.".into());
    }
    #[cfg(windows)]
    let curl = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Missing Windows folder.")?)
        .join("System32/curl.exe");
    #[cfg(unix)]
    let curl = PathBuf::from("/usr/bin/curl");
    let mut child = crate::spawn::hide_window(&mut Command::new(curl))
        .args(["-q", "--silent", "--fail", "--globoff", "--proto", "=https", "--noproxy", "*"])
        .args(["--connect-timeout", "10", "--max-time", "60", "--max-filesize"])
        .arg(max_bytes.to_string())
        .args(["--write-out", "%{http_code}", "--url", url])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "Install curl to download animations.")?;
    let response = read_bounded(child.stdout.take().expect("piped stdout"), max_bytes);
    if response.is_err() {
        let _ = child.kill();
    }
    let status = child.wait().map_err(|_| "Could not finish the animation download.")?;
    let bytes = response?;
    match status.code() {
        Some(0) => response_body(bytes),
        Some(28) => Err("Animation download timed out. Try again.".into()),
        Some(63) => Err(TOO_LARGE.into()),
        _ => Err("Could not download the animation. Check your connection and retry.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_accepts_direct_catalog_urls() {
        assert!(catalog_url("https://raw.githubusercontent.com/studio/repo/version/Run%20Fast.glb"));
        for url in [
            "http://raw.githubusercontent.com/studio/clip.glb",
            "https://raw.githubusercontent.com@other.example/file",
            "https://raw.githubusercontent.com.other.example/file",
            "https://raw.githubusercontent.com//other.example/file",
            "https://raw.githubusercontent.com/../file",
            "https://raw.githubusercontent.com/file?token=x",
            "https://raw.githubusercontent.com/clip\n.glb",
        ] {
            assert!(!catalog_url(url));
        }
    }

    #[test]
    fn accepts_only_complete_successes_within_the_byte_limit() {
        let bytes = read_bounded(&b"\0\xff200200"[..], 5).unwrap();
        assert_eq!(response_body(bytes).unwrap(), b"\0\xff200");
        assert_eq!(read_bounded(&b"abcd200"[..], 3).unwrap_err(), TOO_LARGE);
        for response in [b"abc302", b"abc404", b"abc206"] {
            assert!(response_body(response.to_vec()).is_err());
        }
        assert!(response_body(b"200".to_vec()).is_err());
    }
}
