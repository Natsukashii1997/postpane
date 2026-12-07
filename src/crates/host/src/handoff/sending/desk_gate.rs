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

impl Desk {
    /// Whether words may go now, else why not. First what the extension is
    /// telling now is told (`settle`, never held while sending), then all it
    /// told is booked: a listener behind refuses for now, one broken until
    /// PostPane restarts. With `held` (a review's next round): its review
    /// with ChatGPT still, and other words would take its answer; or another
    /// answer is being written there (#507 review P1-04), and the
    /// conversation is read again, so a beginning heard with no end does not
    /// hold the same words the next time.
    pub(super) fn send_gate(
        &self,
        lines: &dyn Lines,
        held: Option<(&str, &str)>,
        now: i64,
    ) -> Result<(), String> {
        lines.settle();
        match self.wait_for_listener() {
            ListenerWait::Ready => {}
            ListenerWait::Behind => return Err(guard::listener_busy()),
            ListenerWait::Broken => return Err(guard::listener_broken()),
        }
        let Some((id, conversation)) = held else {
            return Ok(());
        };
        let handoff = self.lock().get(id).cloned();
        let Some(handoff) = handoff else {
            return Ok(());
        };
        if handoff.in_flight() {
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
