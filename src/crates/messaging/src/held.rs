//! A message for a Claude Code or DeepSeek Harness session whose plugin has
//! not checked in (closed, paused by the desktop app, plugin not loaded) is
//! held instead of refused, and goes in by itself once that plugin checks in
//! again (#721, Open 3ebada3d #239): once, within a day of its sending,
//! while agent messages are on and its chain is within the pass limit and
//! the cross-AI review cap. It keeps its chain and pass; held, it is no
//! round. Its words wait in memory only, never in the journal: after a
//! restart a held message cannot go, and says so.
use super::*;

/// How long after its sending a held message may still go in by itself.
pub(crate) const REJOIN_MS: i64 = 24 * 60 * 60_000;

/// Who sent a held message, from the sender's journal party.
fn surface(from: &Party) -> agent_hud_core::naming::surfaces::Surface {
    agent_hud_core::naming::surfaces::Surface::new(
        agent_hud_core::naming::surfaces::Category::Mcp,
        &from.client,
    )
}

pub(crate) fn held_reason(zh: bool, why: &str) -> String {
    if zh {
        format!("{why} 消息先由驿窗扣着：一天内这个会话的插件重新报到时，驿窗会自动补送一次，送出后 get_message 显示 queued。不要换别的路重发。")
    } else {
        format!("{why} Agent HUD holds the message: if the session's plugin checks in again within a day, it goes in by itself once, and get_message then says queued. Do not send it again another way.")
    }
}

impl Messaging {
    /// Whether a message refused only because its session could not be
    /// reached may be held: a Claude Code or DeepSeek Harness session whose
    /// plugin is away, while the user lets messages go into that client.
    pub(crate) fn holdable(&self, client: &str) -> bool {
        match client {
            "claude" => self.preferences.claude,
            "deepseek" => self.preferences.deepseek,
            _ => false,
        }
    }

    /// Keeps `message`'s words for its session's return.
    pub(crate) fn hold(&mut self, message: Message, words: String) {
        self.held.insert(message.id.clone(), words);
        self.journal.add(message);
    }

    /// Sends each held message whose session checks in again; one past its
    /// day, or whose words a restart lost, expires. True when the journal
    /// changed.
    pub(crate) fn maintain_held(&mut self, host: &Host<'_>, now: i64) -> bool {
        let zh = language(host.snapshot);
        let held = self
            .journal
            .messages_mut()
            .filter(|message| message.state == "held")
            .map(|message| message.clone())
            .collect::<Vec<_>>();
        if held.is_empty() {
            return false;
        }
        // Which plugins checked in, among the sessions this snapshot names.
        self.clients.update_targets(sessions_targets(host.snapshot));
        let loaded = self.loaded();
        let mut changed = false;
        for mut message in held {
            let words = self.held.get(&message.id).cloned();
            if now - message.sent_at_ms >= REJOIN_MS || words.is_none() {
                self.held.remove(&message.id);
                message.state = "expired".into();
                message.reason = Some(if words.is_none() {
                    say(
                        zh,
                        "驿窗重启过，扣着的消息没能补送。",
                        "Agent HUD restarted; the held message was not sent.",
                    )
                } else {
                    say(zh, "一天内这个会话没有重新报到，消息没有补送。", "The session did not check in again within a day; the message was not sent.")
                });
                self.journal.replace(message);
                changed = true;
                continue;
            }
            let Some(words) = words.filter(|_| self.preferences.enabled) else {
                continue;
            };
            let to = (message.to.client.clone(), message.to.session_id.clone());
            if self.reachable(&to.0, &to.1, &loaded, zh).0 != Value::Bool(true)
                || self
                    .preferences
                    .limit
                    .is_some_and(|limit| message.count > limit)
                || self.held_round_past_cap(&message)
            {
                continue;
            }
            self.rejoin(&mut message, words, host, now);
            changed = true;
        }
        changed
    }

    /// Whether sending held `message` now would go past the cross-AI review
    /// cap: other rounds may have been spent in its chain while it waited.
    fn held_round_past_cap(&self, message: &Message) -> bool {
        let asker = self.left_of(&message.chain, &message.from.session_id);
        if !same_session(&asker, &message.from.session_id)
            || message.to.client == message.from.client
        {
            return false;
        }
        let rounds = self
            .journal
            .rounds(&message.chain, &asker, &Default::default());
        self.review_cap_reached(Some(rounds + 1)).is_some()
    }

    /// Hands held `message` over now, under its own id: it was never sent,
    /// so no copy of it can be in the session already.
    fn rejoin(&mut self, message: &mut Message, words: String, host: &Host<'_>, now: i64) {
        self.held.remove(&message.id);
        let client = message.to.client.clone();
        let receipt = self.clients.send(SendRequest {
            provider: provider(&client),
            session_id: message.to.session_id.clone(),
            request_id: message.request_id.clone(),
            text: words,
            form: message.form,
            operation: Operation::Enqueue,
            expected_turn_id: None,
        });
        if let Ok(receipt) = &receipt {
            self.clients
                .delivered(receipt, &surface(&message.from), now);
        }
        let (state, reason) = match &receipt {
            Ok(receipt) => (
                delivered_or_refused(receipt.state),
                receipt.reason.as_deref().map(plain),
            ),
            Err(error) => ("refused", Some(plain(&error.to_string()))),
        };
        // Its answer is after this moment, not after its first try.
        message.sent_at_ms = now;
        message.cursor = match transcript::stored(host, &client) {
            Some(_) => None,
            None => transcript::end(host.query, &message.to.session_id),
        };
        (message.state, message.reason) = (state.into(), reason);
        self.journal.replace(message.clone());
        let left = self.left_of(&message.chain, &message.from.session_id);
        let from_left = same_session(&left, &message.from.session_id);
        let recipient = party(host.snapshot, &client, &message.to.session_id);
        (self.fly)(flight(
            &message.from,
            &recipient,
            from_left,
            false,
            state == "refused",
        ));
    }
}

fn say(zh: bool, chinese: &str, english: &str) -> String {
    if zh { chinese } else { english }.to_owned()
}
