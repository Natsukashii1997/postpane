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
    /// that still checks in is still waited on, however old it is, unless the
    /// host that asked is gone.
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
                if age(&path, now) > LEFTOVER_LIFETIME && !self.may_wait(&path, &loaded) {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }

    /// Whether `path` is an ask a session in `loaded` may still wait on. One
    /// that cannot be read may be any of theirs; one that names no session is
    /// nobody's.
    fn may_wait(&self, path: &Path, loaded: &HashSet<String>) -> bool {
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            return false;
        }
        let Ok(bytes) = fs::read(path) else {
            return !loaded.is_empty();
        };
        let ask: Value = serde_json::from_slice(&bytes).unwrap_or_default();
        ask["sessionId"].as_str().is_some_and(|session| {
            loaded.contains(session) && !self.host_gone(session, ask["host"].as_u64())
        })
    }

    /// Whether the host that asked something in `session` is gone while
    /// another has the session: nobody takes an answer to it (#767 review
    /// P1-01). The host that checked in last is taken at its word. One that
    /// did not but still runs may have the session too, so its ask stays.
    pub(super) fn host_gone(&self, session: &str, asked: Option<u64>) -> bool {
        let Some(asked) = asked else {
            return false;
        };
        let file = self.directory.join(format!("sessions/{session}.json"));
        let here = fs::read(file)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .and_then(|check_in| check_in["host"].as_u64());
        here.is_some_and(|here| here != asked)
            && i32::try_from(asked).is_ok_and(|pid| !crate::os::process_runs(pid, None))
    }
}
