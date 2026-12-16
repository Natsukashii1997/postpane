//! Sending one message: checked, journaled before any client is asked, and
//! read back or withdrawn by its request identity.
use super::journal::{digest, read_attempt, write_attempt, Attempt};
use super::*;
use std::{fs, sync::PoisonError};

impl LocalClients {
    pub fn send(&self, request: SendRequest) -> Result<Receipt> {
        self.send_at(request, SystemTime::now())
    }
    /// Whether `request` would be refused before anything is handed over:
    /// the same checks `send` makes first, with nothing written. A caller
    /// that must undo something to send (a replacement taking back older
    /// words) asks this first (#721).
    pub fn check(&self, request: &SendRequest) -> Result<()> {
        validate(request)?;
        self.target_of(request)?;
        self.check_client(request, SystemTime::now())
    }
    fn target_of(&self, request: &SendRequest) -> Result<SessionTarget> {
        self.targets
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .find(|target| {
                target.provider == request.provider
                    && (target.session_id == request.session_id
                        || (request.provider == Provider::Antigravity
                            && antigravity_cascade_id(&target.session_id)
                                == antigravity_cascade_id(&request.session_id)))
                    && target.parent_id.is_none()
            })
            .cloned()
            .ok_or_else(|| Failure::Unavailable("Unknown or child session target".into()))
    }
    fn check_client(&self, request: &SendRequest, now: SystemTime) -> Result<()> {
        if request.provider == Provider::Claude {
            ClaudeChannel::new(self.paths.claude_channel.clone()).check_request(request, now)?;
        }
        if request.provider == Provider::DeepSeek {
            self.deepseek()?.check_request(request, now)?;
        }
        Ok(())
    }
    pub fn send_at(&self, request: SendRequest, now: SystemTime) -> Result<Receipt> {
        self.submit(request, now, None, || None)
    }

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
        if request.provider != Provider::Codex
            || request.operation != Operation::Enqueue
            || request.expected_turn_id.is_some()
            || !valid_name(turn)
        {
            return Err(Failure::InvalidInput("Codex review origin".into()));
        }
        self.submit(request, SystemTime::now(), Some(turn), offer)
    }
    fn submit(
        &self,
        request: SendRequest,
        now: SystemTime,
        origin: Option<&str>,
        offer: impl FnOnce() -> Option<bool>,
    ) -> Result<Receipt> {
        validate(&request)?;
        let gate = self.gate(request.provider, &request.session_id);
        let _guard = gate
            .lock()
            .map_err(|_| Failure::Unavailable("session gate".into()))?;
        let fingerprint =
            digest(&serde_json::to_vec(&request).map_err(|e| Failure::Protocol(e.to_string()))?);
        let file = self.attempt_path(request.provider, &request.session_id, &request.request_id);
        if let Some(attempt) = read_attempt(&file)? {
            if attempt.fingerprint != fingerprint {
                return Err(Failure::IdentityConflict);
            }
            // An entry that failed only this availability check, before any
            // queue write, is a proven non-send: only that one may be retried
            // under its original identity.
            if attempt.receipt.provider == Provider::Claude
                && attempt.receipt.state == DeliveryState::Failed
                && attempt.receipt.reason
                    == Some(Failure::Unavailable(claude::UNAVAILABLE_REASON.into()).to_string())
            {
                fs::remove_file(&file)?;
            } else {
                return self.refresh_receipt(attempt, &file, now);
            }
        }
        let target = self.target_of(&request)?;
        if origin.is_some() && target.thread_id.as_ref() != Some(&request.session_id) {
            return Err(Failure::InvalidInput("Codex review thread".into()));
        }
        self.check_client(&request, now)?;
        let mut receipt = Receipt {
            provider: request.provider,
            session_id: request.session_id.clone(),
            thread_id: target.thread_id.clone(),
            request_id: request.request_id.clone(),
            client_request_id: format!("agent-hud:{}", request.request_id),
            turn_id: None,
            owner_client_id: None,
            state: DeliveryState::Uncertain,
            at_ms: millis(now),
            reason: Some("Submission attempt recorded; no acceptance confirmed".into()),
        };
        // Persist before any mutation. A crash can leave an uncertain attempt, never a
        // fresh send with the same identity. The journal intentionally stores no text.
        let mut attempt = Attempt {
            fingerprint,
            receipt: receipt.clone(),
        };
        write_attempt(&file, &attempt, true)?;
        {
            let mut stop = self
                .stop_after_record
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            if stop.as_deref() == Some(request.request_id.as_str()) {
                *stop = None;
                return Err(Failure::Unavailable(
                    "Stopped after recording (test)".into(),
                ));
            }
        }
        let sent = match request.provider {
            Provider::Claude => ClaudeChannel::new(self.paths.claude_channel.clone())
                .leave(&request, now)
                .map(|state| {
                    receipt.state = state;
                    receipt.reason = None;
                    receipt.clone()
                }),
            Provider::Codex => match origin {
                Some(turn) => match offer() {
                    Some(true) => {
                        receipt.turn_id = Some(turn.to_owned());
                        receipt.owner_client_id = Some("relay_receive".into());
                        receipt.state = DeliveryState::Steered;
                        receipt.reason = None;
                        Ok(receipt.clone())
                    }
                    Some(false) => Err(Failure::AcceptanceUncertain),
                    None => codex::deliver_reply(
                        self.codex.as_ref(),
                        &self.paths.codex_data,
                        &target,
                        &request,
                        turn,
                        self.timeout,
                    ),
                },
                None => self
                    .codex
                    .deliver(&self.paths.codex_data, &target, &request, self.timeout),
            },
            Provider::Antigravity => self.antigravity.deliver(&target, &request, self.timeout),
            Provider::DeepSeek => self
                .deepseek()
                .and_then(|channel| channel.leave(&request, now))
                .map(|state| {
                    receipt.state = state;
                    receipt.reason = None;
                    receipt.clone()
                }),
        };
        match sent {
            Ok(value) => {
                receipt = value;
            }
            Err(error) => {
                receipt.state = if error == Failure::AcceptanceUncertain {
                    DeliveryState::Uncertain
                } else {
                    DeliveryState::Failed
                };
                receipt.reason = Some(error.to_string());
            }
        }
        attempt.receipt = receipt.clone();
        // The transport has already been called. If recording its result fails,
        // we cannot safely report a refusal: a recipient may have taken it.
        // The initial journal entry was written as uncertain before the call.
        let lost = self
            .lose_outcome
            .swap(false, std::sync::atomic::Ordering::SeqCst);
        if lost || write_attempt(&file, &attempt, false).is_err() {
            receipt.state = DeliveryState::Uncertain;
            receipt.reason =
                Some("Submission outcome could not be saved; do not retry automatically".into());
        }
        Ok(receipt)
    }
    pub fn receipt(
        &self,
        provider: Provider,
        session_id: &str,
        request_id: &str,
    ) -> Result<Option<Receipt>> {
        if !(valid_name(session_id) || valid_session_id(provider, session_id))
            || !valid_name(request_id)
        {
            return Err(Failure::InvalidInput("identity".into()));
        }
        let gate = self.gate(provider, session_id);
        let _guard = gate.lock().unwrap_or_else(PoisonError::into_inner);
        let file = self.attempt_path(provider, session_id, request_id);
        read_attempt(&file)?
            .map(|attempt| self.refresh_receipt(attempt, &file, SystemTime::now()))
            .transpose()
    }
    pub fn cancel(
        &self,
        provider: Provider,
        session_id: &str,
        request_id: &str,
    ) -> Result<Receipt> {
        if !(valid_name(session_id) || valid_session_id(provider, session_id))
            || !valid_name(request_id)
        {
            return Err(Failure::InvalidInput("identity".into()));
        }
        let gate = self.gate(provider, session_id);
        let _guard = gate.lock().unwrap_or_else(PoisonError::into_inner);
        let file = self.attempt_path(provider, session_id, request_id);
        let mut attempt =
            read_attempt(&file)?.ok_or_else(|| Failure::Unavailable("Unknown request".into()))?;
        attempt.receipt.state = match provider {
            Provider::Claude => ClaudeChannel::new(self.paths.claude_channel.clone())
                .cancel(session_id, request_id)?,
            Provider::DeepSeek => self.deepseek()?.cancel(session_id, request_id)?,
            Provider::Codex | Provider::Antigravity => {
                return Err(Failure::Unsupported("Accepted Codex input cannot be withdrawn; interrupt its exact current turn with a new request identity".into()));
            }
        };
        write_attempt(&file, &attempt, false)?;
        Ok(attempt.receipt)
    }
    /// The session's gate: sends, reads and withdrawals of one session go
    /// one at a time, in order. Only callers keep a gate alive; one no one
    /// holds is dropped when a new gate is made, so the map stays as small
    /// as the sessions in use, and a held gate is never replaced.
    pub(super) fn gate(&self, provider: Provider, session: &str) -> Arc<Mutex<()>> {
        let mut gates = self.gates.lock().unwrap_or_else(PoisonError::into_inner);
        let key = format!("{provider:?}:{session}");
        if let Some(gate) = gates.get(&key).and_then(Weak::upgrade) {
            return gate;
        }
        gates.retain(|_, gate| gate.strong_count() > 0);
        let gate = Arc::new(Mutex::new(()));
        gates.insert(key, Arc::downgrade(&gate));
        gate
    }
    fn deepseek(&self) -> Result<&DeepSeekChannel> {
        self.deepseek
            .as_ref()
            .ok_or_else(|| Failure::Unavailable(deepseek::UNAVAILABLE_REASON.into()))
    }
}

fn validate(request: &SendRequest) -> Result<()> {
    if !valid_session_id(request.provider, &request.session_id)
        || !valid_name(&request.request_id)
        || (request.operation != Operation::Interrupt && request.text.trim().is_empty())
        || request.text.len() > 1024 * 1024
    {
        return Err(Failure::InvalidInput("session/request/text".into()));
    }
    if request.operation == Operation::Steer
        && request
            .expected_turn_id
            .as_deref()
            .is_none_or(|id| id.trim().is_empty())
    {
        return Err(Failure::InvalidInput(
            "steer requires expectedTurnId".into(),
        ));
    }
    Ok(())
}
