//! A single durable attempt covers local receipt, conditional steering and queueing.
use super::*;

impl LocalClients {
    /// A formal reply retains the queue request as its durable identity.
    /// The calling turn is a transient routing hint, never a second attempt.
    pub fn send_codex_reply(&self, request: SendRequest, turn: &str) -> Result<Receipt> {
        self.offer_codex_reply(request, turn, || None)
    }
    /// The receiver runs only after the durable attempt has been recorded.
    /// None: no text left. Some(false): claimed, acknowledgement unknown.
    pub fn offer_codex_reply(
        &self,
        request: SendRequest,
        turn: &str,
        offer: impl FnOnce() -> Option<bool>,
    ) -> Result<Receipt> {
        self.offer_current_codex_reply(request, Some(turn), offer, || true)
    }

    /// A corrected answer can supersede the offered one while the caller waits.
    /// Without a known originating turn, only the queue is eligible.
    pub fn offer_current_codex_reply(
        &self,
        request: SendRequest,
        origin: Option<&str>,
        offer: impl FnOnce() -> Option<bool>,
        current: impl Fn() -> bool,
    ) -> Result<Receipt> {
        if request.provider != Provider::Codex
            || request.operation != Operation::Enqueue
            || request.expected_turn_id.is_some()
            || origin.is_some_and(|turn| !valid_name(turn))
        {
            return Err(Failure::InvalidInput("Codex review origin".into()));
        }
        // Once a check fails, even a transient lookup failure must not let
        // the same attempt take another route as a transport refusal.
        let valid = std::cell::Cell::new(true);
        let still_current = || {
            valid.set(valid.get() && current());
            valid.get()
        };
        self.submit(
            request,
            SystemTime::now(),
            origin,
            offer,
            Some(&still_current),
        )
    }
}
