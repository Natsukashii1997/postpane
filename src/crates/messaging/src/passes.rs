//! The chain a message joins and its pass in it (#278, #721).
use super::*;

/// Where a message goes on from: the chain it joins, its pass, and the
/// other chains its turn's words also match, whose cross-AI review rounds
/// still count (#721 review round 8).
pub(crate) struct Pass {
    pub chain: Option<String>,
    pub count: u32,
    pub also: Vec<String>,
}

impl Messaging {
    /// The chain the caller's message joins and its pass in it. The caller's
    /// current turn began with one of Agent HUD's messages: the chain goes
    /// on. It began with the user's own words: a new chain, the first pass.
    /// `answers` is the message a reply answers. A message that may have
    /// been handed over (`unproven`) counts as received. In doubt neither
    /// limit loses (#721 review rounds 7, 8): among messages the turn's
    /// words match alike (sent as the user, only their words tell them
    /// apart), the chain is the newest one's, as ever; the pass is the
    /// highest among them; and the review rounds of every one of their
    /// chains count (`review_round`).
    pub(crate) fn next_pass(
        &self,
        caller: &Caller,
        host: &Host<'_>,
        answers: Option<&Message>,
    ) -> Pass {
        let received = self
            .journal
            .received(&caller.client, &caller.session_id)
            .collect::<Vec<_>>();
        let unproven = self
            .journal
            .unproven(&caller.client, &caller.session_id)
            .collect::<Vec<_>>();
        let fresh = Pass {
            chain: None,
            count: 1,
            also: Vec::new(),
        };
        if received.is_empty() && unproven.is_empty() {
            return fresh;
        }
        // Newest first: what was received, then what may have been.
        let candidates: Vec<&Message> = match transcript::current_prompt(host, caller) {
            Some(Some(prompt)) => received
                .iter()
                .chain(unproven.iter())
                .filter(|message| transcript::is_message(&prompt, message))
                .copied()
                .collect(),
            Some(None) => Vec::new(),
            // The transcript could not be read: without a sign of the user,
            // the message it answers, else the newest it received, goes on
            // counting; one that may have been handed over counts too.
            None => answers
                .or(received.first().copied())
                .into_iter()
                .chain(unproven.iter().copied())
                .collect(),
        };
        let Some(first) = candidates.first() else {
            return fresh;
        };
        let count = candidates.iter().map(|m| m.count).max().unwrap_or(0) + 1;
        let also = candidates
            .iter()
            .map(|m| m.chain.clone())
            .filter(|chain| *chain != first.chain)
            .collect();
        Pass {
            chain: Some(first.chain.clone()),
            count,
            also,
        }
    }
}
