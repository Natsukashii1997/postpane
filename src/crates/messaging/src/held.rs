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

pub(crate) fn say(zh: bool, chinese: &str, english: &str) -> String {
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

    /// A switch was turned off, as the settings path saves it: what it held
    /// never goes, even if it is turned on again before the next look (#721
    /// review round 2). "Let agents message each other" lets all go, "Send
    /// as me" what was held as the user's own words, a plugin's "Send
    /// messages" what was held for that client.
    pub fn settings_turned_off(&mut self, key: &str, snapshot: &Value) {
        let zh = language(snapshot);
        let why = match key {
            "agentMessages" => words::off(zh),
            "agentMessagesAsUser" => as_user_off(zh),
            "claudeMessages" => CLAUDE_MESSAGES_OFF.to_owned(),
            "deepseekMessages" => DEEPSEEK_MESSAGES_OFF.to_owned(),
            _ => return,
        };
        // Notices still to be told go too: each would start a turn (#721
        // review round 3).
        self.told.retain(|notice| match key {
            "agentMessages" => false,
            "claudeMessages" => notice.message.from.client != "claude",
            "deepseekMessages" => notice.message.from.client != "deepseek",
            _ => true,
        });
        for message in self.held_messages() {
            let hit = match key {
                "agentMessagesAsUser" => message.form == PromptForm::Own,
                "claudeMessages" => message.to.client == "claude",
                "deepseekMessages" => message.to.client == "deepseek",
                _ => true,
            };
            if hit {
                self.expire(message, why.clone());
            }
        }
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

    pub(crate) fn expire(&mut self, mut message: Message, why: String) {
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
            let to = (message.to.client.clone(), message.to.session_id.clone());
            let refusal = match self.refusal_now(&message, host, zh) {
                Some(why) => Some(why),
                None => match self.sender_moved_on(&message, &kept, host) {
                    Some(true) => Some(say(zh, "发件会话在这之后开了新的话题（你在里面说了话），扣着的旧消息作废，没有补送。", "Its sender's session moved on to something new (the user spoke there), so the held message was let go.")),
                    // Its sender's turn cannot be read now: look again later.
                    None => continue,
                    Some(false) => None,
                },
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
}

pub(crate) fn as_user_off(zh: bool) -> String {
    say(
        zh,
        "「以我的身份发送」已经关掉，按你本人身份扣着的消息不再补送。",
        "'Send as me' was turned off, so a message held as the user's own words no longer goes.",
    )
}
