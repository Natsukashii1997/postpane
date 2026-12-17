//! Local timings only (#754). A sendProgress frame never answers a command,
//! updates a handoff, or authorizes a retry. A bounded writer keeps even a
//! stalled disk out of the path of real receipts.
use super::{folder, now_ms};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    fs,
    io::{self, Write},
    path::Path,
    sync::mpsc::{self, SyncSender},
};

const RECENT: usize = 256;
const DAY: i64 = 86_400_000;
const BYTES: u64 = 1024 * 1024;
const PHASES: &[&str] = &[
    "opening",
    "ready",
    "submitting",
    "writing",
    "clicking",
    "retrying",
    "confirming",
    "confirmed",
    "unsent",
    "uncertain",
    "late",
    "disconnected",
    "slow",
    "checking",
    "recovered",
];
const WEB: &[&str] = &["web-writing", "web-done", "web-received"];

#[derive(Default)]
pub(super) struct Progress {
    recent: VecDeque<Request>,
    writer: Option<SyncSender<Value>>,
}

struct Request {
    // Retained in this process only. Neither the request id nor a hash of
    // it goes into the file, even for rejected extension frames.
    id: String,
    kind: &'static str,
    serial: i64,
    started: i64,
}

impl Progress {
    pub fn posted(&mut self, data: &Path, id: &str, command: &Value) {
        let kind = match command["type"].as_str() {
            Some("open") => "open",
            Some("send") => "send",
            _ => return,
        };
        if id.is_empty() || id.len() > 256 {
            return;
        }
        if self.writer.is_none() {
            self.writer = writer(data);
        }
        let now = now_ms();
        let serial = self.recent.back().map_or(now, |r| now.max(r.serial + 1));
        if self.recent.len() == RECENT {
            self.recent.pop_front();
        }
        self.recent.push_back(Request {
            id: id.into(),
            kind,
            serial,
            started: now,
        });
        self.host(id, "host-posted", now);
    }

    fn find(&self, id: &str, at: i64) -> Option<&Request> {
        self.recent
            .iter()
            .rev()
            .find(|r| r.id == id && r.started >= at - DAY)
    }

    pub fn host(&self, id: &str, phase: &'static str, at: i64) {
        if let Some(request) = self.find(id, at) {
            let ms = (at - request.started).max(0);
            self.enqueue(request, at, phase, ms, None);
        }
    }

    pub fn stage(&self, message: &Value) {
        let now = now_ms();
        let Some(request) = message["requestId"]
            .as_str()
            .and_then(|id| self.find(id, now))
        else {
            return;
        };
        if message["kind"] != request.kind {
            return;
        }
        let Some(ms) = message["elapsedMs"]
            .as_i64()
            .filter(|n| (0..=DAY).contains(n))
        else {
            return;
        };
        let Some(phase) = message["phase"].as_str() else {
            return;
        };
        let fields = message.as_object().map(|m| m.len());
        let observed = if fields == Some(5) && PHASES.contains(&phase) {
            None
        } else if fields == Some(6) && WEB.contains(&phase) {
            let Some(t) = message["observedAt"]
                .as_i64()
                .filter(|t| (now - DAY..=now).contains(t))
            else {
                return;
            };
            Some(t)
        } else {
            return;
        };
        self.enqueue(request, now, phase, ms, observed);
    }

    fn enqueue(&self, request: &Request, at: i64, phase: &str, ms: i64, observed: Option<i64>) {
        if let Some(writer) = &self.writer {
            let mut line = json!({
                "at": at, "serial": request.serial, "kind": request.kind,
                "phase": phase, "elapsedMs": ms,
            });
            if let Some(t) = observed {
                line["observedAt"] = json!(t);
            }
            // Best effort. Under pressure lose a diagnostic, never a receipt.
            let _ = writer.try_send(line);
        }
    }
}

// One writer for this channel, and only after the first posted command.
// A channel closing drops its sender, so this worker drains and exits.
fn writer(data: &Path) -> Option<SyncSender<Value>> {
    let dir = folder(data);
    let (tx, rx) = mpsc::sync_channel(256);
    std::thread::Builder::new()
        .name("send-progress".into())
        .spawn(move || {
            let mut failing = false;
            for line in rx {
                let failed = append(&dir, &line).is_err();
                if failed && !failing {
                    agent_hud_core::note!("Could not save ChatGPT send timings");
                }
                failing = failed;
            }
        })
        .ok()?;
    Some(tx)
}

fn size(path: &Path) -> io::Result<u64> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() && crate::os::owner_only(path, &meta) => Ok(meta.len()),
        Ok(_) => Err(io::ErrorKind::PermissionDenied.into()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(0),
        Err(error) => Err(error),
    }
}

fn append(dir: &Path, line: &Value) -> io::Result<()> {
    crate::os::private_directory(dir).map_err(io::Error::other)?;
    let current = dir.join("send-progress.jsonl");
    let mut bytes = serde_json::to_vec(line)?;
    bytes.push(b'\n');
    if size(&current)? > BYTES - bytes.len() as u64 {
        let previous = dir.join("send-progress.previous.jsonl");
        size(&previous)?;
        fs::rename(&current, previous)?;
    }
    crate::os::private_append(&current)?.write_all(&bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_754_a_backed_up_writer_does_not_wait_or_keep_unbounded_request_ids() {
        let (sender, stalled) = mpsc::sync_channel(1);
        let mut progress = Progress {
            writer: Some(sender),
            ..Progress::default()
        };
        let temp = tempfile::tempdir().unwrap();
        let post = json!({"type":"open"});
        for index in 0..=RECENT {
            progress.posted(temp.path(), &index.to_string(), &post);
        }
        assert_eq!(progress.recent.len(), RECENT);
        assert!(progress.find("0", now_ms()).is_none());
        assert!(progress.find("1", now_ms() + DAY + 1).is_none());
        assert_eq!(stalled.try_recv().unwrap()["phase"], "host-posted");
        progress.host("1", "host-disconnected", now_ms());
        assert_eq!(stalled.try_recv().unwrap()["phase"], "host-disconnected");
    }

    #[cfg(unix)]
    #[test]
    fn recovery_754_does_not_append_to_a_file_other_users_can_read() {
        use std::os::unix::fs::PermissionsExt;
        let temp = tempfile::tempdir().unwrap();
        let dir = folder(temp.path());
        crate::os::private_directory(&dir).unwrap();
        let path = dir.join("send-progress.jsonl");
        fs::write(&path, "unchanged").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(append(&dir, &json!({"phase":"opening"})).is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "unchanged");
    }
}
