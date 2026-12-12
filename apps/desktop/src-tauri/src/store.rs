//! Small JSON files in the app's data folder: settings, the plan, fired keys and the active ring,
//! so a restart (or a crash, or a kill in hard mode) picks up exactly where it was.
use serde::{de::DeserializeOwned, Serialize};
use std::{fs, path::PathBuf};

#[derive(Clone)]
pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        let _ = fs::create_dir_all(dir.join("sounds"));
        Self { dir }
    }
    pub fn dir(&self) -> &PathBuf {
        &self.dir
    }
    pub fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }
    pub fn load<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        fs::read(self.path(name)).ok().and_then(|b| serde_json::from_slice(&b).ok())
    }
    /// Write to a temp file then rename, so a power cut never leaves half a file.
    pub fn save<T: Serialize>(&self, name: &str, v: &T) {
        let tmp = self.path(&format!("{name}.tmp"));
        if let Ok(b) = serde_json::to_vec(v) {
            if fs::write(&tmp, b).is_ok() {
                let _ = fs::rename(&tmp, self.path(name));
            }
        }
    }
    pub fn remove(&self, name: &str) {
        let _ = fs::remove_file(self.path(name));
    }
}
