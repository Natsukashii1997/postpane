//! A message for a Claude Code or DeepSeek Harness session whose plugin has
//! not checked in (closed, paused by the desktop app, plugin not loaded) is
//! held instead of refused, and goes in by itself once that plugin checks in
//! again (#721, Open 3ebada3d #239): once, within a day of its sending, only
//! under the settings of that very moment (messages on, "Send as me" still
//! as it was held, within the pass limit and the cross-AI review cap at the
//! pass it would go in at). Turned off once, it never goes. Held, it is no
//! round. Its words wait in memory only, never in the journal. Before they
//! are handed over the journal says so (`rejoin`), so one still held after
//! a restart surely never went: it cannot go, and says so. Its sender reads what became of it with
//! get_message: no notice goes into the sender's session (the owner dropped
//! it 2026-12-13, #727).
use super::*;

/// How long after its sending a held message may still go in by itself.
pub(crate) const REJOIN_MS: i64 = 24 * 60 * 60_000;

/// What a held message keeps until it goes: its words.
#[derive(Clone)]
pub(crate) struct Held {
    pub words: String,
}

pub(crate) fn held_reason(zh: bool, why: &str) -> String {
    if zh {
        format!("{why} 消息先由驿窗扣着：一天内这个会话的插件重新报到时，驿窗会自动补送一次，结果用 get_message 查（送出后显示 queued）。不要换别的路重发。")
    } else {
        format!("{why} Agent HUD holds the message: if the session's plugin checks in again within a day, it goes in by itself once; read what became of it with get_message (queued once it went). Do not send it again another way.")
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
    pub(crate) fn hold(&mut self, message: Message, words: String) {
        self.held.insert(message.id.clone(), Held { words });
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

    /// Settles each message Agent HUD stopped while handing over, only on
    /// its plugin's word (#721 review round 7): its receipt reads the words
    /// left in the plugin's folder (queued), taken, started, refused or
    /// expired. No receipt at all, its client was never called (the local
    /// clients write one before they call it): it never went. Anything else,
    /// the first, uncertain receipt alone or one that cannot be read, leaves
    /// it going in: uncertain, a round, no answer claimed, never resent.
    /// True when the journal changed.
    pub(crate) fn prove_going_in(&mut self) -> bool {
        let going = self
            .journal
            .messages_mut()
            .filter(|message| message.state == journal::GOING_IN)
            .map(|message| message.clone())
            .collect::<Vec<_>>();
        let mut changed = false;
        for mut message in going {
            let read = self.clients.receipt(
                provider(&message.to.client),
                &message.to.session_id,
                &message.request_id,
            );
            let (state, reason) = match read {
                Ok(Some(receipt)) => match receipt.state {
                    DeliveryState::Uncertain => continue,
                    // Its hour is over by the clock alone: the plugin may
                    // have taken it just before (#721 review round 8).
                    DeliveryState::Expired
                        if receipt.reason.as_deref() == Some(delivery::EXPIRED_BY_CLOCK) =>
                    {
                        continue
                    }
                    state => (delivered(state), receipt.reason.as_deref().map(plain)),
                },
                Ok(None) => ("expired", Some("Agent HUD restarted before handing the held message over; it was not sent.".into())),
                Err(_) => continue,
            };
            message.state = state.into();
            message.reason = reason;
            message.held = matches!(state, "refused" | "expired");
            let went = matches!(state, "queued" | "taken" | "started");
            let (client, to, id, reply_to) = (
                message.to.client.clone(),
                message.to.session_id.clone(),
                message.id.clone(),
                message.reply_to.clone(),
            );
            self.journal.replace(message);
            if went {
                self.settle_parent(reply_to.as_deref(), &client, &to, &id);
            }
            changed = true;
        }
        changed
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
            let refusal = self.refusal_now(&message, host, zh);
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
