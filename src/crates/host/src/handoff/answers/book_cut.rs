//! An answer taken while its page had only the half of it (#669,
//! 2026-12-11): the machine slept as ChatGPT wrote, the page lost it midway,
//! and 1205 of 3534 characters went on the card as the answer. The extension
//! holds back what it knows to be cut off; what it does not know comes again
//! later, longer, and sets the first right. Under the same message id; or,
//! where the page names none (#673), as an answer to the same prompt that
//! begins as the first did.
use super::{excerpt, Book, Handoff, Phase, Step, StepKind, EXCERPT, REPLY_KEPT};
use agent_hud_runtime::l10n;

/// How a finished turn stands to the newest answer of its handoff.
enum Again {
    /// Another answer: taken, or not, as any.
    New,
    /// That answer, longer, not gone back yet (the step it is at): it sets
    /// the first right.
    Whole(usize),
    /// That answer again, or its start: nothing to take.
    Same,
    /// No id, not known to answer another prompt, and not known to be that
    /// answer set right (it begins otherwise, or its prompt is not known):
    /// not taken, and said so in the log.
    Unsure,
}

impl Book {
    /// A finished turn in `conversation`, `reply` as `message` answering
    /// prompt `prompt`, held to the newest answer of its handoff. That
    /// answer longer, not gone back yet, is set right in its place and
    /// counts once; an ask to mend the half's last lines is waited on no
    /// more: the whole one's own are gone by. `Some(true)`: set right;
    /// `Some(false)`: another answer, for the book to take or not; `None`:
    /// that answer again, or one not known apart from it, not taken.
    pub fn again(
        &mut self,
        conversation: &str,
        reply: &str,
        message: Option<&str>,
        prompt: Option<&str>,
        now: i64,
    ) -> Option<bool> {
        let Some(handoff) = self.conversation_mut(conversation) else {
            return Some(false);
        };
        let at = match handoff.held_to(reply, message, prompt) {
            Again::New => return Some(false),
            Again::Same => return None,
            Again::Unsure => {
                agent_hud_runtime::note!(
                    "Handoff {}: an answer with no message id (prompt {}) is not known to be the one taken, set right, or another; not taken",
                    handoff.id,
                    prompt.unwrap_or("?")
                );
                return None;
            }
            Again::Whole(at) => at,
        };
        let whole = excerpt(reply.trim(), REPLY_KEPT);
        let chars = |text: &str| text.chars().count();
        let had = handoff.steps[at].text.as_deref().map_or(0, chars);
        let has = chars(&whole);
        let (points, verdict) = handoff.read(reply);
        let step = &mut handoff.steps[at];
        (step.text, step.points, step.verdict) = (Some(whole), points, verdict);
        handoff.gate.mending = None;
        let note = l10n::text(
            &format!("这封回信先收到的只是前半截（{had} 字，ChatGPT 页面中途断过线），已换成完整的（{has} 字），仍算一轮"),
            &format!("This answer first came as its first half only ({had} characters, its ChatGPT page cut off midway); it is whole now ({has}), still one review"),
        );
        let mut correction = Step::new(now, StepKind::Work, Some(&note)).by_auto();
        if handoff.doer.as_deref() == Some("codex") {
            // The Work step already persists with this correction. Bind the
            // new identity to the answer and its position, never to wall time.
            let version = super::key(&format!("{:?}\n{}", step.key, reply.trim()));
            correction = correction.keyed(&format!("revision:{}_{version}", handoff.steps.len()));
        }
        handoff.steps.push(correction);
        handoff.enter(Phase::Replied, now);
        Some(true)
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

    /// How `reply`, as `message` answering prompt `prompt`, stands to its
    /// newest answer, no review asked since. With an id, by the id alone,
    /// as before #673. With none: by the prompt that answer answered (an
    /// ask to mend its last lines is another), and how it begins.
    fn held_to(&self, reply: &str, message: Option<&str>, prompt: Option<&str>) -> Again {
        let newest = self.steps.iter().rposition(|s| {
            matches!(
                s.kind,
                StepKind::Reply | StepKind::Back | StepKind::Again | StepKind::Ask
            )
        });
        let Some(newest) = newest.filter(|at| self.steps[*at].kind != StepKind::Ask) else {
            return Again::New;
        };
        let whole = excerpt(reply.trim(), REPLY_KEPT);
        if let Some(message) = message.filter(|id| !id.is_empty()) {
            let step = &self.steps[newest];
            let ours = step.kind == StepKind::Reply && step.key.as_deref() == Some(message);
            let had = step.text.as_deref().map_or(0, |t| t.chars().count());
            return match ours && whole.chars().count() > had {
                true => Again::Whole(newest),
                false => Again::New,
            };
        }
        let Some(taken) = self.steps[..=newest]
            .iter()
            .rposition(|s| s.kind == StepKind::Reply)
        else {
            return Again::New;
        };
        let had = self.steps[taken].text.as_deref().unwrap_or("");
        let answered = self.steps[..taken]
            .iter()
            .rev()
            .find(|s| matches!(s.kind, StepKind::Ask | StepKind::Format))
            .and_then(|s| s.asked_id.as_deref());
        let same_prompt = prompt
            .filter(|p| !p.is_empty())
            .zip(answered)
            .map(|(a, b)| a == b);
        // Asked to mend its last lines since, ChatGPT may answer that with
        // the same words: told apart by the prompt's id, or else its words
        // (`belongs::fits`), as before #673.
        let mended = self.steps[taken..]
            .iter()
            .any(|s| s.kind == StepKind::Format);
        if same_prompt == Some(false) || (mended && same_prompt.is_none()) {
            return Again::New;
        }
        // Its start again, or no telling past a start that was cut.
        let kept = start(had);
        if kept.starts_with(start(&whole)) || (kept != had && whole.starts_with(kept)) {
            return Again::Same;
        }
        let gone = newest != taken;
        match (whole.starts_with(kept), same_prompt, gone) {
            // Gone back already, it stays as it went.
            (true, _, true) => Again::Same,
            (true, Some(true), false) => Again::Whole(taken),
            // Its prompt the same or not known (#673 review PP673-P2-03).
            (_, _, false) => Again::Unsure,
            // Gone back already and begins otherwise: another answer.
            (false, _, true) => Again::New,
        }
    }
}

/// What `text`, as a step keeps it, holds of the answer: all of it, or its
/// start when it was cut (an ellipsis after `EXCERPT` or `REPLY_KEPT`
/// characters).
fn start(text: &str) -> &str {
    let count = text.chars().count();
    match text.strip_suffix('…') {
        Some(kept) if count == EXCERPT + 1 || count == REPLY_KEPT + 1 => kept,
        _ => text,
    }
}
