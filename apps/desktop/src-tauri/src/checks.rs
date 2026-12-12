//! "Will my alarm actually ring?" checks shown in the app, with one-click fixes where the OS allows.
use crate::{audio, engine::Engine, types::SystemCheck, volume};
#[cfg(target_os = "linux")]
use crate::power;
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

pub fn run(app: &AppHandle, engine: &Engine) -> Vec<SystemCheck> {
    let s = engine.settings();
    let (wake_ok, _) = engine.status();
    let mut out = Vec::new();

    let snd = audio::device_ok();
    out.push(SystemCheck::new(
        "sound", "Sound output", snd,
        if snd { "A speaker or headphones are ready." } else { "No sound output found. Plug in or turn on a speaker; Jaago retries on its own." },
        None,
    ));

    let vb = volume::backend();
    out.push(SystemCheck::new(
        "volume", "Volume override", vb.is_some(),
        match vb {
            Some(b) => format!("Jaago turns the volume up and unmutes while ringing ({b}), then puts it back."),
            None => install_hint_volume().into(),
        },
        None,
    ));

    let auto = app.autolaunch().is_enabled().unwrap_or(false);
    out.push(SystemCheck::new(
        "autostart", "Starts with your laptop", auto,
        if auto { "Jaago opens quietly in the tray when you log in." } else { "If Jaago isn't running, alarms can't ring. Turn this on." },
        (!auto).then_some("Turn on"),
    ));

    out.extend(os_checks(&s, wake_ok));
    out
}

fn install_hint_volume() -> &'static str {
    if cfg!(target_os = "linux") {
        "Can't change the system volume. Install wireplumber (wpctl) or pulseaudio-utils (pactl). Alarms still ring at the current volume."
    } else {
        "Can't change the system volume here. Alarms still ring at the current volume."
    }
}

#[cfg(target_os = "linux")]
fn os_checks(s: &crate::types::DesktopSettings, wake_ok: Option<bool>) -> Vec<SystemCheck> {
    let mut out = Vec::new();
    let inhibit = std::process::Command::new("systemd-inhibit").arg("--version").output().map(|o| o.status.success()).unwrap_or(false);
    out.push(SystemCheck::new(
        "awake", "Stay awake for alarms", inhibit,
        if inhibit { "Jaago stops the laptop from sleeping while an alarm is due in the next 12 hours." }
        else { "systemd-inhibit isn't available, so the laptop may sleep through alarms. Turn off automatic suspend in your power settings." },
        None,
    ));
    if s.wake_from_sleep {
        let ok = power::wake_supported() && wake_ok != Some(false);
        out.push(SystemCheck::new(
            "rtc", "Wake from sleep", ok,
            if ok { "The laptop's clock is set to wake it a minute before the next alarm." }
            else { "Linux only lets admins set the wake clock. Fix asks for your password once and allows Jaago to set it." },
            (!ok).then_some("Allow"),
        ));
    }
    out
}

#[cfg(windows)]
fn os_checks(s: &crate::types::DesktopSettings, wake_ok: Option<bool>) -> Vec<SystemCheck> {
    let mut out = Vec::new();
    if s.wake_from_sleep {
        let allowed = wake_timers_allowed();
        let ok = allowed && wake_ok != Some(false);
        out.push(SystemCheck::new(
            "waketimers", "Wake from sleep", ok,
            if ok { "Windows wake timers are on; the laptop wakes a minute before the next alarm. Some laptops with Modern Standby ignore them." }
            else { "Wake timers are off in your power plan, so a sleeping laptop stays asleep." },
            (!ok).then_some("Turn on"),
        ));
    }
    out.push(SystemCheck::new(
        "awake", "Stay awake for alarms", true,
        "Jaago stops Windows from sleeping while an alarm is due in the next 12 hours. Closing the lid can still sleep the laptop: set the lid action to Do nothing in Power Options.",
        None,
    ));
    out
}

#[cfg(windows)]
fn wake_timers_allowed() -> bool {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powercfg")
        .args(["/q", "SCHEME_CURRENT", "SUB_SLEEP", "RTCWAKE"])
        .creation_flags(0x0800_0000) // no console window
        .output();
    match out {
        Ok(o) => {
            let t = String::from_utf8_lossy(&o.stdout).to_lowercase();
            // "Current AC Power Setting Index: 0x00000001" (0 = disabled, 1 = enabled, 2 = important only)
            let ac = t.lines().find(|l| l.contains("current ac power setting index")).map(|l| !l.trim_end().ends_with("0x00000000"));
            ac.unwrap_or(true)
        }
        Err(_) => true,
    }
}

#[cfg(target_os = "macos")]
fn os_checks(_s: &crate::types::DesktopSettings, _wake_ok: Option<bool>) -> Vec<SystemCheck> {
    vec![
        SystemCheck::new("awake", "Stay awake for alarms", true,
            "Jaago keeps the Mac from idle-sleeping while an alarm is due. Closing the lid still sleeps it unless it's plugged into a display.", None),
        SystemCheck::new("rtc", "Wake from sleep", false,
            "macOS only lets admins schedule wake-ups, so leave the Mac awake and the lid open on alarm nights.", None),
    ]
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn os_checks(_s: &crate::types::DesktopSettings, _w: Option<bool>) -> Vec<SystemCheck> {
    Vec::new()
}

pub fn fix(app: &AppHandle, id: &str) -> Result<(), String> {
    match id {
        "autostart" => app.autolaunch().enable().map_err(|e| e.to_string()),
        #[cfg(target_os = "linux")]
        "rtc" => fix_rtc(),
        #[cfg(windows)]
        "waketimers" => fix_wake_timers(),
        _ => Err("Nothing to fix here.".into()),
    }
}

#[cfg(target_os = "linux")]
fn fix_rtc() -> Result<(), String> {
    // Give this user ownership of the wake clock now and after every boot (udev rule). Asks for the admin password once.
    let user = std::env::var("USER").map_err(|_| "Unknown user".to_string())?;
    if user.is_empty() || !user.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.') {
        return Err("Unusual user name; set it up by hand (see the guide).".into());
    }
    let rule = format!("ACTION==\"add\", SUBSYSTEM==\"rtc\", KERNEL==\"rtc0\", RUN+=\"/bin/chown {user} /sys/class/rtc/%k/wakealarm\"");
    let script = format!("printf '%s\\n' '{rule}' > /etc/udev/rules.d/90-jaago-rtc.rules && chown {user} {}", power::RTC);
    let st = std::process::Command::new("pkexec").args(["sh", "-c", &script]).status().map_err(|e| format!("pkexec: {e}"))?;
    if st.success() { Ok(()) } else { Err("Permission wasn't given.".into()) }
}

#[cfg(windows)]
fn fix_wake_timers() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    for args in [
        &["/setacvalueindex", "SCHEME_CURRENT", "SUB_SLEEP", "RTCWAKE", "1"][..],
        &["/setdcvalueindex", "SCHEME_CURRENT", "SUB_SLEEP", "RTCWAKE", "1"][..],
        &["/setactive", "SCHEME_CURRENT"][..],
    ] {
        let st = std::process::Command::new("powercfg").args(args).creation_flags(0x0800_0000).status().map_err(|e| e.to_string())?;
        if !st.success() {
            return Err("Windows refused. Turn on 'Allow wake timers' in Power Options > Sleep.".into());
        }
    }
    Ok(())
}
