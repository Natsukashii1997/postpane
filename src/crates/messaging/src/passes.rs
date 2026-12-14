//! The chain a message joins and its pass in it (#278, #721).
use super::*;

impl Messaging {
    /// The chain the caller's message joins and its pass in it. The caller's
    /// current turn began with one of Agent HUD's messages: the chain goes
    /// on. It began with the user's own words: a new chain, the first pass.
    /// `answers` is the message a reply answers. In doubt the pass is the
    /// higher, never the lower (#721 review round 7): among messages the
    /// turn's words match alike (sent as the user, only their words tell
    /// them apart), the highest pass; and a message that may have been
    /// handed over (`unproven`) counts as received.
    pub(crate) fn next_pass(
        &self,
        caller: &Caller,
        host: &Host<'_>,
        answers: Option<&Message>,
    ) -> (Option<String>, u32) {
        let received = self
            .journal
            .received(&caller.client, &caller.session_id)
            .collect::<Vec<_>>();
        let unproven = self
            .journal
            .unproven(&caller.client, &caller.session_id)
            .collect::<Vec<_>>();
        if received.is_empty() && unproven.is_empty() {
            return (None, 1);
        }
        fn highest(found: Vec<&Message>) -> Option<&Message> {
            found
                .into_iter()
                .reduce(|best, next| if next.count > best.count { next } else { best })
        }
        let parent = match transcript::current_prompt(host, caller) {
            Some(Some(prompt)) => highest(
                received
                    .iter()
                    .chain(unproven.iter())
                    .filter(|message| transcript::is_message(&prompt, message))
                    .copied()
                    .collect(),
            ),
            Some(None) => None,
            // The transcript could not be read: without a sign of the user,
            // the message it answers, else the newest it received, goes on
            // counting; one that may have been handed over at a higher pass
            // counts instead.
            None => highest(
                answers
                    .or(received.first().copied())
                    .into_iter()
                    .chain(unproven.iter().copied())
                    .collect(),
            ),
        };
        match parent {
            Some(parent) => (Some(parent.chain.clone()), parent.count + 1),
            None => (None, 1),
        }
    }
}
