//! Its sender is told what became of a held message once Agent HUD tried
//! it (#721 review P2-07, Open 3ebada3d `held/told.rs`): sent in, perhaps
//! sent in (not confirmed), or refused. The notice is no pass of its own:
//! it stays in the held message's chain at the pass that chain has got to
//! by then, never lower, so a sender that answers it counts on from there
//! (#721 review round 2) and the user's word still starts the count again.
//! It always carries Agent HUD's label, so nothing reads it as the user's
//! own words. A sender that cannot take a message now is told once it can,
//! within a day; the notices wait in memory only.
use super::*;

/// What became of a held message once it was tried.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Outcome {
    Sent,
    Unsure,
    Failed,
}

/// A notice still to be told.
#[derive(Clone)]
pub(crate) struct Notice {
    pub message: Message,
    pub outcome: Outcome,
    pub at_ms: i64,
}

impl Messaging {
    /// Tells `message`'s sender what became of it, now or once it can take
    /// a message.
    pub(crate) fn tell(&mut self, message: Message, outcome: Outcome, host: &Host<'_>, now: i64) {
        let notice = Notice {
            message,
            outcome,
            at_ms: now,
        };
        if !self.told_now(&notice, host, now) {
            self.told.push(notice);
        }
    }

    /// Tells what waits, as senders come back; a notice a day old is let go.
    pub(crate) fn tell_waiting(&mut self, host: &Host<'_>, now: i64) {
        let waiting = std::mem::take(&mut self.told);
        for notice in waiting {
            if now - notice.at_ms < held::REJOIN_MS && !self.told_now(&notice, host, now) {
                self.told.push(notice);
            }
        }
    }

    /// Sends `notice` if its sender takes a message now: true once handed
    /// to the client, refused or not, so it is never sent twice.
    fn told_now(&mut self, notice: &Notice, host: &Host<'_>, now: i64) -> bool {
        let message = &notice.message;
        let zh = language(host.snapshot);
        // Under the settings of this very moment: turned off, it is let go.
        let settings = host
            .settings
            .and_then(|now| now())
            .unwrap_or_else(|| host.snapshot["settings"].clone());
        let now_on = Preferences::read(&settings);
        let allowed = match message.from.client.as_str() {
            "claude" => now_on.claude,
            "deepseek" => now_on.deepseek,
            _ => true,
        };
        if !now_on.enabled || !allowed {
            return true;
        }
        let Some(sender) = find(host.snapshot, &message.from.session_id)
            .filter(|session| session["source"] == message.from.client.as_str())
            .and_then(|session| session["id"].as_str())
            .map(str::to_owned)
        else {
            return false;
        };
        let client = message.from.client.clone();
        if self.reachable(&client, &sender, &self.loaded(), zh).0 == Value::Bool(false) {
            return false;
        }
        let id = message_id();
        let text = words(zh, &id, message, notice.outcome);
        let receipt = self.clients.send(SendRequest {
            provider: provider(&client),
            session_id: sender.clone(),
            request_id: id.clone(),
            text: text.clone(),
            form: PromptForm::Labelled,
            operation: Operation::Enqueue,
            expected_turn_id: None,
        });
        let Ok(receipt) = receipt else {
            // Nothing handed over: try again on a later look.
            return false;
        };
        let agent_hud = Party {
            client: "agent-hud".into(),
            session_id: String::new(),
            title: None,
        };
        self.clients
            .delivered(&receipt, &held::surface(&agent_hud), now);
        // Never below where the chain has got to while it waited.
        let count = self.journal.top_count(&message.chain).max(message.count);
        self.journal.add(Message {
            id: id.clone(),
            kind: Kind::Send,
            chain: message.chain.clone(),
            count,
            from: agent_hud,
            to: party(host.snapshot, &client, &sender),
            form: PromptForm::Labelled,
            reply_to: None,
            request_id: id,
            sent_at_ms: now,
            cursor: None,
            fingerprint: transcript::fingerprint(&text),
            state: delivered_or_refused(receipt.state).into(),
            reason: receipt.reason.as_deref().map(plain),
            turn: None,
            // Nothing comes back from a notice: no answer is looked for.
            answered: true,
            replied_by: None,
            held: false,
        });
        true
    }
}

/// The notice's words, as `outcome` says.
fn words(zh: bool, id: &str, message: &Message, outcome: Outcome) -> String {
    let to = message
        .to
        .title
        .clone()
        .unwrap_or_else(|| message.to.client.clone());
    let held = &message.id;
    let reason = message.reason.clone().unwrap_or_default();
    let body = match (zh, outcome) {
        (true, Outcome::Sent) => format!("你发给「{to}」的消息 {held} 当时对方够不着，驿窗已在它重新连上后补送进去。"),
        (true, Outcome::Unsure) => format!("你发给「{to}」的消息 {held} 当时对方够不着，驿窗在它重新连上后补送了，但没能确认送进去没有：不要重发，用 get_message 查。"),
        (true, Outcome::Failed) => format!("你发给「{to}」的消息 {held} 没有送出去：它重新连上后驿窗补送时被拒（{reason}）。还需要的话请重新发。"),
        (false, Outcome::Sent) => format!("Your message {held} to \"{to}\" could not reach it then; Agent HUD sent it in once it checked in again."),
        (false, Outcome::Unsure) => format!("Your message {held} to \"{to}\" could not reach it then; Agent HUD sent it once it checked in again, but whether it went in is not confirmed: do not send it again; read it with get_message."),
        (false, Outcome::Failed) => format!("Your message {held} to \"{to}\" did not go: when Agent HUD sent it once it checked in again, it was refused ({reason}). Send it again if it is still needed."),
    };
    if zh {
        format!("[Agent HUD · 通知 · {id}]\n\n{body}这是驿窗的通知，不用回复。")
    } else {
        format!(
            "[Agent HUD · notice · {id}]\n\n{body} This is Agent HUD's notice: no reply is needed."
        )
    }
}
