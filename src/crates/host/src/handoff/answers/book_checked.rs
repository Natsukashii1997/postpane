//! An answer whose last lines do not hold is, more often than not, one
//! ChatGPT had not finished (#669): its stop button goes for a moment while
//! it works on, or the page lost its connection, and what stood there was
//! taken. Of the 31 asks to mend an answer's last lines with a shadow read of
//! that answer (by 2026-12-11), 20 went out into one still being written; on
//! 12-11 one broke the review it was about off. So the conversation
//! is read in a page loaded again before ChatGPT is asked to mend anything.
//! Still writing, the half is no answer and is waited on; gone wrong, the
//! wait ends saying so; the same there, it is the answer, and is mended.
use super::super::super::reread::{AGAIN_MS, RETRY_MS};
use super::super::{Book, Handoff, Phase, StepKind};
use super::Reading;

/// How often a read that tells nothing is asked again before the answer is
/// taken as it stands, as it was before there was this check.
const CHECKS_MOST: u32 = 3;

/// The check of an answer: which, when it was last asked, how often.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Check {
    /// The answer's step and length: a longer one is checked anew. Not its
    /// message id, which the page may not name.
    answer: (Option<usize>, usize),
    asked: i64,
    times: u32,
    whole: bool,
}

/// What is to be done of an answer to be mended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Checked {
    /// It is whole, or cannot be told: mend it.
    Whole,
    /// Ask for a read of the page loaded again now.
    Ask,
    /// Not yet.
    Wait,
}

impl Handoff {
    fn answer_id(&self) -> (Option<usize>, usize) {
        let at = self.steps.iter().rposition(|s| s.kind == StepKind::Reply);
        let text = at.and_then(|at| self.steps[at].text.as_deref());
        (at, text.map_or(0, |text| text.chars().count()))
    }
}

impl Book {
    /// Whether `id`'s newest answer may be mended now. `Ask` counts as asked.
    pub fn check(&mut self, id: &str, now: i64) -> Checked {
        let Some(handoff) = self.live_mut(id) else {
            return Checked::Wait;
        };
        let answer = handoff.answer_id();
        let check = handoff.gate.check.get_or_insert_with(Check::default);
        if check.answer != answer {
            *check = Check {
                answer,
                // A stop button gone for a moment is back by then.
                asked: now - AGAIN_MS + RETRY_MS,
                ..Check::default()
            };
        }
        if check.whole {
            return Checked::Whole;
        }
        if now - check.asked < AGAIN_MS {
            return Checked::Wait;
        }
        if check.times >= CHECKS_MOST {
            return Checked::Whole;
        }
        (check.asked, check.times) = (now, check.times + 1);
        Checked::Ask
    }
    /// The page of `id`'s conversation, loaded again for its check, was read
    /// with `outcome`. Whether the card changed.
    pub fn checked(&mut self, id: &str, outcome: &str, note: &str, now: i64) -> bool {
        let Some(handoff) = self.live_mut(id).filter(|h| h.phase == Phase::Replied) else {
            return false;
        };
        let answer = handoff.answer_id();
        let Some(check) = handoff.gate.check.as_mut() else {
            return false;
        };
        if check.answer != answer || check.times == 0 || check.whole {
            return false;
        }
        match outcome {
            // Told again by the fresh page: longer, it took the half's place
            // already (`filled_out`) and is checked as that.
            "told" => {
                check.whole = true;
                false
            }
            "streaming" | "failed" => handoff.take_back(outcome == "failed", note, now),
            _ => false,
        }
    }
}

impl Handoff {
    /// The newest answer is none: ChatGPT is at it still, or `failed`. It
    /// counts for no review, and its step, kept in its place, says what it
    /// was; the wait for the answer begins again (that it failed is kept by
    /// `reread_result`, which hears the same read next).
    fn take_back(&mut self, failed: bool, note: &str, now: i64) -> bool {
        let Some(step) = self.steps.iter_mut().rfind(|s| s.kind == StepKind::Reply) else {
            return false;
        };
        (step.kind, step.key, step.verdict) = (StepKind::Work, None, None);
        step.points.clear();
        step.text = Some(note.to_owned());
        self.gate.check = None;
        self.enter(
            if failed {
                Phase::Delivered
            } else {
                Phase::Working
            },
            now,
        );
        self.gate.rereading = Reading {
            epoch: now,
            streamed: if failed { 0 } else { now },
            ..Reading::default()
        };
        true
    }
}
