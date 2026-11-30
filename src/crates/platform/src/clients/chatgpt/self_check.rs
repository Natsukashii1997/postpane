//! What the daily self-check asks of the extension (#544-6): the page check
//! and a copy of the page's structure from the tab showing its conversation,
//! and, once done, the conversation off the watched list with its tab closed
//! as an ended handoff's is.
use super::{agent, now_ms, save_watched, tell_watch, Channel, Unasked};
use agent_hud_core::l10n;
use serde_json::{json, Value};
use std::time::Duration;

/// How long the tab has to answer: the extension gives its page 10 s.
const SNAPSHOT_TIME: Duration = Duration::from_secs(20);
/// The self-check's conversations kept to close, newest last.
const CHECKS_KEPT: usize = 7;

impl Channel {
    /// What of the page PostPane cannot find (`missing`), whether the tab was
    /// hidden, and its structure with every word replaced (`html`).
    pub fn snapshot(&self, conversation: &str) -> Result<Value, String> {
        if !agent::conversation_id(conversation) {
            return Err(l10n::text("会话 id 不对", "Invalid conversation id"));
        }
        let id = format!("check-{}", now_ms());
        let message = json!({"type":"snapshot","conversation":conversation});
        self.shared
            .ask_as(id, message, SNAPSHOT_TIME)
            .map_err(|unasked| match unasked {
                Unasked::Refused(reply) => {
                    reply["error"].as_str().unwrap_or("unanswered").to_owned()
                }
                Unasked::Unposted(text) | Unasked::Silent(text) => text,
            })
    }
    /// Done with `conversation`: off the watched list, and its tab closed as
    /// an ended handoff's is.
    pub fn checked(&self, conversation: &str) -> Result<(), String> {
        let mut state = self.shared.lock();
        let before = state.watched.len();
        state.watched.retain(|entry| entry.id != conversation);
        if state.watched.len() != before {
            save_watched(&self.shared.data, &state.watched)?;
        }
        let checks = &mut state.ended.checks;
        checks.retain(|id| id != conversation);
        checks.push(conversation.to_owned());
        let extra = checks.len().saturating_sub(CHECKS_KEPT);
        checks.drain(..extra);
        tell_watch(&mut state, &self.shared.data);
        Ok(())
    }
}
