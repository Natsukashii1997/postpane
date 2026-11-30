//! Which way the paper plane flies between the sidebar's marks for a
//! handoff's newest steps (#171, #282).
use crate::extension::Flight;
use crate::handoff::book::{Step, StepKind};

/// Which way a letter flies between the two marks on the sidebar (#171).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Toss {
    /// The words reached ChatGPT.
    ToChatGPT,
    /// ChatGPT answered.
    ToClaude,
    /// Words for ChatGPT could not be sent: it falls halfway.
    FallsToChatGPT,
    /// ChatGPT's answer could not go back to Claude: it falls halfway.
    FallsToClaude,
}

impl Toss {
    /// The letter between ChatGPT and the doer's mark (#282: Codex's when
    /// Codex does the work).
    pub(super) fn flight(self, id: &str, doer: &str) -> Flight {
        let to_chatgpt = matches!(self, Self::ToChatGPT | Self::FallsToChatGPT);
        let (from, to) = if to_chatgpt {
            (doer, "chatgpt")
        } else {
            ("chatgpt", doer)
        };
        Flight {
            lane: format!("relay:{id}:{from}"),
            from: from.into(),
            to: to.into(),
            // Around the notch the doer stands on the left either way.
            from_left: to_chatgpt,
            arrives: false,
            falls: matches!(self, Self::FallsToChatGPT | Self::FallsToClaude),
        }
    }
}

/// The letter for a handoff's steps after the first `seen`: the latest step
/// that moved words decides. A failure falls on the way the words were
/// going: back to Claude after a reply, to ChatGPT otherwise; one after
/// ChatGPT already had the words (it did not answer) flies nothing.
pub(crate) fn toss(steps: &[Step], seen: usize) -> Option<Toss> {
    let moved = |kind: StepKind| matches!(kind, StepKind::Ask | StepKind::Reply | StepKind::Fail);
    let at = (seen..steps.len())
        .rev()
        .find(|&at| moved(steps[at].kind))?;
    match steps[at].kind {
        StepKind::Ask => Some(Toss::ToChatGPT),
        StepKind::Reply => Some(Toss::ToClaude),
        _ => match steps[..at].iter().rev().map(|step| step.kind).find(|kind| {
            matches!(
                kind,
                StepKind::Work | StepKind::Ask | StepKind::Reply | StepKind::Back | StepKind::Again
            )
        }) {
            Some(StepKind::Reply) => Some(Toss::FallsToClaude),
            Some(StepKind::Ask) => None,
            _ => Some(Toss::FallsToChatGPT),
        },
    }
}
