//! Turn the system volume up and unmute while an alarm rings, and put it back afterwards.
//! Windows: Core Audio endpoint volume. Linux: PipeWire (wpctl), then PulseAudio (pactl), then ALSA (amixer).
//! macOS: AppleScript `set volume`.

/// What the volume was before we touched it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Saved {
    pub level: f32,
    pub muted: bool,
}

pub fn get() -> Option<Saved> {
    imp::get()
}

/// Full volume, unmuted.
pub fn force_max() -> bool {
    imp::set(1.0, false)
}

pub fn restore(s: Saved) {
    imp::set(s.level, s.muted);
}

/// Which mechanism this machine has, for the system checks. None means we can't change volume.
pub fn backend() -> Option<&'static str> {
    imp::backend()
}

#[cfg(target_os = "linux")]
mod imp {
    use super::Saved;
    use std::process::Command;

    fn run(cmd: &str, args: &[&str]) -> Option<String> {
        let out = Command::new(cmd).args(args).output().ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
    }

    pub fn backend() -> Option<&'static str> {
        if run("wpctl", &["get-volume", "@DEFAULT_AUDIO_SINK@"]).is_some() {
            Some("PipeWire")
        } else if run("pactl", &["get-sink-volume", "@DEFAULT_SINK@"]).is_some() {
            Some("PulseAudio")
        } else if run("amixer", &["sget", "Master"]).is_some() {
            Some("ALSA")
        } else {
            None
        }
    }

    /// "Volume: 0.40 [MUTED]"
    pub fn parse_wpctl(s: &str) -> Option<Saved> {
        let v = s.split_whitespace().nth(1)?.parse::<f32>().ok()?;
        Some(Saved { level: v, muted: s.contains("MUTED") })
    }

    /// "Volume: front-left: 26214 /  40% / -23.87 dB,   front-right: ..."
    pub fn parse_percent(s: &str) -> Option<f32> {
        let i = s.find('%')?;
        let num: String = s[..i].chars().rev().take_while(|c| c.is_ascii_digit()).collect::<Vec<_>>().into_iter().rev().collect();
        num.parse::<f32>().ok().map(|p| p / 100.0)
    }

    pub fn get() -> Option<Saved> {
        if let Some(s) = run("wpctl", &["get-volume", "@DEFAULT_AUDIO_SINK@"]) {
            return parse_wpctl(&s);
        }
        if let Some(s) = run("pactl", &["get-sink-volume", "@DEFAULT_SINK@"]) {
            let muted = run("pactl", &["get-sink-mute", "@DEFAULT_SINK@"]).map(|m| m.contains("yes")).unwrap_or(false);
            return parse_percent(&s).map(|level| Saved { level, muted });
        }
        if let Some(s) = run("amixer", &["sget", "Master"]) {
            return parse_percent(&s).map(|level| Saved { level, muted: s.contains("[off]") });
        }
        None
    }

    pub fn set(level: f32, muted: bool) -> bool {
        let pct = format!("{}%", (level.clamp(0.0, 1.0) * 100.0).round() as u32);
        let lvl = format!("{:.2}", level.clamp(0.0, 1.0));
        if run("wpctl", &["set-volume", "@DEFAULT_AUDIO_SINK@", &lvl]).is_some() {
            return run("wpctl", &["set-mute", "@DEFAULT_AUDIO_SINK@", if muted { "1" } else { "0" }]).is_some();
        }
        if run("pactl", &["set-sink-volume", "@DEFAULT_SINK@", &pct]).is_some() {
            return run("pactl", &["set-sink-mute", "@DEFAULT_SINK@", if muted { "1" } else { "0" }]).is_some();
        }
        run("amixer", &["-q", "sset", "Master", &pct, if muted { "mute" } else { "unmute" }]).is_some()
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use super::Saved;
    use std::process::Command;

    fn osa(script: &str) -> Option<String> {
        let out = Command::new("osascript").args(["-e", script]).output().ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    pub fn backend() -> Option<&'static str> {
        osa("output volume of (get volume settings)").map(|_| "macOS")
    }

    pub fn get() -> Option<Saved> {
        let v = osa("output volume of (get volume settings)")?.parse::<f32>().ok()?;
        let m = osa("output muted of (get volume settings)").map(|s| s == "true").unwrap_or(false);
        Some(Saved { level: v / 100.0, muted: m })
    }

    pub fn set(level: f32, muted: bool) -> bool {
        let v = (level.clamp(0.0, 1.0) * 100.0).round() as u32;
        osa(&format!("set volume output volume {v} {} output muted", if muted { "with" } else { "without" })).is_some()
    }
}

#[cfg(windows)]
mod imp {
    use super::Saved;
    use windows::Win32::{
        Media::Audio::{eConsole, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator, MMDeviceEnumerator},
        System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
    };

    fn endpoint() -> Option<IAudioEndpointVolume> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
            let dev = e.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
            dev.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None).ok()
        }
    }

    pub fn backend() -> Option<&'static str> {
        endpoint().map(|_| "Windows")
    }

    pub fn get() -> Option<Saved> {
        let ep = endpoint()?;
        unsafe {
            let level = ep.GetMasterVolumeLevelScalar().ok()?;
            let muted = ep.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            Some(Saved { level, muted })
        }
    }

    pub fn set(level: f32, muted: bool) -> bool {
        let Some(ep) = endpoint() else { return false };
        unsafe {
            ep.SetMasterVolumeLevelScalar(level.clamp(0.0, 1.0), std::ptr::null()).is_ok()
                && ep.SetMute(muted, std::ptr::null()).is_ok()
        }
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
mod imp {
    use super::Saved;
    pub fn backend() -> Option<&'static str> { None }
    pub fn get() -> Option<Saved> { None }
    pub fn set(_: f32, _: bool) -> bool { false }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::imp::*;
    #[test]
    fn parses_wpctl() {
        let s = parse_wpctl("Volume: 0.40 [MUTED]\n").unwrap();
        assert_eq!(s.level, 0.40);
        assert!(s.muted);
        assert!(!parse_wpctl("Volume: 1.00\n").unwrap().muted);
    }
    #[test]
    fn parses_pactl_and_amixer() {
        assert_eq!(parse_percent("Volume: front-left: 26214 /  40% / -23.87 dB,   front-right: 26214 /  40%"), Some(0.40));
        assert_eq!(parse_percent("  Front Left: Playback 52428 [80%] [-5.00dB] [on]"), Some(0.80));
    }
}
