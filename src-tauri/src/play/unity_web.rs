//! One temporary, read-only loopback server for the sandboxed Unity player.
//! This does not reuse the external browser preview, its origin or its recorder.
use super::{asset, real_folder, select, valid};
use crate::{sources, store::Store};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read},
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    sync::Mutex,
    task::{JoinHandle, JoinSet},
    time::{timeout, Instant},
};

const EXPORT: &str = "Export an uncompressed Unity Web build inside Builds with index.html, a loader, .wasm and .data files.";
const UNAVAILABLE: &str = "Studio couldn’t open the local Unity player. Close the preview and retry.";
const IDLE: Duration = Duration::from_secs(180);
const SCRIPT: &str = r#"<script src="./studio-live.js"></script>"#;
const BRIDGE: &str = include_str!("unity_canvas.js");

#[derive(Default)]
pub(crate) struct WebPlayer(Mutex<Option<Session>>);

struct Session {
    project: i64,
    ticket: String,
    task: JoinHandle<()>,
}

impl Drop for Session {
    fn drop(&mut self) { self.task.abort(); }
}

struct Export {
    root: PathBuf,
    folder: String,
    html: String,
}

fn directory(root: &Path, folder: &str) -> Option<PathBuf> {
    if !real_folder(root) { return None; }
    let mut path = root.to_owned();
    for part in folder.split('/') {
        if !valid(part) || part.chars().any(char::is_control) { return None; }
        path.push(part);
        if !real_folder(&path) { return None; }
    }
    let path = path.canonicalize().ok()?;
    path.starts_with(root).then_some(path)
}

fn open(path: &Path) -> Option<(File, u64)> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || !sources::regular(&meta) { return None; }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let file = options.open(path).ok()?;
    let m = file.metadata().ok()?;
    (m.is_file() && sources::regular(&m)).then_some((file, m.len()))
}

fn page(index: &Path) -> Option<String> {
    const LIMIT: u64 = 2 * 1024 * 1024;
    let (file, len) = open(index)?;
    if !(1..=LIMIT).contains(&len) { return None; }
    let mut html = String::new();
    file.take(LIMIT + 1).read_to_string(&mut html).ok()?;
    if html.len() as u64 != len || html.trim().is_empty() { return None; }
    // Keep standards mode and the original scripts' execution order. Install
    // our fixed bridge before Unity requests its WebGL context.
    let lower = html.to_ascii_lowercase();
    let before_scripts = lower.split("<script").next()?;
    let position = ["<head", "<!doctype"].into_iter().find_map(|tag| {
        let at = before_scripts.find(tag)?;
        Some(at + before_scripts[at..].find('>')? + 1)
    }).unwrap_or(0);
    html.insert_str(position, SCRIPT);
    Some(html)
}

impl Export {
    fn discover(root: &Path, expected: &str) -> Result<Self, String> {
        if !root.is_absolute() || root.parent().is_none() || !real_folder(root) { return Err(EXPORT.into()); }
        #[cfg(windows)]
        if !matches!(root.components().next(), Some(std::path::Component::Prefix(p))
            if matches!(p.kind(),std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_))) {
            return Err(EXPORT.into());
        }
        // Match the same native discovery used by latest_build. The UI names
        // an expected result, never a folder to be exposed by the server.
        let target = select(root, "Unity Web", None, false, None)?.ok_or(EXPORT)?;
        if target.path != expected {
            return Err("The Unity Web build changed. Refresh the player and try again.".into());
        }
        let (folder, name) = target.path.rsplit_once('/').ok_or(EXPORT)?;
        if target.kind != "Browser" || !folder.split('/').next().is_some_and(|s| s.eq_ignore_ascii_case("Builds"))
            || !name.eq_ignore_ascii_case("index.html") {
            return Err(EXPORT.into());
        }
        let root = root.canonicalize().map_err(|_| EXPORT)?;
        let dir = directory(&root, folder).ok_or(EXPORT)?;
        let build = dir.join("Build");
        if !real_folder(&build) { return Err(EXPORT.into()); }
        let (mut loader, mut data, mut wasm) = (false, false, false);
        for entry in fs::read_dir(&build).map_err(|_| EXPORT)?.take(256).flatten() {
            let Ok(name) = entry.file_name().into_string() else { continue };
            if !valid(&name) || name.chars().any(char::is_control) { continue; }
            let name = name.to_ascii_lowercase();
            if name.ends_with(".loader.js") {
                loader |= open(&entry.path()).is_some_and(|(_, len)| len > 0);
            } else if name.ends_with(".data") {
                data |= open(&entry.path()).is_some_and(|(_, len)| len > 0);
            } else if name.ends_with(".wasm") {
                let mut magic = [0u8; 8];
                wasm |= open(&entry.path()).is_some_and(|(mut file, _)| file.read_exact(&mut magic).is_ok())
                    && &magic == b"\0asm\x01\0\0\0";
            }
            if loader && data && wasm { break; }
        }
        if !loader || !data || !wasm { return Err(EXPORT.into()); }
        let html = page(&dir.join(name)).ok_or(EXPORT)?;
        Ok(Self { root, folder: folder.into(), html })
    }

    // Revalidate the path on each request. Only the runtime's known folders
    // are reachable, even if a project has other HTML or source beside them.
    fn resource(&self, request: &str) -> Option<(File, u64, &'static str)> {
        let dir = directory(&self.root, &self.folder)?;
        let (path, mime) = asset(&dir, request)?;
        let relative = path.strip_prefix(&dir).ok()?.to_str()?.replace('\\', "/");
        if relative.chars().any(char::is_control) { return None; }
        let (folder, file) = relative.split_once('/')?;
        let allowed = match folder {
            "Build" => {
                let name = file.to_ascii_lowercase();
                !name.contains('/') && [".loader.js", ".framework.js", ".worker.js",
                    ".wasm", ".data", ".symbols.json"].iter().any(|suffix| name.ends_with(suffix))
            }
            "TemplateData" => mime.starts_with("image/") || mime.starts_with("font/")
                || matches!(mime, "text/css" | "text/javascript"),
            "StreamingAssets" => !matches!(mime, "text/html" | "text/javascript" | "application/wasm"),
            _ => false,
        };
        if !allowed || !path.canonicalize().ok()?.starts_with(&dir) { return None; }
        let (file, len) = open(&path)?;
        Some((file, len, mime))
    }
}

struct Server {
    build: Export,
    host: String,
    prefix: String,
}

impl Server {
    async fn request(&self, socket: &mut TcpStream) -> Option<(String, String)> {
        let mut reader = BufReader::new(socket).take(16 * 1024);
        let mut line = String::new();
        reader.read_line(&mut line).await.ok()?;
        let mut fields = line.strip_suffix("\r\n")?.split(' ');
        let method = fields.next()?;
        let path = fields.next()?.strip_prefix(&self.prefix)?.split('?').next()?;
        if !matches!(method, "GET" | "HEAD" | "OPTIONS") || !path.starts_with('/')
            || path.starts_with("//") || path.len() > 4096 || path.contains(['\\','#'])
            || fields.next()? != "HTTP/1.1" || fields.next().is_some() { return None; }
        let mut host = false;
        let mut header = String::new();
        loop {
            header.clear();
            reader.read_line(&mut header).await.ok()?;
            let text = header.strip_suffix("\r\n")?;
            if text.is_empty() { break; }
            let (key, value) = text.split_once(':')?;
            let value = value.trim();
            match key.to_ascii_lowercase().as_str() {
                "host" if !host && value == self.host => host = true,
                "host" | "transfer-encoding" => return None,
                "origin" if value != "null" => return None,
                "content-length" if value != "0" => return None,
                "access-control-request-method" if !matches!(value,"GET" | "HEAD") => return None,
                _ => {}
            }
        }
        host.then(|| (method.to_owned(), path.to_owned()))
    }

    async fn serve(self: Arc<Self>, mut socket: TcpStream) -> io::Result<bool> {
        const DENY: &[u8] = b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
        let Ok(Some((method, path))) = timeout(Duration::from_secs(5), self.request(&mut socket)).await else {
            socket.write_all(DENY).await?;
            return Ok(false);
        };
        let mut file = None;
        let (mime, data) = match path.as_str() {
            "/index.html" => ("text/html; charset=utf-8", self.build.html.as_bytes()),
            "/studio-live.js" => ("text/javascript; charset=utf-8", BRIDGE.as_bytes()),
            _ => {
                let server = self.clone();
                let result = tokio::task::spawn_blocking(move || server.build.resource(&path)).await;
                let Ok(Some((handle, len, mime))) = result else {
                    socket.write_all(DENY).await?;
                    return Ok(false);
                };
                file = Some(tokio::fs::File::from_std(handle).take(len));
                (mime, &[][..])
            }
        };
        let preflight = method == "OPTIONS";
        let status = if preflight { "204 No Content" } else { "200 OK" };
        let len = file.as_ref().map_or(data.len() as u64, |f| f.limit());
        let length = if preflight { String::new() } else { format!("Content-Length: {len}\r\n") };
        // A sandboxed iframe has an opaque origin. Pin every permitted URL
        // to this server's capability path. Never grant Studio IPC access.
        let scope = format!("http://{}{}/", self.host, self.prefix);
        let headers = format!("HTTP/1.1 {status}\r\nContent-Type: {mime}\r\n{length}\
            Access-Control-Allow-Origin: null\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n\
            Access-Control-Allow-Headers: Content-Type, Range, Cache-Control, If-Modified-Since, X-Unity-Version, X-Requested-With\r\n\
            Content-Security-Policy: sandbox allow-scripts allow-pointer-lock; default-src 'none'; \
            base-uri 'none'; form-action 'none'; script-src {scope} 'unsafe-inline' 'wasm-unsafe-eval' blob:; \
            connect-src {scope} blob:; worker-src blob: {scope}; style-src {scope} 'unsafe-inline'; \
            img-src {scope} blob: data:; font-src {scope} data:; media-src {scope} blob: data:\r\n\
            Permissions-Policy: microphone=(), camera=(), geolocation=(), payment=(), usb=()\r\n\
            X-DNS-Prefetch-Control: off\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n\
            Cache-Control: no-store\r\nConnection: close\r\n\r\n");
        socket.write_all(headers.as_bytes()).await?;
        if method == "GET" {
            if let Some(mut file) = file { tokio::io::copy(&mut file, &mut socket).await?; }
            else { socket.write_all(data).await?; }
        }
        Ok(true)
    }

    async fn run(self: Arc<Self>, listener: TcpListener) {
        let mut requests = JoinSet::new();
        let mut expires = Instant::now() + IDLE;
        loop {
            tokio::select! {
                _ = tokio::time::sleep_until(expires) => break,
                done = requests.join_next(), if !requests.is_empty() => {
                    if matches!(done, Some(Ok(Ok(Ok(true))))) { expires = Instant::now() + IDLE; }
                }
                accepted = listener.accept(), if requests.len() < 24 => {
                    let Ok((stream, _)) = accepted else { break };
                    requests.spawn(timeout(Duration::from_secs(90), self.clone().serve(stream)));
                }
            }
        }
        // Dropping JoinSet also cancels in-flight transfers on stop or expiry.
    }
}

impl WebPlayer {
    async fn start(&self, project: i64, root: PathBuf, expected: String, ticket: String) -> Result<String, String> {
        if !(16..=96).contains(&ticket.len())
            || !ticket.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_')) {
            return Err(UNAVAILABLE.into());
        }
        // Serialize starts and stops so a disposed UI cannot leave a server
        // behind during discovery, or a stale stop close a newer player.
        let mut active = self.0.lock().await;
        let build = tokio::task::spawn_blocking(move || Export::discover(&root, &expected))
            .await.map_err(|_| UNAVAILABLE)??;
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(|_| UNAVAILABLE)?;
        let host = listener.local_addr().map_err(|_| UNAVAILABLE)?.to_string();
        let mut secret = [0u8; 24];
        getrandom::fill(&mut secret).map_err(|_| UNAVAILABLE)?;
        let prefix = format!("/{}", secret.iter().map(|b| format!("{b:02x}")).collect::<String>());
        let url = format!("http://{host}{prefix}/index.html");
        let server = Arc::new(Server { build, host, prefix });
        *active = Some(Session { project, ticket, task: tokio::spawn(server.run(listener)) });
        Ok(url)
    }

    async fn stop(&self, project: i64, ticket: &str) {
        let mut active = self.0.lock().await;
        if active.as_ref().is_some_and(|s| s.project == project && s.ticket == ticket) {
            if let Some(mut session) = active.take() {
                session.task.abort();
                let _ = (&mut session.task).await;
            }
        }
    }
}

fn studio(window: &tauri::WebviewWindow) -> bool {
    window.label() == "main" && window.url().is_ok_and(|url| {
        matches!(url.as_str(), "tauri://localhost/" | "tauri://localhost/index.html"
            | "http://tauri.localhost/" | "http://tauri.localhost/index.html")
    })
}

#[tauri::command]
pub(crate) async fn start_unity_web(
    window: tauri::WebviewWindow, store: tauri::State<'_, Store>, state: tauri::State<'_, WebPlayer>,
    project_id: i64, expected: String, ticket: String,
) -> Result<String, String> {
    if !studio(&window) { return Err(UNAVAILABLE.into()); }
    let root = PathBuf::from(store.project(project_id)?.path);
    state.start(project_id, root, expected, ticket).await
}

#[tauri::command]
pub(crate) async fn stop_unity_web(
    window: tauri::WebviewWindow, state: tauri::State<'_, WebPlayer>, project_id: i64, ticket: String,
) -> Result<(), String> {
    if !studio(&window) { return Err(UNAVAILABLE.into()); }
    state.stop(project_id, &ticket).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const INDEX: &str = "Builds/Web/index.html";
    const TICKET: &str = "a-session-ticket-for-testing";
    const HTML: &str = "<!doctype html><html><head><title>Game</title></head><body><canvas id=\"unity-canvas\"></canvas><script src=\"Build/game.loader.js\"></script></body></html>";

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!("ugds-unity-web-{:x}", getrandom::u64().unwrap()));
            let export = root.join("Builds/Web");
            for folder in ["Build", "StreamingAssets/Video", "TemplateData"] {
                fs::create_dir_all(export.join(folder)).unwrap();
            }
            for (rel, content) in [
                ("index.html", HTML), ("Build/game.loader.js", "createUnityInstance()"),
                ("Build/game.data", "unity data"), ("Build/game.wasm", "\0asm\x01\0\0\0"),
                ("Build/game.framework.js", "runtime"), ("TemplateData/style.css", "canvas{}"),
                ("StreamingAssets/Video/Scene 1.mp4", "video"), ("studio-live.js", "wrong bridge"),
                ("private.json", "private"), ("Build/other.js", "other"), ("TemplateData/hidden.html", "hidden"),
                ("StreamingAssets/custom.js", "custom"), ("StreamingAssets/.hidden.json", "hidden"),
            ] { fs::write(export.join(rel), content).unwrap(); }
            Self(root)
        }

        async fn start(&self, state: &WebPlayer, ticket: &str) -> (String, String) {
            let url = state.start(7, self.0.clone(), INDEX.into(), ticket.into()).await.unwrap();
            let (host, secret) = url.strip_prefix("http://").unwrap()
                .strip_suffix("/index.html").unwrap().split_once('/').unwrap();
            assert!(host.starts_with("127.0.0.1:"));
            assert!(secret.len() == 48 && secret.bytes().all(|b| b.is_ascii_hexdigit()));
            (host.to_owned(), format!("/{secret}"))
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    async fn request(host: &str, path: &str, method: &str, headers: &str) -> (String, String) {
        let mut socket = TcpStream::connect(host).await.unwrap();
        socket.write_all(format!("{method} {path} HTTP/1.1\r\n{headers}\r\n\r\n").as_bytes()).await.unwrap();
        let mut response = String::new();
        timeout(Duration::from_secs(3), socket.read_to_string(&mut response)).await.unwrap().unwrap();
        let (head, body) = response.split_once("\r\n\r\n").unwrap();
        (head.into(), body.into())
    }

    #[test]
    fn only_current_uncompressed_unity_exports_in_builds_are_eligible() {
        let game = Fixture::new();
        assert!(Export::discover(&game.0, INDEX).is_ok());
        for old in ["index.html", "Builds/Web/../Web/index.html", "Builds/Old/index.html"] {
            assert!(Export::discover(&game.0, old).is_err());
        }
        let wasm = game.0.join("Builds/Web/Build/game.wasm");
        fs::write(&wasm, "invalid").unwrap();
        assert!(Export::discover(&game.0, INDEX).is_err());
        fs::write(&wasm, b"\0asm\x01\0\0\0").unwrap();
        let loader = game.0.join("Builds/Web/Build/game.loader.js");
        let hidden = loader.with_file_name(".hidden.loader.js");
        fs::rename(&loader, &hidden).unwrap();
        assert!(Export::discover(&game.0, INDEX).is_err());
        fs::rename(hidden, loader).unwrap();
        fs::rename(game.0.join("Builds/Web"), game.0.join("outside")).unwrap();
        assert!(Export::discover(&game.0, "outside/index.html").is_err());
        fs::write(game.0.join("Builds/index.html"), HTML).unwrap();
        assert!(Export::discover(&game.0, "Builds/index.html").is_err());
    }

    #[tokio::test]
    async fn loopback_serves_a_sandboxed_game_and_never_modifies_the_build() {
        let game = Fixture::new();
        let state = WebPlayer::default();
        let (host, secret) = game.start(&state, TICKET).await;
        let headers = format!("Host: {host}\r\nOrigin: null");
        for (path, mime, expected) in [
            ("studio-live.js", "text/javascript", BRIDGE),
            ("Build/game.wasm", "application/wasm", "\0asm\x01\0\0\0"),
            ("Build/game.data?cache=3", "application/octet-stream", "unity data"),
            ("Build/game.loader.js", "text/javascript", "createUnityInstance()"),
            ("Build/game.framework.js", "text/javascript", "runtime"),
            ("TemplateData/style.css", "text/css", "canvas{}"),
            ("StreamingAssets/Video/Scene%201.mp4", "video/mp4", "video"),
        ] {
            let (head, body) = request(&host, &format!("{secret}/{path}"), "GET", &headers).await;
            assert!(head.starts_with("HTTP/1.1 200 OK"));
            assert!(head.contains(&format!("Content-Type: {mime}")));
            assert!(head.contains("Access-Control-Allow-Origin: null"));
            assert!(head.contains("X-Content-Type-Options: nosniff"));
            assert_eq!(body, expected);
        }
        let index = format!("{secret}/index.html");
        let (head, page) = request(&host, &index, "GET", &headers).await;
        assert!(head.contains("sandbox allow-scripts allow-pointer-lock; default-src 'none'"));
        assert!(!head.contains("allow-same-origin") && !head.contains("Access-Control-Allow-Credentials"));
        assert!(head.contains(&format!("connect-src http://{host}{secret}/ blob:;")));
        assert_eq!(page, HTML.replace("<head>", &format!("<head>{SCRIPT}")));
        assert_eq!(fs::read_to_string(game.0.join(INDEX)).unwrap(), HTML);
        let (head, body) = request(&host, &index, "HEAD", &headers).await;
        assert!(body.is_empty() && head.contains(&format!("Content-Length: {}", page.len())));
        let (head, body) = request(&host, &index, "OPTIONS", &headers).await;
        assert!(body.is_empty() && head.starts_with("HTTP/1.1 204"));
        state.stop(7, TICKET).await;
    }

    #[tokio::test]
    async fn rejects_other_hosts_origins_tickets_and_paths() {
        let game = Fixture::new();
        let state = WebPlayer::default();
        let (host, secret) = game.start(&state, TICKET).await;
        let headers = format!("Host: {host}");
        for path in ["/index.html", "/wrong/index.html", "/__studio_frame", &format!("{secret}x/index.html")] {
            let (head, _) = request(&host, path, "GET", &headers).await;
            assert!(head.starts_with("HTTP/1.1 404"));
        }
        for path in ["private.json", "Build/other.js", "TemplateData/hidden.html", "StreamingAssets/custom.js",
            "StreamingAssets/.hidden.json", "Build/../private.json", "Build/%2e%2e/private.json",
            "Build/%2E%2E%5cprivate.json", "Build/%2Fgame.wasm", "/index.html", "Build/game.data%00"] {
            let (head, body) = request(&host, &format!("{secret}/{path}"), "GET", &headers).await;
            assert!(head.starts_with("HTTP/1.1 404") && body.is_empty());
        }
        let index = format!("{secret}/index.html");
        for (method, values) in [("POST", headers.clone()), ("GET", "Host: example.org".into()),
            ("GET", format!("{headers}\r\n{headers}")), ("GET", format!("{headers}\r\nOrigin: https://example.org")),
            ("GET", format!("{headers}\r\nTransfer-Encoding: chunked"))] {
            let (head, _) = request(&host, &index, method, &values).await;
            assert!(head.starts_with("HTTP/1.1 404"));
        }
        let (new_host, new_secret) = game.start(&state, "the-next-ticket-for-testing").await;
        assert!(new_secret != secret);
        state.stop(7, TICKET).await;
        state.stop(8, "the-next-ticket-for-testing").await;
        let (head, _) = request(&new_host, &format!("{new_secret}/index.html"), "GET", &format!("Host: {new_host}")).await;
        assert!(head.starts_with("HTTP/1.1 200"));
        state.stop(7, "the-next-ticket-for-testing").await;
        assert!(TcpStream::connect(new_host).await.is_err());
    }

    #[tokio::test(start_paused = true)]
    async fn idle_player_releases_its_listener() {
        let game = Fixture::new();
        let state = WebPlayer::default();
        let (host, _) = game.start(&state, TICKET).await;
        tokio::task::yield_now().await;
        tokio::time::advance(IDLE + Duration::from_secs(1)).await;
        tokio::task::yield_now().await;
        assert!(TcpStream::connect(host).await.is_err());
    }

    #[tokio::test]
    #[ignore = "Requires a disposable UltraWebGL-* project in TEMP and a browser test runner."]
    async fn temporary_web_player() {
        use std::io::Write;
        let root = PathBuf::from(std::env::var_os("UGDS_TEST_UNITY_WEB_ROOT").expect("Set the disposable fixture root."));
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(root.is_absolute() && real_folder(&root));
        let root = root.canonicalize().unwrap();
        assert!(root.parent() == Some(temp.as_path()));
        let suffix = root.file_name().unwrap().to_str().unwrap().strip_prefix("UltraWebGL-").unwrap();
        assert!(!suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'));
        let stop = root.join("preview-stop");
        let ready = root.join("preview-url.txt");
        assert!(stop.symlink_metadata().is_err());
        let state = WebPlayer::default();
        let url = state.start(7, root.clone(), INDEX.into(), TICKET.into()).await.unwrap();
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options.open(&ready).unwrap().write_all(url.as_bytes()).unwrap();
        let deadline = Instant::now() + Duration::from_secs(300);
        while Instant::now() < deadline && stop.symlink_metadata().is_err()
            && state.0.lock().await.as_ref().is_some_and(|s| !s.task.is_finished()) {
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        state.stop(7, TICKET).await;
        if real_folder(&root) { fs::remove_file(ready).unwrap(); }
    }

    #[test]
    fn refuses_links_even_after_server_start() {
        #[cfg(unix)]
        use std::os::unix::fs::{symlink as link_dir, symlink as link_file};
        #[cfg(windows)]
        use std::os::windows::fs::{symlink_dir as link_dir, symlink_file as link_file};
        let game = Fixture::new();
        let build = Export::discover(&game.0, INDEX).unwrap();
        let dir = game.0.join("Builds/Web");
        let first = link_file(dir.join("private.json"), dir.join("StreamingAssets/data.json"));
        #[cfg(windows)]
        if first.as_ref().is_err_and(|e| e.raw_os_error() == Some(1314)) { return; }
        first.unwrap();
        assert!(build.resource("/StreamingAssets/data.json").is_none());
        fs::rename(&dir, game.0.join("other")).unwrap();
        link_dir(game.0.join("other"), &dir).unwrap();
        assert!(build.resource("/Build/game.data").is_none());
        assert!(Export::discover(&game.0, INDEX).is_err());
    }
}
