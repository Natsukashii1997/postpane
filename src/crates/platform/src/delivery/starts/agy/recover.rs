//! After a restart: completing the starts through `agy` a quit left
//! uncertain, from the streams their `agy` left behind.
use super::*;

/// Requests whose `agy` this process still follows: a recovery run while it
/// does (starts are set up again when a setting changes) leaves their streams
/// to the follower.
static FOLLOWING: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
pub(super) fn following() -> std::sync::MutexGuard<'static, Vec<String>> {
    FOLLOWING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl SessionStarts {
    /// After a restart, nothing follows the starts a quit left uncertain: a
    /// stream that has since named its conversation completes its start, and
    /// streams of settled starts are removed. Others stay until `agy` names
    /// one or `KEPT_FOR` passes. A stream that asked to sign in stays
    /// uncertain, saying so: the `agy` that printed it may still run, and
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
            if following().iter().any(|id| id == request_id) {
                continue;
            }
            let key = super::start::receipt_path(&self.receipts, Provider::Antigravity, request_id);
            let saved = &read_json(&key)["receipt"];
            if saved["requestId"] != request_id
                || saved["provider"] != serde_json::json!(Provider::Antigravity)
            {
                continue;
            }
            // Only a known outcome lets its stream go; anything else keeps it.
            match saved["state"].as_str() {
                Some("uncertain") => {}
                Some("rejected") => {
                    let _ = fs::remove_file(&path);
                    continue;
                }
                Some("started") if saved["sessionId"].as_str().is_some_and(valid_uuid) => {
                    let _ = fs::remove_file(&path);
                    continue;
                }
                _ => {
                    agent_hud_core::note!(
                        "An Antigravity start receipt has no known outcome; its agy stream is kept"
                    );
                    continue;
                }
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
