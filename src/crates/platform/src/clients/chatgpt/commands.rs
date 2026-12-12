//! Commands told to the extension that wait for no answer: bring a
//! conversation's tab forward (`focus`), read it again (`reread`, #356),
//! close the ended ones' tabs (`ended`, #542), or watch one PostPane did not
//! open (`watch`, #598).
use super::{add_watched, agent, now_ms, save_watched, tell_watch, Channel, Ended, CURRENT};
use agent_hud_core::l10n;
use serde_json::json;
use std::sync::Weak;

impl Channel {
    /// Asks the extension whether the words sent as `request` are in
    /// `conversation` (#509): it loads the tab again and reads its prompts,
    /// past `after`, the last prompt known to have gone in before them.
    /// What it found comes as `found`, with `look` said back (#701).
    pub fn find(
        &self,
        conversation: &str,
        request: &str,
        after: Option<&str>,
        look: u32,
    ) -> Result<(), String> {
        if !agent::conversation_id(conversation) {
            return Err(l10n::text("会话 id 不对", "Invalid conversation id"));
        }
        self.shared.post(
            &json!({"type":"find","conversation":conversation,"request":request,"after":after,"look":look}),
        )
    }
    /// Puts a conversation the person named on the watched list (#598),
    /// under `title`, and tells the extension: words may go into it then.
    pub fn watch(&self, conversation: &str, title: &str) -> Result<(), String> {
        if !agent::conversation_id(conversation) {
            return Err(l10n::text("会话 id 不对", "Invalid conversation id"));
        }
        let mut state = self.shared.lock();
        if add_watched(&mut state.watched, conversation, title, true, now_ms()) {
            save_watched(&self.shared.data, &state.watched)?;
        }
        tell_watch(&mut state, &self.shared.data);
        Ok(())
    }
    /// Tells the extension what ended (#542), with the watched list: their
    /// tabs in the relay group are closed. Told again only when it changes.
    pub fn ended(&self, ended: &Ended) {
        let mut state = self.shared.lock();
        // The self-check's own stay whatever the desk says (#544-6).
        let checks = state.ended.checks.clone();
        let ended = Ended {
            checks,
            ..ended.clone()
        };
        if state.ended == ended {
            return;
        }
        state.ended = ended;
        tell_watch(&mut state, &self.shared.data);
    }
    /// Asks the extension to tell the newest reply of a watched conversation
    /// again, once written (#356): a finished turn whose word was lost still
    /// arrives as a turn that completed, marked `reread`. The extension
    /// answers nothing; what it finds comes as any turn does.
    pub fn reread(&self, conversation: &str) -> Result<(), String> {
        if !agent::conversation_id(conversation) {
            return Err(l10n::text("会话 id 不对", "Invalid conversation id"));
        }
        self.shared
            .post(&json!({"type":"reread","conversation":conversation}))
    }
    /// `reread`, of the conversation's page loaded again first (#669): what
    /// it shows then is what ChatGPT has. What it finds comes with `anew`.
    pub fn reread_anew(&self, conversation: &str) -> Result<(), String> {
        if !agent::conversation_id(conversation) {
            return Err(l10n::text("会话 id 不对", "Invalid conversation id"));
        }
        self.shared
            .post(&json!({"type":"reread","conversation":conversation,"anew":true}))
    }
    /// Whether the extension connected knows `reread_anew`.
    pub fn reads_anew(&self) -> bool {
        let state = self.shared.lock();
        super::version::at_least(state.hello["version"].as_str(), "0.2.23")
    }
}

/// Brings a conversation's tab forward through the extension; false when no
/// extension is connected, so the caller opens it in the browser instead.
pub(crate) fn focus(conversation: &str) -> bool {
    if !agent::conversation_id(conversation) {
        return false;
    }
    let shared = CURRENT
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .as_ref()
        .and_then(Weak::upgrade);
    shared.is_some_and(|shared| {
        shared
            .post(&json!({"type":"focus","conversation":conversation}))
            .is_ok()
    })
}
