//! After a restart: completing the starts through `agy` a quit left
//! uncertain, from the streams their `agy` left behind.
use super::*;

/// Streams whose `agy` someone in this process is handling.
static CLAIMED: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());
fn claimed() -> std::sync::MutexGuard<'static, Vec<PathBuf>> {
    CLAIMED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// One holder at a time handles a request's `agy`, named by its stream: its
/// start, from before `agy` runs until its follower ends, or a recovery while
/// it reads the stream and saves what it found. Starts are set up again when a
/// setting changes, so a recovery may run beside a start. Released when
/// dropped, a panic's unwinding included.
pub(super) struct Claim(PathBuf);
impl Claim {
    pub(super) fn take(stream: &Path) -> Option<Self> {
        let mut claimed = claimed();
        if claimed.iter().any(|held| held == stream) {
            return None;
        }
        claimed.push(stream.into());
        Some(Self(stream.into()))
    }
}
impl Drop for Claim {
    fn drop(&mut self) {
        claimed().retain(|held| held != &self.0);
    }
}

/// The outcome a start's receipt already stands on, `None` while uncertain
/// or unknown: rejected, or started with a conversation.
pub(super) fn known_outcome(saved: &Value) -> Option<StartReceipt> {
    let known = match saved["state"].as_str() {
        Some("rejected") => true,
        Some("started") => saved["sessionId"].as_str().is_some_and(valid_uuid),
        _ => false,
    };
    known
        .then(|| serde_json::from_value(saved.clone()).ok())
        .flatten()
}

impl SessionStarts {
    /// After a restart, nothing follows the starts a quit left uncertain: a
    /// stream that has since named its conversation completes its start, and
    /// streams of settled starts are removed. Others stay whole, whatever their
    /// age: an `agy` may still write to one, and a stream may be all that says
    /// an earlier try made a conversation, so while it exists the same request
    /// starts no other. A stream that asked to sign in stays uncertain, saying so: the `agy` that printed it may still run, and
    /// nothing here can stop it or see it end.
    pub(in crate::delivery::starts) fn recover_agy_starts(&self) {
        for entry in fs::read_dir(self.agy_logs())
            .into_iter()
            .flatten()
            .flatten()
        {
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("ndjson") {
                continue;
            }
            let Some(request_id) = path
                .file_stem()
                .and_then(|stem| stem.to_str())
                .filter(|id| valid_uuid(id))
            else {
                continue;
            };
            // Held until this stream is handled: a start or follower
            // handling it now is left to finish.
            let Some(_claim) = Claim::take(&path) else {
                continue;
            };
            let key = super::start::receipt_path(&self.receipts, Provider::Antigravity, request_id);
            let saved = &read_json(&key)["receipt"];
            if saved["requestId"] != request_id
                || saved["provider"] != serde_json::json!(Provider::Antigravity)
            {
                continue;
            }
            // Only a known outcome lets its stream go; anything else keeps it.
            if known_outcome(saved).is_some() {
                let _ = fs::remove_file(&path);
                continue;
            }
            if saved["state"] != "uncertain" {
                agent_hud_core::note!(
                    "An Antigravity start receipt has no known outcome; its agy stream is kept"
                );
                continue;
            }
            match heard(&fs::read_to_string(&path).unwrap_or_default()) {
                Heard::Started(id) => {
                    let _ = record(&self.receipts, &path, request_id, Settled::Named(id));
                }
                Heard::NeedsLogin => {
                    let reason = "agy asked to sign in before Agent HUD quit; whether it made a \
                                  conversation cannot be confirmed";
                    let _ =
                        super::start::settle(&self.receipts, unsettled(request_id, reason.into()));
                }
                Heard::Nothing | Heard::Failed(_) => {}
            }
        }
    }
}
