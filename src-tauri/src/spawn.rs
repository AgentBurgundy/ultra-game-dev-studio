//! Child processes must never flash a console window.
//!
//! The app is a GUI process with no console of its own, so every child it
//! starts (`cmd /c` shims, agent CLIs, ACP adapters) is otherwise given a
//! console window of its own. That is what put three black windows on screen
//! at launch: one per detected agent, for its `--version` call.
//!
//! Every spawn in the app goes through one of the two helpers below.

/// `CREATE_NO_WINDOW` from the Windows API.
#[cfg(windows)]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Build `cmd` so that starting it opens no console window.
#[cfg(windows)]
pub fn hide_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(CREATE_NO_WINDOW)
}

/// Nothing to hide away from Windows.
#[cfg(not(windows))]
pub fn hide_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    cmd
}

/// The same for an asynchronous (tokio) command.
#[cfg(windows)]
pub fn hide_window_async(cmd: &mut tokio::process::Command) -> &mut tokio::process::Command {
    cmd.creation_flags(CREATE_NO_WINDOW)
}

#[cfg(not(windows))]
pub fn hide_window_async(cmd: &mut tokio::process::Command) -> &mut tokio::process::Command {
    cmd
}

/// Test support: a child that reports whether it owns a console window.
///
/// `std::process::Command` gives no way to read its creation flags back, so
/// the tests start this very test binary again and ask the child. That is
/// also the only thing a user can see: a console window appearing.
#[cfg(all(test, windows))]
pub(crate) mod test_support {
    use std::env;
    use std::path::PathBuf;

    /// Set on the child so it reports instead of starting children of its own.
    pub const CHILD_ENV: &str = "UGDS_SPAWN_CHILD";
    /// The test that plays the child.
    pub const PROBE_TEST: &str = "console_probe";

    #[link(name = "kernel32")]
    extern "system" {
        fn GetConsoleWindow() -> *mut core::ffi::c_void;
    }

    /// Whether this process owns a console window.
    pub fn has_console() -> bool {
        unsafe { !GetConsoleWindow().is_null() }
    }

    pub fn current_exe() -> PathBuf {
        env::current_exe().expect("the test binary path")
    }

    /// Arguments that make a child run only the probe, uncaptured.
    pub fn probe_args() -> Vec<&'static str> {
        vec![PROBE_TEST, "--nocapture", "--test-threads=1"]
    }

    fn combine(out: &std::process::Output) -> String {
        format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        )
    }

    /// Runs `cmd` and returns everything the child said.
    pub fn console_report(cmd: &mut std::process::Command) -> String {
        cmd.env(CHILD_ENV, "1");
        let out = cmd.output().expect("the probe child starts");
        let text = combine(&out);
        assert!(out.status.success(), "the probe child failed: {text}");
        text
    }

    /// The same for an asynchronous (tokio) command.
    pub fn console_report_async(cmd: &mut tokio::process::Command) -> String {
        cmd.env(CHILD_ENV, "1");
        let runtime = tokio::runtime::Runtime::new().expect("a tokio runtime");
        let out = runtime.block_on(cmd.output()).expect("the probe child starts");
        let text = combine(&out);
        assert!(out.status.success(), "the probe child failed: {text}");
        text
    }

    /// True when the child reported that it has no console window.
    pub fn says_no_console(text: &str) -> bool {
        text.contains("console=false")
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::test_support as support;
    use super::hide_window;
    use std::env;
    use std::process::Command;

    /// The child half of the probe: prints whether it owns a console window.
    #[test]
    fn console_probe() {
        if env::var(support::CHILD_ENV).is_err() {
            return;
        }
        println!("console={}", support::has_console());
    }

    /// The probe has to see a console when the child has one, otherwise
    /// "console=false" would prove nothing.
    #[test]
    fn the_probe_sees_a_console_when_the_child_has_one() {
        if !support::has_console() {
            return;
        }
        let mut cmd = Command::new(support::current_exe());
        cmd.args(support::probe_args());
        let report = support::console_report(&mut cmd);
        assert!(report.contains("console=true"), "plain child: {report}");
    }

    #[test]
    fn a_child_started_through_the_helper_gets_no_console_window() {
        let mut cmd = Command::new(support::current_exe());
        cmd.args(support::probe_args());
        hide_window(&mut cmd);
        let report = support::console_report(&mut cmd);
        assert!(support::says_no_console(&report), "hidden child: {report}");
    }
}
