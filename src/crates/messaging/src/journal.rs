//! What was sent, kept a week: who to whom, the chain and pass, where the
//! answer is. Never the words: only their fingerprint.
use agent_hud_platform::delivery::{self, PromptForm};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

const KEPT_MS: i64 = 7 * 86_400_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Send,
    Start,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Party {
    pub client: String,
    /// Empty for a session a start has not named yet.
    pub session_id: String,
    #[serde(default)]
    pub title: Option<String>,
}
/// The turn a message began in its recipient, and the transcript page it was
/// found on, where the next read starts.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    pub id: Option<String>,
    pub cursor: u64,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub kind: Kind,
    /// The first message's id: a chain is passes with no word from the user.
    pub chain: String,
    /// This message's pass in its chain, from 1.
    pub count: u32,
    pub from: Party,
    pub to: Party,
    pub form: PromptForm,
    #[serde(default)]
    pub reply_to: Option<String>,
    /// The local clients' request identity: the message id for a send, the
    /// start's own for a start.
    pub request_id: String,
    pub sent_at_ms: i64,
    /// Where the recipient's transcript ended when it was sent.
    #[serde(default)]
    pub cursor: Option<u64>,
    /// SHA-256 of the words delivered, trimmed: recognises them in the
    /// recipient's transcript when they carry no label.
    pub fingerprint: String,
    pub state: String,
    #[serde(default)]
    pub reason: Option<String>,
    #[serde(default)]
    pub turn: Option<Turn>,
    /// The plane was thrown back for its answer (or it is too old to be, or
    /// its turn ended with nothing to read).
    #[serde(default)]
    pub answered: bool,
    /// The message its recipient answered it with (send_message reply_to):
    /// that message's id, never its words.
    #[serde(default)]
    pub replied_by: Option<String>,
    /// Never handed to any client: held for a session that could not be
    /// reached, and expired or taken back before it went (#721). Such a
    /// message has no receipt nor answer to look for, and holds no round.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub held: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct File {
    messages: Vec<Message>,
}

pub struct Journal {
    path: PathBuf,
    /// Oldest first.
    messages: Vec<Message>,
}
impl Journal {
    pub fn load(path: PathBuf) -> Self {
        let messages = std::fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<File>(&bytes).ok())
            .unwrap_or_default()
            .messages;
        Self { path, messages }
    }
    /// Replaces `message` and saves, saying whether the disk has it now; on
    /// failure the journal is left as it was.
    pub fn replace_saved(&mut self, message: Message) -> std::result::Result<(), String> {
        let Some(index) = self.messages.iter().position(|row| row.id == message.id) else {
            return Err("No such message".into());
        };
        let before = std::mem::replace(&mut self.messages[index], message);
        let saved = delivery::atomic_json(
            &self.path,
            &File {
                messages: self.messages.clone(),
            },
        );
        if let Err(error) = saved {
            self.messages[index] = before;
            return Err(error.to_string());
        }
        Ok(())
    }
    pub fn save(&self) {
        let _ = delivery::atomic_json(
            &self.path,
            &File {
                messages: self.messages.clone(),
            },
        );
    }
    pub fn add(&mut self, message: Message) {
        self.messages.push(message);
        self.save();
    }
    pub fn replace(&mut self, message: Message) {
        if let Some(slot) = self.messages.iter_mut().find(|row| row.id == message.id) {
            *slot = message;
            self.save();
        }
    }
    pub fn find(&self, id: &str) -> Option<&Message> {
        self.messages.iter().find(|message| message.id == id)
    }
    /// What `session` was handed and did not refuse, newest first: a
    /// message still held, or taken back, never reached it (#721).
    pub fn received<'a>(
        &'a self,
        client: &'a str,
        session: &'a str,
    ) -> impl Iterator<Item = &'a Message> + 'a {
        self.messages.iter().rev().filter(move |message| {
            message.to.client == client
                && super::same_session(&message.to.session_id, session)
                && !unsent(message)
                // No evidence it was ever handed over (#721 review round 6).
                && message.state != GOING_IN
        })
    }
    /// What `session` may have been handed: messages Agent HUD stopped while
    /// handing over, with no word from the plugin yet (#721 review round 7).
    pub fn unproven<'a>(
        &'a self,
        client: &'a str,
        session: &'a str,
    ) -> impl Iterator<Item = &'a Message> + 'a {
        self.messages.iter().rev().filter(move |message| {
            message.to.client == client
                && super::same_session(&message.to.session_id, session)
                && message.state == GOING_IN
        })
    }
    /// Cross-AI review rounds in `chain` so far (#631): what `asker`, who
    /// began it, handed a session of another AI and was not refused. A
    /// message held or taken back is no round (#721).
    pub fn rounds(&self, chain: &str, asker: &str) -> u32 {
        let rounds = self.messages.iter().filter(|message| {
            message.chain == chain
                && !unsent(message)
                && message.to.client != message.from.client
                && super::same_session(&message.from.session_id, asker)
        });
        rounds.count() as u32
    }
    /// Messages not yet answered nor ended without one; a held one waits
    /// for its session to come back (#721).
    pub fn pending(&self) -> bool {
        self.messages.iter().any(|message| {
            message.state == "held"
                || !message.answered
                    && !message.held
                    && !matches!(
                        message.state.as_str(),
                        "refused" | "expired" | "uncertain" | "withdrawn"
                    )
        })
    }
    /// The highest pass `chain` has got to among messages that went (#721
    /// review round 2): a held message that goes in later counts from it.
    pub fn top_count(&self, chain: &str) -> u32 {
        self.messages
            .iter()
            .filter(|message| message.chain == chain && !unsent(message))
            .map(|message| message.count)
            .max()
            .unwrap_or(0)
    }
    /// Whether any message is still held for its session's return.
    pub fn pending_held(&self) -> bool {
        self.messages.iter().any(|message| message.state == "held")
    }
    /// The ids of replies: messages that went back to the sender of the
    /// message they answer (send_message with reply_to).
    pub fn replies(&self) -> std::collections::BTreeSet<String> {
        self.messages
            .iter()
            .filter(|message| {
                message
                    .reply_to
                    .as_deref()
                    .and_then(|parent| self.find(parent))
                    .is_some_and(|parent| {
                        parent.from.client == message.to.client
                            && super::same_session(&parent.from.session_id, &message.to.session_id)
                    })
            })
            .map(|message| message.id.clone())
            .collect()
    }
    pub fn messages_mut(&mut self) -> impl Iterator<Item = &mut Message> {
        self.messages.iter_mut()
    }
    /// Forgets messages older than a week; true when any went.
    pub fn prune(&mut self, now: i64) -> bool {
        let before = self.messages.len();
        self.messages
            .retain(|message| message.sent_at_ms >= now - KEPT_MS);
        self.messages.len() != before
    }
}

/// A held message whose words are being handed over: written down before
/// they go. Found after a restart, its receipt tells whether its client was
/// ever called (`Messaging::prove_going_in`); until it can be read, it reads
/// uncertain, still counts as a round, and claims no answer nor pass.
pub const GOING_IN: &str = "goingIn";

/// A message that never went in: refused, held for a session that could not
/// be reached, or taken back by a replacement (#721).
pub fn unsent(message: &Message) -> bool {
    message.held || matches!(message.state.as_str(), "refused" | "held" | "withdrawn")
}
