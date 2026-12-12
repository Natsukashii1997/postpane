//! Words the page drew as a prompt, so known as gone in, and that ChatGPT
//! never had (#669, 2026-12-11): chatgpt.com draws a prompt before its
//! request is out, and takes it down when that fails, the words back in the
//! box. Their answer was waited for half an hour. A read that finds an
//! earlier prompt of the handoff's to be the conversation's newest raises
//! the doubt; the words are then looked for as ones never known to have gone
//! in are (`book_finding.rs`), in a page loaded again, and only found
//! absent there did they not go.
use super::unsure::{Heard, Pending, TAG_CLOSE, TAG_OPEN};
use super::{Book, Cause, Handoff, Phase, Step, StepKind};

/// Words doubted: the request they went as, and the prompt before them.
#[derive(Clone, Debug, PartialEq)]
pub struct Doubt {
    request: String,
    after: String,
    /// The extension was asked to look: only then does a word of them being
    /// absent count; one late of an earlier look is not about this.
    asked: bool,
    /// A look found them there: the page is behind them (#699).
    there: bool,
    /// The last look's number (#701), as `Gate::looked` counts them.
    looks: u32,
    /// Looks for them out (#701).
    out: super::unsure::Looks,
}

/// The request the words of a step are named by, when they are.
fn named(text: &str) -> Option<&str> {
    let first = text.lines().next()?;
    first.strip_prefix(TAG_OPEN)?.strip_suffix(TAG_CLOSE)
}

impl Handoff {
    /// The request its last words, known to have gone in, went as, while
    /// their answer is waited for.
    fn waited_for(&self) -> Option<&str> {
        let waits = self.live() && matches!(self.phase, Phase::Delivered | Phase::Working);
        let asked = self.last_asked().filter(|_| waits && !self.unsure())?;
        named(asked.text.as_deref()?)
    }
}

impl Book {
    /// `newest` is the newest prompt on the page of `id`'s conversation:
    /// one of its own from before its last words, these may not be there.
    /// Whether it counts as the page behind them (#699): the first time it
    /// is seen, and after a look found them there; not while no look has
    /// (round 1 P2-01: one out may yet find them absent; round 2 P1-02: one
    /// that could not read found nothing). Each other time they are looked
    /// for again.
    pub fn doubt(&mut self, id: &str, newest: &str) -> bool {
        let Some(handoff) = self.get_mut(id) else {
            return false;
        };
        let Some(request) = handoff.waited_for().map(str::to_owned) else {
            return false;
        };
        let asked = |s: &&Step| matches!(s.kind, StepKind::Ask | StepKind::Format);
        let mut before = handoff.steps.iter().rev().filter(asked).skip(1);
        if !before.any(|s| s.asked_id.as_deref() == Some(newest)) {
            return false;
        }
        let same = |d: &&Doubt| d.request == request;
        let kept = handoff.gate.doubted.take().filter(|d| same(&d));
        let seen = kept.as_ref().map(|d| d.there);
        handoff.gate.doubted = Some(match kept {
            Some(doubt) if doubt.there => doubt,
            Some(doubt) => Doubt {
                after: newest.to_owned(),
                asked: false,
                ..doubt
            },
            None => Doubt {
                request,
                after: newest.to_owned(),
                asked: false,
                there: false,
                looks: 0,
                out: Default::default(),
            },
        });
        seen != Some(false)
    }
    /// The words to look for for a doubt, each once: its conversation, their
    /// request, the prompt before them and the look's number, counted on
    /// the handoff (`Gate::looked`); the caller keeps the book before they go.
    pub fn doubted(&mut self) -> Vec<(String, String, String, u32)> {
        let due = |handoff: &mut Handoff| {
            let doubt = handoff.gate.doubted.take().filter(|d| !d.asked)?;
            let still = handoff.waited_for() == Some(doubt.request.as_str());
            let conversation = handoff.chatgpt_conversation.clone().filter(|_| still)?;
            handoff.gate.looked += 1;
            let looks = handoff.gate.looked;
            let mut out = doubt.out.clone();
            out.sent(looks);
            let look = (
                conversation,
                doubt.request.clone(),
                doubt.after.clone(),
                looks,
            );
            handoff.gate.doubted = Some(Doubt {
                asked: true,
                looks,
                out,
                ..doubt
            });
            Some(look)
        };
        let doubts = |h: &&mut Handoff| h.gate.doubted.as_ref().is_some_and(|d| !d.asked);
        self.list
            .iter_mut()
            .filter(doubts)
            .filter_map(due)
            .collect()
    }
    /// Look `look` for the doubted words asked as `request` never reached
    /// the extension: not out, so nothing waits on it; its number, kept in
    /// `Gate::looked`, does not come again (#701, review of #704 round 4).
    pub fn doubt_unsent(&mut self, request: &str, look: u32) {
        let id = request.rsplit_once('~').map_or("", |(id, _)| id);
        let doubt = self.live_mut(id).and_then(|h| h.gate.doubted.as_mut());
        if let Some(doubt) = doubt.filter(|d| d.request == request) {
            doubt.out.unsent(look);
        }
    }
    /// The look for the doubted words of `id`, asked as `request` in
    /// `conversation`, has its answer (`outcome`, of look `look`): none when
    /// no look for them is out, or they are no longer waited on; else
    /// whether they did not go. Found there by any look, they stay there
    /// (#699 round 3 P1-03, #701); absent holds as `book_looks.rs` says
    /// (review of #704 round 1 P1-01); a look that could not read leaves it
    /// as it was (#699 round 2 P1-02).
    pub fn doubt_settled(
        &mut self,
        id: &str,
        conversation: &str,
        request: &str,
        (outcome, look): (&str, Option<u32>),
    ) -> Option<bool> {
        let handoff = self.get_mut(id)?;
        // Answered while a read made the look due again: still its look.
        let looked = |d: &mut Doubt| d.request == request && (d.asked || d.looks > 0);
        let mut doubt = handoff.gate.doubted.take_if(looked)?;
        let ours = handoff.chatgpt_conversation.as_deref() == Some(conversation)
            && handoff.waited_for() == Some(request);
        if !ours {
            return None;
        }
        let heard = doubt.out.heard(look, outcome, doubt.looks);
        if heard == Heard::Absent && !doubt.there {
            return Some(true);
        }
        doubt.there |= heard == Heard::There;
        handoff.gate.doubted = Some(doubt);
        Some(false)
    }
    /// The words asked as `request`, `id`'s last, are not in the
    /// conversation: they did not go, and their answer is not waited for. A
    /// stop made waiting for it no longer holds. PostPane's ask to mend the
    /// last lines goes once more (`note`), or not again (`twice`), as when
    /// send was never pressed (#528, #544); a review is as before it was
    /// asked, and its session is told to send it again (`absent`, #524).
    pub fn vanished(
        &mut self,
        id: &str,
        request: &str,
        (note, twice, absent): (&str, &str, &str),
        now: i64,
    ) -> bool {
        let Some(handoff) = self
            .live_mut(id)
            .filter(|h| h.waited_for() == Some(request))
        else {
            return false;
        };
        let asked = |s: &Step| matches!(s.kind, StepKind::Ask | StepKind::Format);
        let Some(step) = handoff.steps.iter_mut().rfind(|s| asked(s)) else {
            return false;
        };
        // No prompt of the conversation's: what is looked for next is
        // looked for past the one before.
        step.asked_id = None;
        if step.kind == StepKind::Format {
            handoff.gate.mending = Some(Pending {
                request: request.to_owned(),
                ..Pending::default()
            });
            handoff.resume_for_ask(now);
            return self.mending_not_sent(id, request, note, now)
                || self.mending_never_sent(id, request, twice, now);
        }
        // Kept in its place, the steps being told of by theirs; no review.
        (step.kind, step.key) = (StepKind::Work, None);
        handoff.rounds = handoff.rounds.saturating_sub(1);
        handoff.enter(Phase::Returned, now);
        let step = Step::new(now, StepKind::Work, Some(absent)).by_auto();
        handoff.steps.push(step.caused(Cause::Absent));
        handoff.resume_for_ask(now);
        true
    }
}
