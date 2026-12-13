//! `send_message`'s `replaces` (#721, Open e12587fa): up to twenty of the
//! caller's own earlier messages to the same session, each taken back
//! before the new one goes, where it has not gone in yet. Only Agent HUD's
//! Claude Code and DeepSeek Harness plugins can take one back (their
//! folders), and a held message is only Agent HUD's to drop; what Codex or
//! Antigravity accepted stays in that client's queue.
use super::*;
use std::collections::BTreeSet;

/// The most earlier messages one send may replace.
pub(crate) const MOST: usize = 20;

/// What became of a message a replacement named, as the answer says it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Plan {
    /// Not the caller's, not to this session, or no such message.
    Unknown,
    /// Held by Agent HUD: dropped, nothing ever went.
    Held,
    /// Waiting in a plugin's folder: a withdrawal is left beside it.
    Folder,
    /// Already went in, or refused, or the client has it: told as it stands.
    Stands,
}

/// The ids in `replaces`, or why the call is refused.
pub(crate) fn parse(arguments: &Value, zh: bool) -> std::result::Result<Vec<String>, String> {
    let Some(value) = arguments.get("replaces").filter(|value| !value.is_null()) else {
        return Ok(Vec::new());
    };
    let ids = value
        .as_array()
        .and_then(|ids| {
            ids.iter()
                .map(|id| id.as_str().map(str::to_owned))
                .collect()
        })
        .ok_or_else(|| {
            say(
                zh,
                "replaces 要是消息 id 的列表。",
                "replaces is a list of message ids.",
            )
        })?;
    let ids: Vec<String> = ids;
    if ids.len() > MOST {
        return Err(if zh {
            format!("replaces 一次最多 {MOST} 条。")
        } else {
            format!("replaces takes at most {MOST} messages.")
        });
    }
    Ok(ids)
}

fn say(zh: bool, chinese: &str, english: &str) -> String {
    if zh { chinese } else { english }.to_owned()
}

impl Messaging {
    /// How each named message would be taken back, and the ones whose
    /// leaving frees the round they hold (a held one, or one still waiting
    /// in a plugin's folder), before anything is touched: a call refused
    /// after this takes nothing back.
    pub(crate) fn plan_replaces(
        &self,
        ids: &[String],
        caller: &Caller,
        to: &str,
    ) -> (Vec<(String, Plan)>, BTreeSet<String>) {
        let mut leaving = BTreeSet::new();
        let plans = ids
            .iter()
            .map(|id| {
                let plan = match self.journal.find(id) {
                    Some(message)
                        if message.kind == Kind::Send
                            && same_session(&message.from.session_id, &caller.session_id)
                            && same_session(&message.to.session_id, to) =>
                    {
                        self.plan_for(message)
                    }
                    _ => Plan::Unknown,
                };
                if matches!(plan, Plan::Held | Plan::Folder) {
                    leaving.insert(id.clone());
                }
                (id.clone(), plan)
            })
            .collect();
        (plans, leaving)
    }

    fn plan_for(&self, message: &Message) -> Plan {
        if message.state == "held" {
            return Plan::Held;
        }
        if journal::unsent(&message.state) || message.state == "expired" {
            return Plan::Stands;
        }
        if !matches!(message.to.client.as_str(), "claude" | "deepseek") {
            return Plan::Stands;
        }
        let waiting = self
            .clients
            .receipt(
                provider(&message.to.client),
                &message.to.session_id,
                &message.request_id,
            )
            .ok()
            .flatten()
            .is_some_and(|receipt| {
                matches!(
                    receipt.state,
                    DeliveryState::Waiting | DeliveryState::Queued | DeliveryState::CancelRequested
                )
            });
        if waiting {
            Plan::Folder
        } else {
            Plan::Stands
        }
    }

    /// Takes back what `plans` says, for the message `by`, and says what
    /// became of each: withdrawn, delivered, notDelivered, inClientQueue or
    /// unknown, with the reason where there is one.
    pub(crate) fn take_back(&mut self, plans: Vec<(String, Plan)>, by: &str, zh: bool) -> Value {
        let rows = plans
            .into_iter()
            .map(|(id, plan)| {
                let (outcome, reason) = self.take_one(&id, plan, by, zh);
                json!({"id":id,"outcome":outcome,"reason":reason})
            })
            .collect::<Vec<_>>();
        Value::Array(rows)
    }

    fn take_one(
        &mut self,
        id: &str,
        plan: Plan,
        by: &str,
        zh: bool,
    ) -> (&'static str, Option<String>) {
        let Some(mut message) = self.journal.find(id).cloned() else {
            return ("unknown", None);
        };
        let gone = || {
            if zh {
                format!("已被 {by} 替换撤回。")
            } else {
                format!("Taken back for {by}.")
            }
        };
        match plan {
            Plan::Unknown => (
                "unknown",
                Some(say(
                    zh,
                    "不是你发给这个会话的消息。",
                    "Not a message you sent to this session.",
                )),
            ),
            Plan::Held => {
                self.held.remove(id);
                (message.state, message.reason) = ("withdrawn".into(), Some(gone()));
                self.journal.replace(message);
                ("withdrawn", None)
            }
            Plan::Folder => {
                let receipt = self.clients.cancel(
                    provider(&message.to.client),
                    &message.to.session_id,
                    &message.request_id,
                );
                match receipt.map(|receipt| receipt.state) {
                    Ok(DeliveryState::CancelRequested | DeliveryState::Cancelled) => {
                        (message.state, message.reason) = ("withdrawn".into(), Some(gone()));
                        self.journal.replace(message);
                        ("withdrawn", None)
                    }
                    Ok(state) => stands(delivered(state), zh, &message.to.client),
                    // The plugin took it while this was asked: it went in.
                    Err(error) => ("delivered", Some(plain(&error.to_string()))),
                }
            }
            Plan::Stands => stands(&message.state, zh, &message.to.client),
        }
    }
}

/// A message that could not be taken back, as it stands.
fn stands(state: &str, zh: bool, client: &str) -> (&'static str, Option<String>) {
    match state {
        "refused" | "expired" | "withdrawn" => ("notDelivered", None),
        "uncertain" => ("unknown", None),
        _ if matches!(client, "codex" | "antigravity") => (
            "inClientQueue",
            Some(if zh {
                format!(
                    "{} 已经收下，驿窗撤不回。",
                    if client == "codex" {
                        "Codex"
                    } else {
                        "Antigravity"
                    }
                )
            } else {
                format!(
                    "{} has it already; Agent HUD cannot take it back.",
                    if client == "codex" {
                        "Codex"
                    } else {
                        "Antigravity"
                    }
                )
            }),
        ),
        _ => ("delivered", None),
    }
}
