//! `get_message`: where a message stands, and its answer once its turn ended.
use super::*;

impl Messaging {
    pub(crate) fn get(&mut self, id: &str, host: &Host<'_>, now: i64) -> Result<Value> {
        let clients = self.clients.clone();
        let zh = language(host.snapshot);
        let Some(message) = self.journal.find(id).cloned() else {
            return Ok(
                json!({"id":id,"state":"unknown","delivered":null,"reason":words::unknown_message(zh)}),
            );
        };
        let mut message = message;
        let mut state = message.state.clone();
        let mut reason = message.reason.clone();
        // A message never handed over has no receipt nor answer to look for.
        if message.kind == Kind::Send && !message.held {
            if let Ok(Some(receipt)) = clients.receipt(
                provider(&message.to.client),
                &message.to.session_id,
                &message.request_id,
            ) {
                let read = delivered(receipt.state);
                // Taken back stays so, unless the plugin had taken it first.
                if state != "withdrawn" || matches!(read, "taken" | "started") {
                    state = read.to_owned();
                    reason = receipt.reason.as_deref().map(plain);
                }
            }
        }
        let mut answer = Value::Null;
        let mut ended_at = Value::Null;
        if !message.to.session_id.is_empty()
            && !message.held
            && !matches!(state.as_str(), "refused" | "withdrawn")
        {
            if let Some(found) = transcript::answer(host, &message) {
                message.turn = Some(found.turn.clone());
                state = if found.done { "done" } else { "started" }.into();
                if found.done {
                    answer = found.answer.map(Value::String).unwrap_or(Value::Null);
                    ended_at = found.ended_at.unwrap_or(Value::Null);
                    reason = None;
                }
            }
        }
        // Answered with send_message: the reply is on its way as a message of
        // its own. Its words are not kept, so only its id is given.
        // A turn that ended with nothing to read says less than the reply.
        if let Some(reply) = message
            .replied_by
            .as_deref()
            .filter(|_| state != "done" || answer.is_null())
        {
            state = "replied".into();
            reason = Some(words::replied(zh, reply));
        }
        if state == "taken" || state == "queued" {
            // A queued message whose session never took it within the plugin's hour.
            if matches!(message.to.client.as_str(), "claude" | "deepseek")
                && now - message.sent_at_ms > 3_600_000
            {
                state = "expired".into();
                reason.get_or_insert_with(|| {
                    if zh {
                        "一小时内这个会话没有收下这条消息。".into()
                    } else {
                        "The session did not take this message within an hour.".into()
                    }
                });
            }
        }
        if state != message.state || reason != message.reason || message.turn.is_some() {
            message.state = state.clone();
            message.reason = reason.clone();
            self.journal.replace(message.clone());
        }
        let to = find(host.snapshot, &message.to.session_id);
        Ok(json!({
            "id": message.id,
            "state": state,
            "delivered": handed_over(&state),
            "reason": reason,
            "to": {"client": message.to.client, "sessionId": (!message.to.session_id.is_empty()).then_some(&message.to.session_id), "title": to.map(|session| session["title"].clone())},
            "kind": if message.kind == Kind::Start {"start"} else {"send"},
            "reply": message.replied_by,
            "answer": answer,
            "endedAt": ended_at,
            "sentAt": chrono::DateTime::<chrono::Utc>::from_timestamp_millis(message.sent_at_ms).map(|at| at.to_rfc3339()),
        }))
    }
}
