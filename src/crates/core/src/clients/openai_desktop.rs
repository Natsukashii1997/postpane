//! OpenAI's desktop app on AgentHudCore. It holds Codex threads and ChatGPT
//! conversations alike, and tells other programs of neither: what the core
//! knows of them it reads from the app's own files (#796).
use crate::requests::Ticket;
use std::collections::HashMap;

#[derive(Default)]
pub(crate) struct OpenAiDesktop {
    /// The cards of the questions its Codex threads ask, by request id: which
    /// of a call's questions each lists, and the ticket that keeps the card.
    pub(crate) asks: HashMap<String, (Vec<usize>, Ticket)>,
}
