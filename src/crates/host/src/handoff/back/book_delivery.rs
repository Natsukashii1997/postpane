//! The receipt belongs to one letter. A poll can finish after a newer
//! review, a newer letter or a newer poll (#732).
use super::{Book, Delivery, Handoff, Phase, Step, StepKind};

impl Handoff {
    /// Update the exact step, but only the current letter owns the queue
    /// and the round trip. A pause or an end is not a new letter (#316).
    fn record_receipt(&mut self, prompt: &str, delivery: Delivery) -> Option<(StepKind, bool)> {
        let at = self
            .steps
            .iter()
            .rposition(|s| s.prompt.as_deref() == Some(prompt))?;
        let current = !self.steps[at + 1..].iter().any(|s| {
            matches!(
                s.kind,
                StepKind::Back
                    | StepKind::Again
                    | StepKind::Ask
                    | StepKind::Format
                    | StepKind::Reply
            )
        });
        let step = &mut self.steps[at];
        let previous = step.delivery?;
        if previous == delivery
            || previous == Delivery::Started
            || previous.gave_up()
            || delivery == Delivery::Waiting
        {
            return None;
        }
        step.delivery = Some(delivery);
        Some((step.kind, current))
    }
}

impl Book {
    /// Queued words taken: the wait for the session begins then (#257).
    pub fn delivery(&mut self, id: &str, prompt: &str, delivery: Delivery, now: i64) -> bool {
        let Some(h) = self.get_mut(id) else {
            return false;
        };
        let Some((_, current)) = h.record_receipt(prompt, delivery) else {
            return false;
        };
        if current {
            if h.queued_at.take().is_some() {
                h.phase_at = now;
            }
            h.updated_at = now;
        }
        true
    }

    /// A letter given up while still current goes back to the person.
    pub fn undelivered(
        &mut self,
        id: &str,
        prompt: &str,
        delivery: Delivery,
        reason: &str,
        now: i64,
    ) -> bool {
        let Some(h) = self.get_mut(id) else {
            return false;
        };
        let Some((kind, current)) = h.record_receipt(prompt, delivery) else {
            return false;
        };
        if !current {
            return true;
        }
        h.updated_at = now;
        if !h.live() {
            h.steps
                .push(Step::new(now, StepKind::Fail, Some(reason)).by_auto());
            return true;
        }
        h.queued_at = None;
        if kind == StepKind::Back && h.phase == Phase::Returned {
            h.enter(Phase::Replied, now);
        }
        if !self.stop(id, reason, true, now) {
            if let Some(h) = self.live_mut(id) {
                h.steps.push(Step::new(now, StepKind::Fail, Some(reason)));
            }
        }
        true
    }
}
