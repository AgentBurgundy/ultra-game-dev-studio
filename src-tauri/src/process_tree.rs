//! Own the entire Windows adapter tree, including children of npm shims.
#[cfg(windows)]
pub struct ProcessTree { _handle: std::os::windows::io::OwnedHandle }

#[cfg(windows)]
impl ProcessTree {
    pub fn attach(child: &tokio::process::Child) -> Result<Self, String> {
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

#[cfg(not(windows))]
pub struct ProcessTree;
#[cfg(not(windows))]
impl ProcessTree {
    pub fn attach(_: &tokio::process::Child) -> Result<Self, String> { Ok(Self) }
}
