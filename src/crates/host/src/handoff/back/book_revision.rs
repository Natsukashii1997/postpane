//! Identity of one accepted copy of an answer. Older in-flight / persisted
//! answers keep their original ids. Only a replacement before the Back step
//! is a new version (#669); a repeated DOM observation is not a replacement.
use super::{Book, Delivery, Handoff, Step, StepKind};
use agent_hud_runtime::l10n;

const UNKNOWN: &str = "codex-unconfirmed";

impl Handoff {
    pub(super) fn back_base(&self, kind: StepKind, at: usize) -> String {
        let letter = if kind == StepKind::Again { 'a' } else { 'b' };
        let base = format!("{}-{letter}{at}", self.id);
        if kind != StepKind::Back || self.doer.as_deref() != Some("codex") {
            return base;
        }
        self.steps
            .iter()
            .skip(at + 1)
            .rev()
            .filter(|s| s.kind == StepKind::Work)
            .find_map(|s| s.key.as_deref()?.strip_prefix("revision:"))
            .map_or_else(|| base.clone(), |rev| format!("{base}-v{rev}"))
    }
    pub fn same_back(&self, original: &Self) -> bool {
        self.live()
            && self.id == original.id
            && self.doer == original.doer
            && self.claude_session == original.claude_session
            && self.prompt_for(StepKind::Back) == original.prompt_for(StepKind::Back)
            && self.last_reply().map(|r| &r.key) == original.last_reply().map(|r| &r.key)
            && self.answer() == original.answer()
    }
    pub fn back_unknown(&self) -> bool {
        self.steps
            .iter()
            .rev()
            .take_while(|s| !matches!(s.kind, StepKind::Reply | StepKind::Ask))
            .any(|s| s.kind == StepKind::Fail && s.key.as_deref() == Some(UNKNOWN))
    }
}

impl Book {
    // No new wire state: retain Uncertain in the platform journal and mark a
    // failed confirmation, never a Back, Returned, queued, or passed step.
    pub fn uncertain_back(&mut self, id: &str, prompt: &str, now: i64) -> bool {
        let Some(h) = self.live_mut(id) else {
            return false;
        };
        if h.back_unknown() {
            return false;
        }
        let text=l10n::text(
            "回信交给 Codex 后未确认是否送达，已保留原文，未自动重发。请先核对原会话。",
            "Delivery to Codex is unconfirmed. The answer is saved. Check the original session before acting; nothing was resent.");
        let mut failed = Step::new(now, StepKind::Fail, Some(&text))
            .by_auto()
            .keyed(UNKNOWN);
        failed.prompt = Some(prompt.to_owned());
        h.steps.push(failed);
        h.updated_at = now;
        self.stop(id, &text, true, now);
        true
    }

    pub fn recorded_back(
        &mut self,
        original: &Handoff,
        text: &str,
        prompt: &str,
        auto: bool,
        state: Delivery,
        now: i64,
    ) -> bool {
        let id = &original.id;
        if !self.get(id).is_some_and(|h| h.same_back(original))
            || !self.returned(id, StepKind::Back, text, prompt, auto, now)
        {
            return false;
        }
        if state != Delivery::Waiting {
            self.delivery(id, prompt, state, now);
        }
        true
    }
}
