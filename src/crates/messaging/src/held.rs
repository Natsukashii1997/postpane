//! A message for a Claude Code or DeepSeek Harness session whose plugin has
//! not checked in (closed, paused by the desktop app, plugin not loaded) is
//! held instead of refused, and goes in by itself once that plugin checks in
//! again (#721, Open 3ebada3d #239): once, within a day of its sending. It
//! goes only under the settings of that very moment (messages on, "Send as
//! me" still as it was held, within the pass limit and the cross-AI review
//! cap) and only while its sender's turn still belongs to its chain: once
//! the user speaks there, or messages are turned off, it never goes. It
//! keeps its chain and pass; held, it is no round. Its words wait in memory
//! only, never in the journal: after a restart a held message cannot go,
//! and says so. Its sender is told once it went in (`told`).
use super::*;

/// How long after its sending a held message may still go in by itself.
pub(crate) const REJOIN_MS: i64 = 24 * 60 * 60_000;

/// What a held message keeps until it goes: its words, and the words its
/// sender's turn began with when it was held.
#[derive(Clone)]
pub(crate) struct Held {
    pub words: String,
    pub prompt: Option<Option<Value>>,
}

pub(crate) fn held_reason(zh: bool, why: &str) -> String {
    if zh {
        format!("{why} 消息先由驿窗扣着：一天内这个会话的插件重新报到时，驿窗会自动补送一次，送出后 get_message 显示 queued，你的会话也会收到一条通知。不要换别的路重发。")
    } else {
        format!("{why} Agent HUD holds the message: if the session's plugin checks in again within a day, it goes in by itself once, get_message then says queued, and your session is told. Do not send it again another way.")
    }
}

fn say(zh: bool, chinese: &str, english: &str) -> String {
    if zh { chinese } else { english }.to_owned()
}

/// Who sent a held message, from the sender's journal party.
pub(crate) fn surface(from: &Party) -> agent_hud_core::naming::surfaces::Surface {
    agent_hud_core::naming::surfaces::Surface::new(
        agent_hud_core::naming::surfaces::Category::Mcp,
        &from.client,
    )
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
    pub(crate) fn hold(&mut self, message: Message, words: String, prompt: Option<Option<Value>>) {
        self.held.insert(message.id.clone(), Held { words, prompt });
        self.journal.add(message);
    }

    /// Whether any message is held: the host looks on for it.
    pub fn holding(&self) -> bool {
        self.journal.pending_held()
    }

    /// Messages were turned off: what is held never goes, even if they are
    /// turned on again within its day (#721 review P1-05).
    pub fn let_held_go(&mut self, snapshot: &Value) {
        if !self.holding() {
            return;
        }
        let why = words::off(language(snapshot));
        for message in self.held_messages() {
            self.expire(message, why.clone());
        }
    }

    fn held_messages(&mut self) -> Vec<Message> {
        self.journal
            .messages_mut()
            .filter(|message| message.state == "held")
            .map(|message| message.clone())
            .collect()
    }

    fn expire(&mut self, mut message: Message, why: String) {
        self.held.remove(&message.id);
        (message.state, message.reason) = ("expired".into(), Some(why));
        self.journal.replace(message);
    }

    /// Sends each held message whose session checks in again, as long as
    /// the settings of this moment still let it; one past its day, whose
    /// words a restart lost, or that they no longer let go, expires. True
    /// when the journal changed.
    pub(crate) fn maintain_held(&mut self, host: &Host<'_>, now: i64) -> bool {
        let held = self.held_messages();
        if held.is_empty() {
            return false;
        }
        let zh = language(host.snapshot);
        // Which plugins checked in, among the sessions this snapshot names.
        self.clients.update_targets(sessions_targets(host.snapshot));
        let mut changed = false;
        for message in held {
            let kept = self.held.get(&message.id).cloned();
            let Some(kept) = kept.filter(|_| now - message.sent_at_ms < REJOIN_MS) else {
                let why = if self.held.contains_key(&message.id) {
                    say(zh, "一天内这个会话没有重新报到，消息没有补送。", "The session did not check in again within a day; the message was not sent.")
                } else {
                    say(
                        zh,
                        "驿窗重启过，扣着的消息没能补送。",
                        "Agent HUD restarted; the held message was not sent.",
                    )
                };
                self.expire(message, why);
                changed = true;
                continue;
            };
            // The settings of this very moment: the look's snapshot may be
            // older (#721 review P1-05).
            let settings = host
                .settings
                .and_then(|now| now())
                .unwrap_or_else(|| host.snapshot["settings"].clone());
            self.preferences = Preferences::read(&settings);
            let to = (message.to.client.clone(), message.to.session_id.clone());
            let refusal = if !self.preferences.enabled {
                Some(words::off(zh))
            } else if message.form == PromptForm::Own && !self.preferences.as_user {
                Some(say(zh, "「以我的身份发送」已经关掉，按你本人身份扣着的消息不再补送。", "\"Send as me\" was turned off, so a message held as the user's own words no longer goes."))
            } else if !self.holdable(&to.0) {
                Some(self.reachable(&to.0, &to.1, &self.loaded(), zh).1)
            } else if let Some(limit) = self
                .preferences
                .limit
                .filter(|limit| message.count > *limit)
            {
                Some(words::limit(zh, limit))
            } else if let Some(cap) = self.held_round_past_cap(&message) {
                Some(words::review_limit(zh, cap))
            } else {
                match self.sender_moved_on(&message, &kept, host) {
                    Some(true) => Some(say(zh, "发件会话在这之后开了新的话题（你在里面说了话），扣着的旧消息作废，没有补送。", "Its sender's session moved on to something new (the user spoke there), so the held message was let go.")),
                    // Its sender's turn cannot be read now: look again later.
                    None => continue,
                    Some(false) => None,
                }
            };
            if let Some(why) = refusal {
                self.expire(message, why);
                changed = true;
                continue;
            }
            if self.reachable(&to.0, &to.1, &self.loaded(), zh).0 != Value::Bool(true) {
                continue;
            }
            self.rejoin(message, kept.words, host, now);
            changed = true;
        }
        changed
    }

    /// The cross-AI review cap sending held `message` now would go past:
    /// other rounds may have been spent in its chain while it waited.
    fn held_round_past_cap(&self, message: &Message) -> Option<u32> {
        let asker = self.left_of(&message.chain, &message.from.session_id);
        if !same_session(&asker, &message.from.session_id)
            || message.to.client == message.from.client
        {
            return None;
        }
        let rounds = self
            .journal
            .rounds(&message.chain, &asker, &Default::default());
        self.review_cap_reached(Some(rounds + 1))
    }

    /// Whether the sender's turn left `message`'s chain since it was held:
    /// its turn began again with other words that are no message of that
    /// chain, as when the user spoke there (#721 review P2-02). None when
    /// its turn cannot be read.
    fn sender_moved_on(&self, message: &Message, kept: &Held, host: &Host<'_>) -> Option<bool> {
        let sender = Caller {
            client: message.from.client.clone(),
            session_id: message.from.session_id.clone(),
            turn_id: None,
        };
        let Some(now) = transcript::current_prompt(host, &sender) else {
            // Unreadable then as now: nothing says it moved on, as a send
            // that cannot read its caller's turn counts on (`next_pass`).
            return kept.prompt.is_none().then_some(false);
        };
        if kept.prompt.as_ref() == Some(&now) {
            return Some(false);
        }
        let in_chain = now.as_ref().is_some_and(|prompt| {
            self.journal
                .received(&sender.client, &sender.session_id)
                .any(|got| got.chain == message.chain && transcript::is_message(prompt, got))
        });
        Some(!in_chain)
    }

    /// Hands held `message` over now, under its own id: it was never sent,
    /// so no copy of it can be in the session already. Where the
    /// recipient's transcript ends is read first, as a send does (#721
    /// review P2-04).
    fn rejoin(&mut self, mut message: Message, words: String, host: &Host<'_>, now: i64) {
        self.held.remove(&message.id);
        let client = message.to.client.clone();
        message.cursor = match transcript::stored(host, &client) {
            Some(_) => None,
            None => transcript::end(host.query, &message.to.session_id),
        };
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
        (message.state, message.reason) = (state.into(), reason);
        message.held = state == "refused";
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
        if state != "refused" {
            let to = message.to.session_id.clone();
            self.settle_parent(message.reply_to.as_deref(), &client, &to, &message.id);
            self.tell(&message, host, now);
        }
    }
}
