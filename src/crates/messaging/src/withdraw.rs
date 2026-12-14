//! Taking back words left in a plugin's folder (#721): a withdrawal is left
//! beside them, and only the plugin's word that it cancelled them makes them
//! withdrawn (#721 review P1-04). Nothing waits for that word: the call
//! that asked holds the lock every agent tool call waits behind (#721
//! review round 2). Asked, the message reads `withdrawing` and still counts;
//! maintenance and get_message follow its plugin's answer.
use super::*;

/// Why a message reads withdrawn once its plugin said so.
pub(crate) fn confirmed(zh: bool) -> String {
    say(
        zh,
        "插件已确认撤回，没有送进去。",
        "Its plugin confirmed it was taken back; it did not go in.",
    )
}

pub(crate) fn say(zh: bool, chinese: &str, english: &str) -> String {
    if zh { chinese } else { english }.to_owned()
}

/// How a message stands once its plugin's receipt reads `receipt`, from how
/// it stood (`current`): one asked to be taken back is withdrawn only on
/// the plugin's word, and one taken back stays so unless the plugin had
/// taken it first.
pub(crate) fn followed(current: &str, receipt: DeliveryState) -> &'static str {
    let read = delivered(receipt);
    // Only a withdrawal Agent HUD left is ever cancelled; once taken, words
    // are submitted whenever the session is idle and never expire.
    if receipt == DeliveryState::Cancelled {
        return "withdrawn";
    }
    if matches!(current, "taken" | "started") && read == "expired" {
        return if current == "taken" {
            "taken"
        } else {
            "started"
        };
    }
    match current {
        "withdrawing" => match receipt {
            DeliveryState::Cancelled => "withdrawn",
            DeliveryState::Waiting | DeliveryState::Queued | DeliveryState::CancelRequested => {
                "withdrawing"
            }
            _ => read,
        },
        "withdrawn" if !matches!(read, "taken" | "started") => "withdrawn",
        _ => read,
    }
}

impl Messaging {
    /// Leaves a withdrawal beside message `id`, waiting in its plugin's
    /// folder: what became of it, as the answer's `replaced` says.
    pub(crate) fn ask_withdrawal(
        &mut self,
        id: &str,
        by: &str,
        zh: bool,
    ) -> (&'static str, Option<String>) {
        let Some(message) = self.journal.find(id).cloned() else {
            return ("unknown", None);
        };
        let left = self.clients.cancel(
            provider(&message.to.client),
            &message.to.session_id,
            &message.request_id,
        );
        match left {
            Ok(receipt) => match receipt.state {
                DeliveryState::Cancelled => {
                    self.mark_withdrawn(id, &gone(zh, by));
                    ("withdrawn", None)
                }
                DeliveryState::CancelRequested => {
                    let mut message = message;
                    let pending = say(zh, "撤回请求已经留下，等插件确认；用 get_message 查这条，确认撤回后显示 withdrawn，被插件抢先收下则显示 taken 或 started。", "A withdrawal was left for its plugin to confirm; read this message with get_message: withdrawn once confirmed, taken or started if the plugin took it first.");
                    (message.state, message.reason) = ("withdrawing".into(), Some(pending.clone()));
                    self.journal.replace(message);
                    ("unknown", Some(pending))
                }
                state => match delivered(state) {
                    "taken" | "started" => ("delivered", None),
                    "refused" | "expired" => ("notDelivered", receipt.reason.map(|r| plain(&r))),
                    _ => ("unknown", receipt.reason.map(|r| plain(&r))),
                },
            },
            // The plugin took the words while this was asked: they went in.
            Err(delivery::Failure::Unsupported(reason)) => ("delivered", Some(plain(&reason))),
            // No file to read, or none could be written: nobody can say.
            Err(error) => ("unknown", Some(plain(&error.to_string()))),
        }
    }

    /// A message that is no longer on its way after all (withdrawn,
    /// refused, expired): no longer anyone's reply.
    pub(crate) fn settled_unsent(&mut self, id: &str, state: &str) {
        if matches!(state, "withdrawn" | "refused" | "expired") {
            self.unlink_reply(id);
        }
    }

    pub(crate) fn mark_withdrawn(&mut self, id: &str, why: &str) {
        if let Some(mut message) = self.journal.find(id).cloned() {
            (message.state, message.reason) = ("withdrawn".into(), Some(why.to_owned()));
            self.journal.replace(message);
        }
        self.unlink_reply(id);
    }

    /// A reply taken back is no longer the reply of the message it
    /// answered: another reply to it that went in is, or none (#721 review
    /// round 2).
    pub(crate) fn unlink_reply(&mut self, id: &str) {
        let Some(parent) = self
            .journal
            .find(id)
            .and_then(|reply| reply.reply_to.clone())
            .and_then(|parent| self.journal.find(&parent).cloned())
        else {
            return;
        };
        if parent.replied_by.as_deref() != Some(id) {
            return;
        }
        let other = self
            .journal
            .messages_mut()
            .filter(|reply| {
                reply.id != id
                    && reply.reply_to.as_deref() == Some(parent.id.as_str())
                    && reply.to.client == parent.from.client
                    && same_session(&reply.to.session_id, &parent.from.session_id)
                    && !journal::unsent(reply)
                    && reply.state != "withdrawing"
                    && reply.state != journal::GOING_IN
            })
            .map(|reply| reply.id.clone())
            .last();
        let mut parent = parent;
        parent.answered = other.is_some();
        parent.replied_by = other;
        self.journal.replace(parent);
    }
}

fn gone(zh: bool, by: &str) -> String {
    if zh {
        format!("已被 {by} 替换撤回。")
    } else {
        format!("Taken back for {by}.")
    }
}
