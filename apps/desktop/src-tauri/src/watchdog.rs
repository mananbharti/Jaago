//! Hard mode's guard: a tiny copy of the app that waits for the main app to die.
//! If the main app is killed (Task Manager, `kill`, Force Quit) while an alarm is ringing,
//! the guard starts it again and the ring picks up where it was.
use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
};

const FLAG: &str = "--watchdog";

pub fn exe() -> Option<PathBuf> {
    // Inside an AppImage the binary lives on a mount that vanishes with us; relaunch the AppImage itself.
    if let Some(p) = std::env::var_os("APPIMAGE") {
        return Some(PathBuf::from(p));
    }
    std::env::current_exe().ok()
}

/// Called first thing in main(). Returns true if this process was the guard (and has finished).
pub fn maybe_run() -> bool {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) != Some(FLAG) {
        return false;
    }
    let Some(dir) = args.get(2).map(PathBuf::from) else { return true };
    // Block until the main app closes our stdin: it does so only by dying (or by killing us on a clean quit).
    let mut buf = [0u8; 64];
    let mut stdin = std::io::stdin();
    while matches!(stdin.read(&mut buf), Ok(n) if n > 0) {}
    std::thread::sleep(std::time::Duration::from_millis(800));
    if ringing(&dir) {
        if let Some(exe) = exe() {
            let _ = Command::new(exe).stdin(Stdio::null()).spawn();
        }
    }
    true
}

fn ringing(dir: &Path) -> bool {
    dir.join("ring.json").exists()
}

pub struct Guard {
    child: Child,
    _stdin: ChildStdin,
}

impl Guard {
    pub fn start(dir: &Path) -> Option<Self> {
        let mut cmd = Command::new(std::env::current_exe().ok()?);
        cmd.arg(FLAG).arg(dir).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // Own session, so closing the terminal or the app's process group doesn't take the guard down too.
            unsafe {
                cmd.pre_exec(|| {
                    libc::setsid();
                    Ok(())
                });
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const DETACHED_PROCESS: u32 = 0x0000_0008;
            const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
            cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
        }
        let mut child = cmd.spawn().ok()?;
        let stdin = child.stdin.take()?;
        Some(Self { child, _stdin: stdin })
    }

    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// A clean stop: kill the guard first so it doesn't relaunch us.
    pub fn stop(mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
