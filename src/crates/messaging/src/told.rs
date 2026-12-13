//! Its sender is told once a held message went in (#721 review P2-07, Open
//! 3ebada3d `held/told.rs`). The notice is no pass of its own: it stays in
//! the held message's chain and at its pass, so a sender that answers it
//! counts on from there, and the user's word still starts the count again.
//! It always carries Agent HUD's label, so nothing reads it as the user's
//! own words. A sender that cannot take a message now is not told.
use super::*;

impl Messaging {
    pub(crate) fn tell(&mut self, message: &Message, host: &Host<'_>, now: i64) {
        let zh = language(host.snapshot);
        let Some(sender) = find(host.snapshot, &message.from.session_id)
            .filter(|session| session["source"] == message.from.client.as_str())
            .and_then(|session| session["id"].as_str())
            .map(str::to_owned)
        else {
            return;
        };
        let client = message.from.client.clone();
        if self.reachable(&client, &sender, &self.loaded(), zh).0 == Value::Bool(false) {
            return;
        }
        let id = message_id();
        let to = message
            .to
            .title
            .clone()
            .unwrap_or_else(|| message.to.client.clone());
        let text = if zh {
            format!("[Agent HUD · 通知 · {id}]\n\n你发给「{to}」的消息 {} 当时对方够不着，驿窗已在它重新连上后补送进去。这是驿窗的通知，不用回复。", message.id)
        } else {
            format!("[Agent HUD · notice · {id}]\n\nYour message {} to \"{to}\" could not reach it then; Agent HUD sent it in once it checked in again. This is Agent HUD's notice: no reply is needed.", message.id)
        };
        let receipt = self.clients.send(SendRequest {
            provider: provider(&client),
            session_id: sender.clone(),
            request_id: id.clone(),
            text: text.clone(),
            form: PromptForm::Labelled,
            operation: Operation::Enqueue,
            expected_turn_id: None,
        });
        let agent_hud = Party {
            client: "agent-hud".into(),
            session_id: String::new(),
            title: None,
        };
        if let Ok(receipt) = &receipt {
            self.clients
                .delivered(receipt, &held::surface(&agent_hud), now);
        }
        let (state, reason) = match &receipt {
            Ok(receipt) => (
                delivered_or_refused(receipt.state),
                receipt.reason.as_deref().map(plain),
            ),
            Err(error) => ("refused", Some(plain(&error.to_string()))),
        };
        self.journal.add(Message {
            id: id.clone(),
            kind: Kind::Send,
            chain: message.chain.clone(),
            count: message.count,
            from: agent_hud,
            to: party(host.snapshot, &client, &sender),
            form: PromptForm::Labelled,
            reply_to: None,
            request_id: id,
            sent_at_ms: now,
            cursor: None,
            fingerprint: transcript::fingerprint(&text),
            state: state.into(),
            reason,
            turn: None,
            // Nothing comes back from a notice: no answer is looked for.
            answered: true,
            replied_by: None,
            held: false,
        });
    }
}
