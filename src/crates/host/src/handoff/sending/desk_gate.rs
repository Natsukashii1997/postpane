//! The one gate before words go to ChatGPT, and the one reading of what
//! became of them after (#444 review round 7): the four ways words go — a
//! review's next round, a new conversation, a named one, the ask to mend
//! last lines — once each judged for themselves whether they may go and how
//! to book what came back, and every one that judged alone missed a case.
use super::{Desk, Lines};
use crate::handoff::{driver::ListenerWait, guard};

/// What sending reported: in, with ChatGPT's id of the prompt when the page
/// showed it, or not known (`SendFailed::Unsure`).
pub(super) enum Sent {
    Sure(Option<String>),
    Unsure(String),
}

/// What is booked: in, or never known to have gone in, and why.
pub(super) enum Delivery {
    Sure(Option<String>),
    Unsure(String),
}

/// Which held-conversation checks apply before sending.
pub(super) enum Check<'a> {
    /// A next review round must wait for its own answer and other writing.
    Next { id: &'a str, conversation: &'a str },
    /// A format mend answers this handoff's just-returned answer, so only
    /// other writing must hold it back.
    Mend { id: &'a str, conversation: &'a str },
}

impl Desk {
    /// Whether words may go now, else why not. First what the extension is
    /// telling now is told (`settle`, never held while sending), then all it
    /// told is booked: a listener behind refuses for now, one broken until
    /// PostPane restarts. `Next` checks both its pending review and another
    /// answer being written (#507 review P1-04). `Mend` skips the pending
    /// review because it is mending that review's returned answer, but must
    /// still check other writing (#444 review round 7 P1-07). On a writing
    /// refusal, reread the conversation so a beginning heard with no end
    /// does not hold the same words the next time. `None` checks neither.
    pub(super) fn send_gate(
        &self,
        lines: &dyn Lines,
        check: Option<Check<'_>>,
        now: i64,
    ) -> Result<(), String> {
        lines.settle();
        match self.wait_for_listener() {
            ListenerWait::Ready => {}
            ListenerWait::Behind => return Err(guard::listener_busy()),
            ListenerWait::Broken => return Err(guard::listener_broken()),
        }
        let Some(check) = check else {
            return Ok(());
        };
        let (id, conversation, check_in_flight) = match check {
            Check::Next { id, conversation } => (id, conversation, true),
            Check::Mend { id, conversation } => (id, conversation, false),
        };
        let handoff = self.lock().get(id).cloned();
        let Some(handoff) = handoff else {
            return Ok(());
        };
        if check_in_flight && handoff.in_flight() {
            return Err(guard::still_waiting());
        }
        if handoff.writing(now) {
            if let Err(error) = lines.reread(conversation) {
                agent_hud_runtime::note!("{error}");
            }
            return Err(guard::writing_other());
        }
        Ok(())
    }

    /// What became of words sent, for all four ways alike: in only when the
    /// send said so and everything the extension told before is booked.
    pub(super) fn delivery(&self, sent: Sent) -> Delivery {
        let asked_id = match sent {
            Sent::Unsure(error) => return Delivery::Unsure(error),
            Sent::Sure(asked_id) => asked_id,
        };
        match self.wait_for_listener() {
            ListenerWait::Ready => Delivery::Sure(asked_id),
            ListenerWait::Behind => Delivery::Unsure(guard::listener_behind()),
            ListenerWait::Broken => Delivery::Unsure(guard::listener_broken()),
        }
    }
}
