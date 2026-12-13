//! Keep each adapter and its subprocesses in a separate job or process group.
use tokio::process::{Child, Command};

pub fn spawn(cmd: &mut Command) -> Result<(Child, ProcessTree), String> {
    #[cfg(unix)]
    cmd.process_group(0);
    let child = cmd.kill_on_drop(true).spawn().map_err(|e| e.to_string())?;
    let group = ProcessTree::attach(&child)?;
    Ok((child, group))
}

#[cfg(windows)]
pub struct ProcessTree { _handle: std::os::windows::io::OwnedHandle }

#[cfg(windows)]
impl ProcessTree {
    fn attach(child: &tokio::process::Child) -> Result<Self, String> {
        use std::os::windows::io::FromRawHandle;
        use windows_sys::Win32::System::JobObjects::*;
        let process = child.raw_handle().ok_or("Agent exited before startup")?;
        // SAFETY: the job handle is unique and owned for the lifetime of Conn.
        // The process handle stays borrowed from child during assignment.
        unsafe {
            let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if raw.is_null() { return Err(std::io::Error::last_os_error().to_string()); }
            let job = Self { _handle: std::os::windows::io::OwnedHandle::from_raw_handle(raw) };
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(raw, JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32) == 0
                || AssignProcessToJobObject(raw, process) == 0
            {
                return Err(format!("Could not supervise the agent process: {}",std::io::Error::last_os_error()));
            }
            Ok(job)
        }
    }
}

#[cfg(unix)]
pub struct ProcessTree(libc::pid_t);

#[cfg(unix)]
impl ProcessTree {
    fn attach(child: &Child) -> Result<Self, String> {
        let pid = child.id().ok_or("Agent exited before startup")?;
        if pid <= 1 || pid > libc::pid_t::MAX as u32 {
            return Err("Invalid agent process group".into());
        }
        Ok(Self(pid as libc::pid_t))
    }
}

#[cfg(unix)]
impl Drop for ProcessTree {
    fn drop(&mut self) {
        // SAFETY: spawn made this child the leader of a separate group.
        // No group ID is ever supplied by the webview or an agent.
        unsafe { libc::killpg(self.0, libc::SIGKILL); }
    }
}

#[cfg(all(test, unix))]
#[tokio::test]
async fn agents_have_an_independent_process_group() {
    let (mut child, tree) = spawn(Command::new("sleep").arg("30")).unwrap();
    assert_eq!(unsafe { libc::getpgid(tree.0) }, tree.0);
    assert_ne!(unsafe { libc::getpgrp() }, tree.0);
    drop(tree);
    let status = tokio::time::timeout(std::time::Duration::from_secs(4),child.wait()).await.unwrap().unwrap();
    assert!(!status.success());
}
