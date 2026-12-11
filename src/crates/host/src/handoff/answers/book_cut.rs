//! An answer taken while its page had only the half of it (#669,
//! 2026-12-11): the machine slept as ChatGPT wrote, the page lost it midway,
//! and 1205 of 3534 characters went on the card as the answer. The extension
//! holds back what it knows to be cut off; what it does not know comes again
//! later under the same message id, longer, and sets the first right.
use super::{excerpt, Book, Handoff, Phase, Step, StepKind, REPLY_KEPT};
use agent_hud_runtime::l10n;

impl Book {
    /// The newest answer of `conversation`'s handoff came again as `message`,
    /// the same one, longer, and has not gone back yet: it is that answer,
    /// in the place of the half, and counts once. An ask to mend the half's
    /// last lines is waited on no more: the whole one's own are gone by.
    /// Gone back already, it stays as it went. Whether it was set right.
    pub fn filled_out(
        &mut self,
        conversation: &str,
        reply: &str,
        message: Option<&str>,
        now: i64,
    ) -> bool {
        let Some(handoff) = self.conversation_mut(conversation) else {
            return false;
        };
        let Some(message) = message.filter(|id| !id.is_empty()) else {
            return false;
        };
        let Some(at) = handoff.steps.iter().rposition(|s| {
            matches!(
                s.kind,
                StepKind::Reply | StepKind::Back | StepKind::Again | StepKind::Ask
            )
        }) else {
            return false;
        };
        let step = &handoff.steps[at];
        if step.kind != StepKind::Reply || step.key.as_deref() != Some(message) {
            return false;
        }
        let whole = excerpt(reply.trim(), REPLY_KEPT);
        let chars = |text: &str| text.chars().count();
        let (had, has) = (step.text.as_deref().map_or(0, chars), chars(&whole));
        if has <= had {
            return false;
        }
        let (points, verdict) = handoff.read(reply);
        let step = &mut handoff.steps[at];
        (step.text, step.points, step.verdict) = (Some(whole), points, verdict);
        handoff.gate.mending = None;
        let note = l10n::text(
            &format!("这封回信先收到的只是前半截（{had} 字，ChatGPT 页面中途断过线），已换成完整的（{has} 字），仍算一轮"),
            &format!("This answer first came as its first half only ({had} characters, its ChatGPT page cut off midway); it is whole now ({has}), still one review"),
        );
        handoff
            .steps
            .push(Step::new(now, StepKind::Work, Some(&note)).by_auto());
        handoff.enter(Phase::Replied, now);
        true
    }
}

impl Handoff {
    /// The points and the verdict of `reply`, an answer of its.
    pub(super) fn read(&self, reply: &str) -> (Vec<String>, Option<super::Verdict>) {
        let (points, verdict) = super::review(reply);
        // A 思维评审 answer's verdict is its last line or none (#209).
        if self.thinking() {
            return (
                points,
                super::exit(reply).ok().and_then(super::Exit::verdict),
            );
        }
        (points, verdict)
    }
}
