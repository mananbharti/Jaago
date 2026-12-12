//! The alarm engine: holds the plan the app handed us, fires rings on time even with the window
//! closed, owns the single "now ringing" slot, and keeps the laptop awake for what's coming.
use crate::{
    audio::{Audio, Cmd},
    power::{KeepAwake, WakeTimer},
    store::Store,
    types::{now_ms, DesktopSettings, NativeRing},
    volume,
    watchdog::Guard,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

/// A ring fires up to this late (laptop was asleep, app was starting). Older ones count as missed.
pub const LATE_MS: i64 = 10 * 60_000;
/// Keep the laptop awake when the next alarm is this close.
pub const AWAKE_WINDOW_MS: i64 = 12 * 3600_000;
/// The app stops a ring after 30 minutes; this is the native safety net just after that.
pub const MAX_RING_MS: i64 = 35 * 60_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Active {
    pub ring: NativeRing,
    pub quiet: bool,
    pub started_at: i64,
    pub saved_volume: Option<(f32, bool)>,
}

#[derive(Default)]
pub struct Inner {
    pub settings: DesktopSettings,
    pub plan: Vec<NativeRing>,
    pub fired: HashMap<String, i64>,
    pub active: Option<Active>,
    pub queue: Vec<NativeRing>,
    pub guard: Option<Guard>,
    pub wake_ok: Option<bool>,
    pub keep_awake_on: bool,
}

#[derive(Clone)]
pub struct Engine {
    pub inner: Arc<Mutex<Inner>>,
    pub audio: Audio,
    pub store: Store,
}

// ---------- pure helpers (unit tested) ----------

/// Entries that should fire now: not fired yet, due, and not more than LATE_MS late.
pub fn pick_due(plan: &[NativeRing], fired: &HashMap<String, i64>, now: i64) -> (Vec<NativeRing>, Vec<String>) {
    let mut due = Vec::new();
    let mut missed = Vec::new();
    for r in plan {
        if fired.contains_key(&r.key) || r.at > now {
            continue;
        }
        if now - r.at <= LATE_MS {
            due.push(r.clone());
        } else {
            missed.push(r.key.clone());
        }
    }
    due.sort_by_key(|r| r.at);
    (due, missed)
}

/// Does stopping `key` end the active ring? The app stops snoozes and checks by their prefixed key.
pub fn stops(active_key: &str, key: &str) -> bool {
    key == active_key || key.strip_prefix("snooze:") == Some(active_key)
}

/// Fired keys only need remembering while they could still be in a plan.
pub fn prune(fired: &mut HashMap<String, i64>, now: i64) {
    fired.retain(|_, at| now - *at < 2 * 86_400_000);
}

pub fn next_at(plan: &[NativeRing], fired: &HashMap<String, i64>, now: i64) -> Option<i64> {
    plan.iter().filter(|r| !fired.contains_key(&r.key) && r.at > now).map(|r| r.at).min()
}

// ---------- the engine ----------

impl Engine {
    pub fn new(store: Store) -> Self {
        let mut inner = Inner {
            settings: store.load("settings.json").unwrap_or_default(),
            plan: store.load("plan.json").unwrap_or_default(),
            fired: store.load("fired.json").unwrap_or_default(),
            ..Default::default()
        };
        prune(&mut inner.fired, now_ms());
        let audio = Audio::start(store.path("sounds"));
        Self { inner: Arc::new(Mutex::new(inner)), audio, store }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn settings(&self) -> DesktopSettings {
        self.lock().settings.clone()
    }

    pub fn save_settings(&self, s: DesktopSettings) {
        self.store.save("settings.json", &s);
        self.lock().settings = s;
    }

    pub fn active(&self) -> Option<NativeRing> {
        self.lock().active.as_ref().map(|a| a.ring.clone())
    }

    pub fn ringing_hard(&self) -> bool {
        let g = self.lock();
        g.active.is_some() && g.settings.hard_mode
    }

    pub fn set_plan(&self, plan: Vec<NativeRing>) {
        let mut g = self.lock();
        let now = now_ms();
        // Anything the app re-plans that already went off stays fired; new keys are fresh.
        g.plan = plan.into_iter().filter(|r| r.at > now - LATE_MS).collect();
        self.store.save("plan.json", &g.plan);
    }

    /// The app (JS) started a ring itself: a friend's wake, a wake check, a restored ring.
    pub fn ring_start(&self, app: &AppHandle, ring: NativeRing) {
        let mut g = self.lock();
        g.fired.insert(ring.key.clone(), ring.at);
        match &g.active {
            Some(a) if a.ring.key == ring.key => {}
            Some(a) => {
                // Something is already ringing natively; the app will learn about it and queue it.
                let current = a.ring.clone();
                if !g.queue.iter().any(|q| q.key == ring.key) {
                    g.queue.push(ring);
                }
                drop(g);
                let _ = app.emit("ring", &current);
            }
            None => self.begin(app, &mut g, ring, None),
        }
    }

    pub fn ring_quiet(&self, quiet: bool) {
        let mut g = self.lock();
        if let Some(a) = g.active.as_mut() {
            a.quiet = quiet;
            let snapshot = a.clone();
            self.store.save("ring.json", &snapshot);
            self.audio.send(Cmd::Quiet(quiet));
            if !quiet && snapshot.ring.override_system_volume {
                volume::force_max();
            }
        }
    }

    pub fn ring_stop(&self, app: &AppHandle, key: &str) {
        let mut g = self.lock();
        let matches = g.active.as_ref().map(|a| stops(&a.ring.key, key)).unwrap_or(false);
        if !matches {
            g.queue.retain(|q| q.key != key);
            // The app may have lost track of what's ringing; tell it again.
            if let (Some(a), false) = (g.active.as_ref(), key.starts_with("snooze:")) {
                let r = a.ring.clone();
                drop(g);
                let _ = app.emit("ring", &r);
            }
            return;
        }
        self.end(app, &mut g);
        if !g.queue.is_empty() {
            let next = g.queue.remove(0);
            self.begin(app, &mut g, next.clone(), None);
            drop(g);
            let _ = app.emit("ring", &next);
        }
    }

    fn begin(&self, app: &AppHandle, g: &mut Inner, ring: NativeRing, restored: Option<Active>) {
        let now = now_ms();
        let saved = match &restored {
            Some(a) => a.saved_volume,
            None if ring.override_system_volume => volume::get().map(|s| (s.level, s.muted)),
            None => None,
        };
        if ring.override_system_volume {
            volume::force_max();
        }
        let a = Active {
            ring: ring.clone(),
            quiet: restored.as_ref().map(|r| r.quiet).unwrap_or(false),
            started_at: restored.as_ref().map(|r| r.started_at).unwrap_or(now),
            saved_volume: saved,
        };
        self.store.save("ring.json", &a);
        self.audio.send(Cmd::Play { sound: ring.sound.clone(), volume: ring.volume, ramp_seconds: ring.ramp_seconds });
        if a.quiet {
            self.audio.send(Cmd::Quiet(true));
        }
        g.active = Some(a);
        crate::window::present(app, g.settings.hard_mode);
    }

    fn end(&self, app: &AppHandle, g: &mut Inner) {
        if let Some(a) = g.active.take() {
            self.audio.send(Cmd::Stop);
            if let Some((level, muted)) = a.saved_volume {
                volume::restore(volume::Saved { level, muted });
            }
        }
        self.store.remove("ring.json");
        crate::window::release(app);
    }

    /// After a crash, a kill in hard mode, or a reboot: bring back a ring that was still going.
    pub fn restore(&self, app: &AppHandle) -> bool {
        let Some(a) = self.store.load::<Active>("ring.json") else { return false };
        let mut g = self.lock();
        if now_ms() - a.started_at > MAX_RING_MS {
            if let Some((level, muted)) = a.saved_volume {
                volume::restore(volume::Saved { level, muted });
            }
            self.store.remove("ring.json");
            return false;
        }
        g.fired.insert(a.ring.key.clone(), a.ring.at);
        let ring = a.ring.clone();
        self.begin(app, &mut g, ring, Some(a));
        true
    }

    fn fire(&self, app: &AppHandle, r: NativeRing) {
        let mut g = self.lock();
        if let Some(rest) = r.key.strip_prefix("snooze:") {
            // Snooze is over: sound comes back even if the window's timers are asleep.
            if g.active.as_ref().map(|a| a.ring.key == rest).unwrap_or(false) {
                drop(g);
                self.ring_quiet(false);
                crate::window::present(app, self.settings().hard_mode);
                let _ = app.emit("ring", &r);
            }
            return;
        }
        if g.active.is_some() {
            if !g.queue.iter().any(|q| q.key == r.key) {
                g.queue.push(r.clone());
            }
        } else {
            self.begin(app, &mut g, r.clone(), None);
        }
        drop(g);
        let _ = app.emit("ring", &r);
    }

    /// Runs forever on its own thread.
    pub fn run_scheduler(self, app: AppHandle) {
        std::thread::Builder::new()
            .name("jaago-scheduler".into())
            .spawn(move || {
                let mut awake = KeepAwake::new();
                let mut wake = WakeTimer::new();
                let mut tick: u64 = 0;
                loop {
                    let now = now_ms();
                    let (due, missed) = {
                        let g = self.lock();
                        pick_due(&g.plan, &g.fired, now)
                    };
                    if !due.is_empty() || !missed.is_empty() {
                        let mut g = self.lock();
                        for k in &missed {
                            log::info!("missed {k}");
                            g.fired.insert(k.clone(), now);
                        }
                        for r in &due {
                            g.fired.insert(r.key.clone(), r.at);
                        }
                        prune(&mut g.fired, now);
                        self.store.save("fired.json", &g.fired);
                    }
                    for r in due {
                        self.fire(&app, r);
                    }

                    if tick % 4 == 0 {
                        self.housekeeping(&app, now, tick, &mut awake, &mut wake);
                    }
                    tick = tick.wrapping_add(1);
                    std::thread::sleep(Duration::from_millis(250));
                }
            })
            .expect("scheduler thread");
    }

    fn housekeeping(&self, app: &AppHandle, now: i64, tick: u64, awake: &mut KeepAwake, wake: &mut WakeTimer) {
        let mut g = self.lock();
        // Native safety stop, in case the app's own 30-minute stop never came.
        if g.active.as_ref().map(|a| now - a.started_at > MAX_RING_MS).unwrap_or(false) {
            self.end(app, &mut g);
        }
        let next = next_at(&g.plan, &g.fired, now);
        let ringing = g.active.is_some();
        let soon = next.map(|t| t - now < AWAKE_WINDOW_MS).unwrap_or(false);
        awake.want(g.settings.keep_awake && (ringing || soon), g.settings.ignore_lid, ringing);
        g.keep_awake_on = awake.active();
        if g.settings.wake_from_sleep {
            let ok = wake.arm(next.filter(|t| *t - crate::power::LEAD_MS > now));
            g.wake_ok = Some(ok);
        } else {
            wake.arm(None);
            g.wake_ok = None;
        }
        // While it rings, someone turning the volume down gets it turned back up (every 5 s).
        if tick % 20 == 0 {
            if let Some(a) = &g.active {
                if a.ring.override_system_volume && !a.quiet {
                    volume::force_max();
                }
            }
        }
        // Hard mode keeps a guard process alive; it relaunches the app if it is killed mid-ring.
        if g.settings.hard_mode {
            let alive = g.guard.as_mut().map(|x| x.alive()).unwrap_or(false);
            if !alive {
                g.guard = Guard::start(self.store.dir());
            }
        } else if let Some(x) = g.guard.take() {
            x.stop();
        }
    }

    /// A clean quit: stop the guard so it doesn't bring us back.
    pub fn shutdown(&self) {
        if let Some(x) = self.lock().guard.take() {
            x.stop();
        }
    }

    pub fn status(&self) -> (Option<bool>, bool) {
        let g = self.lock();
        (g.wake_ok, g.keep_awake_on)
    }

    pub fn store_sound(&self, id: &str, data: &[u8]) -> Result<(), String> {
        let safe: String = id.strip_prefix("custom:").unwrap_or(id).chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        if safe.is_empty() || data.len() > 15 * 1024 * 1024 {
            return Err("That sound file can't be used (empty name or over 15 MB).".into());
        }
        std::fs::write(self.store.path("sounds").join(safe), data).map_err(|e| e.to_string())
    }

    pub fn app_data(app: &AppHandle) -> std::path::PathBuf {
        app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("jaago"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(key: &str, at: i64) -> NativeRing {
        NativeRing { key: key.into(), alarm_id: None, event_id: None, at, title: "t".into(), sound: "klaxon".into(), volume: 1.0, ramp_seconds: 0, override_system_volume: false, vibrate: false }
    }

    #[test]
    fn fires_due_once_and_skips_stale() {
        let now = 1_000_000_000;
        let plan = vec![r("a", now - 1000), r("b", now + 1000), r("c", now - LATE_MS - 1), r("d", now - 5000)];
        let mut fired = HashMap::new();
        let (due, missed) = pick_due(&plan, &fired, now);
        assert_eq!(due.iter().map(|x| x.key.as_str()).collect::<Vec<_>>(), vec!["d", "a"]);
        assert_eq!(missed, vec!["c".to_string()]);
        fired.insert("a".into(), now);
        fired.insert("d".into(), now);
        fired.insert("c".into(), now);
        assert!(pick_due(&plan, &fired, now).0.is_empty());
        assert_eq!(next_at(&plan, &fired, now), Some(now + 1000));
    }

    #[test]
    fn stop_keys() {
        assert!(stops("al@1", "al@1"));
        assert!(stops("al@1", "snooze:al@1"));
        assert!(stops("check:al@1", "check:al@1"));
        assert!(!stops("al@1", "al@2"));
        assert!(!stops("al@1", "check:al@1"));
    }

    #[test]
    fn prunes_old() {
        let mut f = HashMap::from([("old".to_string(), 0), ("new".to_string(), 3 * 86_400_000)]);
        prune(&mut f, 3 * 86_400_000 + 1);
        assert!(f.contains_key("new") && !f.contains_key("old"));
    }
}
