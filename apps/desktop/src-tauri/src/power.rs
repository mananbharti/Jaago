//! Keeping the laptop awake while an alarm is due, and asking it to wake up from sleep.
//! Lives on the scheduler thread: Windows execution states and waitable timers belong to the thread that set them.

/// Holds the laptop awake. Call `want` every tick; it only changes anything when the wish changes.
pub struct KeepAwake {
    on: Option<(bool, bool)>, // (awake, ignore lid) currently applied
    #[cfg(not(windows))]
    child: Option<std::process::Child>,
}

impl KeepAwake {
    pub fn new() -> Self {
        Self { on: None, #[cfg(not(windows))] child: None }
    }

    /// `awake`: an alarm is due soon or ringing. `display`: ringing, so keep the screen on too.
    pub fn want(&mut self, awake: bool, ignore_lid: bool, display: bool) {
        #[cfg(windows)]
        {
            use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED};
            let _ = ignore_lid;
            let mut flags = ES_CONTINUOUS;
            if awake {
                flags |= ES_SYSTEM_REQUIRED;
            }
            if display {
                flags |= ES_DISPLAY_REQUIRED;
            }
            // Re-assert every tick: cheap, and survives the power plan being changed under us.
            unsafe { SetThreadExecutionState(flags) };
            self.on = Some((awake, false));
        }
        #[cfg(not(windows))]
        {
            let _ = display;
            let wish = (awake, ignore_lid && awake);
            // Restart the helper if it died (killed by the user, or logind restarted).
            let dead = self.child.as_mut().map(|c| c.try_wait().ok().flatten().is_some()).unwrap_or(false);
            if self.on == Some(wish) && !dead {
                return;
            }
            self.stop();
            if awake {
                self.child = spawn_inhibitor(wish.1);
            }
            self.on = Some(wish);
        }
    }

    #[cfg(not(windows))]
    fn stop(&mut self) {
        if let Some(mut c) = self.child.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }

    pub fn active(&self) -> bool {
        matches!(self.on, Some((true, _)))
    }
}

impl Drop for KeepAwake {
    fn drop(&mut self) {
        #[cfg(not(windows))]
        self.stop();
    }
}

#[cfg(target_os = "linux")]
fn spawn_inhibitor(lid: bool) -> Option<std::process::Child> {
    let what = if lid { "sleep:handle-lid-switch" } else { "sleep" };
    std::process::Command::new("systemd-inhibit")
        .args([&format!("--what={what}"), "--who=Jaago", "--why=An alarm is due", "--mode=block", "sleep", "infinity"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .ok()
}

#[cfg(target_os = "macos")]
fn spawn_inhibitor(_lid: bool) -> Option<std::process::Child> {
    // -i: no idle sleep. -s: no system sleep on mains power. -w: end when we end.
    std::process::Command::new("caffeinate")
        .args(["-i", "-s", "-w", &std::process::id().to_string()])
        .stdin(std::process::Stdio::null())
        .spawn()
        .ok()
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn spawn_inhibitor(_lid: bool) -> Option<std::process::Child> {
    None
}

/// Asks the hardware clock to wake the machine a minute before the next alarm.
pub struct WakeTimer {
    armed_for: Option<i64>,
    #[cfg(windows)]
    handle: Option<windows::Win32::Foundation::HANDLE>,
}

/// One minute early, so the OS and audio are ready when it rings.
pub const LEAD_MS: i64 = 60_000;

impl WakeTimer {
    pub fn new() -> Self {
        Self { armed_for: None, #[cfg(windows)] handle: None }
    }

    /// Set (or clear with None) the wake time. Returns false if the OS refused.
    pub fn arm(&mut self, at_ms: Option<i64>) -> bool {
        if self.armed_for == at_ms {
            return true;
        }
        let ok = match at_ms {
            Some(at) => self.set(at - LEAD_MS),
            None => {
                self.clear();
                true
            }
        };
        self.armed_for = if ok { at_ms } else { None };
        ok
    }

    #[cfg(windows)]
    fn set(&mut self, wake_ms: i64) -> bool {
        use windows::Win32::System::Threading::{CreateWaitableTimerW, SetWaitableTimer};
        unsafe {
            if self.handle.is_none() {
                self.handle = CreateWaitableTimerW(None, true, None).ok();
            }
            let Some(h) = self.handle else { return false };
            // FILETIME: 100 ns ticks since 1601-01-01 UTC. Positive = absolute time.
            let due: i64 = wake_ms * 10_000 + 116_444_736_000_000_000;
            SetWaitableTimer(h, &due, 0, None, None, true).is_ok()
        }
    }

    #[cfg(windows)]
    fn clear(&mut self) {
        use windows::Win32::System::Threading::CancelWaitableTimer;
        if let Some(h) = self.handle {
            unsafe {
                let _ = CancelWaitableTimer(h);
            }
        }
    }

    #[cfg(target_os = "linux")]
    fn set(&mut self, wake_ms: i64) -> bool {
        let secs = (wake_ms / 1000).max(0);
        // The kernel refuses a new time while one is set, so clear first.
        std::fs::write(RTC, "0").is_ok() && std::fs::write(RTC, secs.to_string()).is_ok()
    }

    #[cfg(target_os = "linux")]
    fn clear(&mut self) {
        let _ = std::fs::write(RTC, "0");
    }

    #[cfg(not(any(target_os = "linux", windows)))]
    fn set(&mut self, _wake_ms: i64) -> bool {
        false // macOS needs admin rights for `pmset schedule wake`; see docs/PLAN.md.
    }

    #[cfg(not(any(target_os = "linux", windows)))]
    fn clear(&mut self) {}
}

impl Drop for WakeTimer {
    fn drop(&mut self) {
        #[cfg(windows)]
        if let Some(h) = self.handle.take() {
            unsafe {
                let _ = windows::Win32::Foundation::CloseHandle(h);
            }
        }
    }
}

#[cfg(target_os = "linux")]
pub const RTC: &str = "/sys/class/rtc/rtc0/wakealarm";

/// Can this user set the hardware wake alarm?
pub fn wake_supported() -> bool {
    #[cfg(target_os = "linux")]
    {
        std::fs::OpenOptions::new().write(true).open(RTC).is_ok()
    }
    #[cfg(windows)]
    {
        true
    }
    #[cfg(not(any(target_os = "linux", windows)))]
    {
        false
    }
}
