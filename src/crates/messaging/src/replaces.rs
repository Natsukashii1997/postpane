//! `send_message`'s `replaces` (#721, Open e12587fa): up to twenty of the
//! caller's own earlier messages to the same session, each taken back once
//! the new one went (or was held), where it has not gone in yet. Only Agent
//! HUD's Claude Code and DeepSeek Harness plugins can take one back (their
//! folders), and a held message is only Agent HUD's to drop; what Codex or
//! Antigravity accepted stays in that client's queue. A message in a
//! plugin's folder is taken back only once its plugin says so, which is not
//! waited for (`withdraw`); until then it still counts. A new message that
//! is refused, for whatever reason, takes nothing back.
use super::*;

/// The most earlier messages one send may replace.
pub(crate) const MOST: usize = 20;

/// How a message a replacement named is taken back.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Plan {
    /// Not the caller's, not to this session, or no such message.
    Unknown,
    /// Held by Agent HUD: dropped, nothing ever went.
    Held,
    /// Waiting in a plugin's folder: a withdrawal is left beside it.
    Folder,
    /// Cannot be taken back: told as it stands now.
    Stands(&'static str, Option<String>),
}

/// The ids in `replaces`, or why the call is refused.
pub(crate) fn parse(arguments: &Value, zh: bool) -> std::result::Result<Vec<String>, String> {
    let Some(value) = arguments.get("replaces").filter(|value| !value.is_null()) else {
        return Ok(Vec::new());
    };
    let ids: Vec<String> = value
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
    /// `send_message`. A refusal, for whatever reason, takes nothing back:
    /// the messages `replaces` named are said to be as they stand, or kept
    /// (#721 review round 2).
    pub(crate) fn send(
        &mut self,
        caller: &Caller,
        arguments: &Value,
        host: &Host<'_>,
        now: i64,
    ) -> Result<Value> {
        let mut answer = self.send_words(caller, arguments, host, now)?;
        let zh = language(host.snapshot);
        let ids = replaces::parse(arguments, zh).unwrap_or_default();
        if answer["state"] == "refused" && answer["replaced"].is_null() && !ids.is_empty() {
            let named = arguments["to"].as_str().filter(|to| !to.is_empty());
            let named = named.map(str::to_owned).or_else(|| {
                let parent = self.journal.find(arguments["reply_to"].as_str()?)?;
                Some(parent.from.session_id.clone())
            });
            let target = named.as_deref().and_then(|to| find(host.snapshot, to));
            let to = target.map_or(("", ""), |target| {
                (
                    target["source"].as_str().unwrap_or_default(),
                    target["id"].as_str().unwrap_or_default(),
                )
            });
            let plans = self.plan_replaces(&ids, (&caller.client, &caller.session_id), to);
            answer["replaced"] = Self::untouched(&plans, zh, true);
        }
        Ok(answer)
    }

    /// How each named message would be taken back, before anything is
    /// touched. A message is the caller's only by client and session both,
    /// and to the recipient the same way (#721 review P1-08).
    pub(crate) fn plan_replaces(
        &self,
        ids: &[String],
        caller: (&str, &str),
        to: (&str, &str),
    ) -> Vec<(String, Plan)> {
        ids.iter()
            .map(|id| {
                let plan = match self.journal.find(id) {
                    Some(message)
                        if message.kind == Kind::Send
                            && message.from.client == caller.0
                            && same_session(&message.from.session_id, caller.1)
                            && message.to.client == to.0
                            && same_session(&message.to.session_id, to.1) =>
                    {
                        self.plan_for(message)
                    }
                    _ => Plan::Unknown,
                };
                (id.clone(), plan)
            })
            .collect()
    }

    fn plan_for(&self, message: &Message) -> Plan {
        if message.state == "held" {
            return Plan::Held;
        }
        if message.state == journal::GOING_IN {
            return Plan::Stands("unknown", None);
        }
        if journal::unsent(message) || message.state == "expired" {
            return Plan::Stands("notDelivered", None);
        }
        match message.to.client.as_str() {
            "claude" | "deepseek" => {}
            client => {
                return match message.state.as_str() {
                    "queued" | "taken" => Plan::Stands("inClientQueue", Some(kept(client))),
                    "uncertain" => Plan::Stands("unknown", message.reason.clone()),
                    _ => Plan::Stands("delivered", None),
                }
            }
        }
        // As its plugin's folder says now, not as the journal last read it.
        let receipt = self.clients.receipt(
            provider(&message.to.client),
            &message.to.session_id,
            &message.request_id,
        );
        match receipt {
            Ok(Some(receipt)) => match receipt.state {
                DeliveryState::Waiting | DeliveryState::Queued | DeliveryState::CancelRequested => {
                    Plan::Folder
                }
                state => match delivered(state) {
                    "taken" | "started" => Plan::Stands("delivered", None),
                    "uncertain" => Plan::Stands("unknown", receipt.reason.map(|r| plain(&r))),
                    _ => Plan::Stands("notDelivered", receipt.reason.map(|r| plain(&r))),
                },
            },
            Ok(None) | Err(_) => Plan::Stands("unknown", None),
        }
    }

    /// Takes back what `plans` says, once the message `by` was handed over
    /// or held, never before (#721 review round 2): a new message that does
    /// not go leaves the old ones as they were. Says what became of each:
    /// withdrawn (held by Agent HUD and dropped, or its plugin already said
    /// so), delivered, notDelivered, inClientQueue or unknown (a withdrawal
    /// was left for its plugin to confirm), with the reason where there is
    /// one.
    pub(crate) fn take_back(&mut self, plans: Vec<(String, Plan)>, by: &str, zh: bool) -> Value {
        let gone = if zh {
            format!("已被 {by} 替换撤回。")
        } else {
            format!("Taken back for {by}.")
        };
        let rows = plans
            .into_iter()
            .map(|(id, plan)| {
                let (outcome, reason) = match plan {
                    Plan::Unknown => (
                        "unknown",
                        Some(say(
                            zh,
                            "不是你发给这个会话的消息。",
                            "Not a message you sent to this session.",
                        )),
                    ),
                    Plan::Held => {
                        self.held.remove(&id);
                        self.mark_withdrawn(&id, &gone);
                        ("withdrawn", None)
                    }
                    Plan::Stands(outcome, reason) => (outcome, reason),
                    Plan::Folder => self.ask_withdrawal(&id, by, zh),
                };
                json!({"id":id,"outcome":outcome,"reason":reason})
            })
            .collect();
        Value::Array(rows)
    }

    /// What each named message is when nothing was taken back for the new
    /// one, refused or of uncertain outcome (`refused` says which): as it
    /// stands, or kept.
    pub(crate) fn untouched(plans: &[(String, Plan)], zh: bool, refused: bool) -> Value {
        let rows = plans
            .iter()
            .map(|(id, plan)| {
                let (outcome, reason) = match plan {
                    Plan::Stands(outcome, reason) => (*outcome, reason.clone()),
                    Plan::Unknown => ("unknown", None),
                    Plan::Held | Plan::Folder => (
                        "kept",
                        Some(if refused {
                            say(
                                zh,
                                "新消息被拒，这条没有撤回。",
                                "The new message was refused, so this one was not taken back.",
                            )
                        } else {
                            say(
                                zh,
                                "新消息送没送进去不确定，这条没有撤回：两条都要核实，不要重发。",
                                "Whether the new message went in is uncertain, so this one was not taken back: check both, do not send again.",
                            )
                        }),
                    ),
                };
                json!({"id":id,"outcome":outcome,"reason":reason})
            })
            .collect();
        Value::Array(rows)
    }

    /// A reply that went in settles the message it answers, when its
    /// sender is who that message came from: `reply` is the reply, unless
    /// another reply that did go in already is (#721 review P2-03).
    pub(crate) fn settle_parent(
        &mut self,
        reply_to: Option<&str>,
        client: &str,
        to: &str,
        reply: &str,
    ) {
        let Some(parent) = reply_to.and_then(|id| self.journal.find(id)).cloned() else {
            return;
        };
        if parent.from.client != client || !same_session(&parent.from.session_id, to) {
            return;
        }
        let standing = parent
            .replied_by
            .as_deref()
            .filter(|other| *other != reply)
            .and_then(|other| self.journal.find(other))
            .is_some_and(|other| !journal::unsent(other));
        if standing {
            return;
        }
        let mut parent = parent;
        parent.answered = true;
        parent.replied_by = Some(reply.to_owned());
        self.journal.replace(parent);
    }
}

/// Why a client's own queue keeps what it accepted.
fn kept(client: &str) -> String {
    let name = if client == "codex" {
        "Codex"
    } else {
        "Antigravity"
    };
    format!("{name} has it already; Agent HUD cannot take it back.")
}
