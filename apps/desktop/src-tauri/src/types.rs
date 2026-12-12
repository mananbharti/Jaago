use serde::{Deserialize, Serialize};

/// One ring the web layer planned, at an absolute time. Native code never does time-zone maths.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeRing {
    pub key: String,
    pub alarm_id: Option<String>,
    pub event_id: Option<String>,
    pub at: i64,
    pub title: String,
    pub sound: String,
    pub volume: f32,
    pub ramp_seconds: u32,
    pub override_system_volume: bool,
    pub vibrate: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopSettings {
    pub hard_mode: bool,
    pub keep_awake: bool,
    pub wake_from_sleep: bool,
    pub autostart: bool,
    pub ignore_lid: bool,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self { hard_mode: false, keep_awake: true, wake_from_sleep: false, autostart: true, ignore_lid: false }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct SystemCheck {
    pub id: String,
    pub title: String,
    pub ok: bool,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<String>,
}

impl SystemCheck {
    pub fn new(id: &str, title: &str, ok: bool, detail: impl Into<String>, fix: Option<&str>) -> Self {
        Self { id: id.into(), title: title.into(), ok, detail: detail.into(), fix: fix.map(String::from) }
    }
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}
