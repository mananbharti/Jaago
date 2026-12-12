//! The ringing sound. Runs on its own thread so the UI can never block it, loops the sound,
//! ramps the volume up (square law, so it feels even) and can be muted during a mission.
use rodio::{Decoder, OutputStream, Sink, Source};
use std::{
    io::Cursor,
    path::PathBuf,
    sync::mpsc::{channel, Receiver, Sender},
    thread,
    time::{Duration, Instant},
};

macro_rules! sound {
    ($n:literal) => {
        ($n, include_bytes!(concat!("../../../../packages/web/public/sounds/", $n, ".mp3")) as &[u8])
    };
}

/// Built-in sounds are compiled in, so the alarm works even if files are deleted.
const BUILT_IN: &[(&str, &[u8])] = &[
    sound!("klaxon"), sound!("nuclear"), sound!("buzzer"), sound!("digital"), sound!("siren"),
    sound!("bell"), sound!("chirp"), sound!("marimba"), sound!("chime"), sound!("sunrise"),
];

pub enum Cmd {
    Play { sound: String, volume: f32, ramp_seconds: u32 },
    Quiet(bool),
    Stop,
}

#[derive(Clone)]
pub struct Audio {
    tx: Sender<Cmd>,
}

impl Audio {
    pub fn start(custom_dir: PathBuf) -> Self {
        let (tx, rx) = channel();
        thread::Builder::new().name("jaago-audio".into()).spawn(move || audio_thread(rx, custom_dir)).expect("audio thread");
        Self { tx }
    }
    pub fn send(&self, c: Cmd) {
        let _ = self.tx.send(c);
    }
}

fn bytes_for(sound: &str, custom_dir: &PathBuf) -> Vec<u8> {
    if let Some(id) = sound.strip_prefix("custom:") {
        let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        if let Ok(b) = std::fs::read(custom_dir.join(&safe)) {
            if Decoder::new(Cursor::new(b.clone())).is_ok() {
                return b;
            }
        }
    }
    BUILT_IN.iter().find(|(n, _)| *n == sound).unwrap_or(&BUILT_IN[0]).1.to_vec()
}

struct Playing {
    sink: Sink,
    target: f32,
    ramp: Duration,
    started: Instant,
    quiet: bool,
}

fn level(p: &Playing) -> f32 {
    if p.quiet {
        return 0.0;
    }
    let f = if p.ramp.is_zero() { 1.0 } else { (p.started.elapsed().as_secs_f32() / p.ramp.as_secs_f32()).min(1.0) };
    let v = p.target * (0.2 + 0.8 * f);
    v * v // perceived loudness is roughly the square of the amplitude
}

fn audio_thread(rx: Receiver<Cmd>, custom_dir: PathBuf) {
    // The output device is opened lazily and reopened if it disappears (headphones unplugged).
    let mut out: Option<(OutputStream, rodio::OutputStreamHandle)> = None;
    let mut playing: Option<Playing> = None;
    loop {
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(Cmd::Play { sound, volume, ramp_seconds }) => {
                playing = None;
                if out.is_none() {
                    out = OutputStream::try_default().ok();
                }
                if let Some((_, h)) = &out {
                    if let Ok(sink) = Sink::try_new(h) {
                        if let Ok(src) = Decoder::new(Cursor::new(bytes_for(&sound, &custom_dir))) {
                            sink.append(src.repeat_infinite());
                            let p = Playing { sink, target: volume.clamp(0.05, 1.0), ramp: Duration::from_secs(ramp_seconds as u64), started: Instant::now(), quiet: false };
                            p.sink.set_volume(level(&p));
                            playing = Some(p);
                        }
                    }
                }
                if playing.is_none() {
                    log::warn!("could not open an audio device; will retry");
                    out = None;
                }
            }
            Ok(Cmd::Quiet(q)) => {
                if let Some(p) = playing.as_mut() {
                    if p.quiet && !q {
                        p.started = Instant::now(); // sound comes back gently, then climbs again
                    }
                    p.quiet = q;
                    p.sink.set_volume(level(p));
                }
            }
            Ok(Cmd::Stop) => playing = None,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                if let Some(p) = playing.as_ref() {
                    p.sink.set_volume(level(p));
                    if p.sink.empty() {
                        // Device went away: reopen and carry on.
                        out = OutputStream::try_default().ok();
                    }
                }
            }
            Err(_) => return,
        }
    }
}

/// True if an output device can be opened right now (used by the system checks).
pub fn device_ok() -> bool {
    OutputStream::try_default().is_ok()
}
