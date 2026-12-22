//! Clearing out what sessions, calls and stopped hosts left in the channel.
use super::{age, DeepSeekChannel, CALL_LIFETIME};
use serde_json::Value;
use std::{
    collections::HashSet,
    fs,
    path::Path,
    time::{Duration, SystemTime},
};

/// Answers and asks a stopped host left behind go after a day.
const LEFTOVER_LIFETIME: Duration = Duration::from_secs(86_400);

impl DeepSeekChannel {
    /// Removes old check-ins and words, notes of calls that ended long ago,
    /// and asks and answers a stopped host left behind. An ask of a session
    /// that still checks in is still waited on, however old it is.
    pub fn sweep(&self, now: SystemTime) {
        self.prompts.sweep(now);
        if let Ok(hosts) = fs::read_dir(self.directory.join("calls")) {
            for host in hosts.flatten() {
                if let Ok(notes) = fs::read_dir(host.path()) {
                    for note in notes.flatten() {
                        if age(&note.path(), now) > CALL_LIFETIME {
                            let _ = fs::remove_file(note.path());
                        }
                    }
                }
                let _ = fs::remove_dir(host.path());
            }
        }
        if let Ok(files) = fs::read_dir(self.directory.join("asks")) {
            let loaded = self.loaded(now);
            for file in files.flatten() {
                let path = file.path();
                if age(&path, now) > LEFTOVER_LIFETIME && !may_wait(&path, &loaded) {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }
}

/// Whether `path` is an ask a session in `loaded` may still wait on. One that
/// cannot be read now may be; one that names no session is not.
fn may_wait(path: &Path, loaded: &HashSet<String>) -> bool {
    if path.extension().and_then(|e| e.to_str()) != Some("json") {
        return false;
    }
    let Ok(bytes) = fs::read(path) else {
        return true;
    };
    serde_json::from_slice::<Value>(&bytes)
        .ok()
        .and_then(|ask| ask["sessionId"].as_str().map(|id| loaded.contains(id)))
        .unwrap_or(false)
}
