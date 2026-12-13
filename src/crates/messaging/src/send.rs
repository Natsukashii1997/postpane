//! `send_message`, and the chain and pass a message joins.
use super::*;

impl Messaging {
    pub(crate) fn send(
        &mut self,
        caller: &Caller,
        arguments: &Value,
        host: &Host<'_>,
        now: i64,
    ) -> Result<Value> {
        let zh = language(host.snapshot);
        let text = arguments["text"].as_str().ok_or("text is required")?;
        let replaces = match replaces::parse(arguments, zh) {
            Ok(ids) => ids,
            Err(reason) => return Ok(refused(&reason)),
        };
        let reply_to = arguments["reply_to"].as_str().filter(|id| !id.is_empty());
        // A reply goes back to whoever sent the message it answers.
        let replied = reply_to
            .and_then(|parent| self.journal.find(parent))
            .cloned();
        if let Some(parent) = reply_to {
            if replied.as_ref().is_none_or(|message| {
                message.to.client != caller.client
                    || !same_session(&message.to.session_id, &caller.session_id)
            }) {
                return Ok(refused(&words::unknown_reply(zh, parent)));
            }
        }
        let Some(to) = arguments["to"]
            .as_str()
            .filter(|to| !to.is_empty())
            .map(str::to_owned)
            .or_else(|| {
                replied
                    .as_ref()
                    .map(|message| message.from.session_id.clone())
            })
        else {
            return Err("to is required, unless reply_to names a message you received".into());
        };
        let to = to.as_str();
        if let Some(reason) = check_text(text, zh) {
            return Ok(refused(&reason));
        }
        if same_session(to, &caller.session_id) {
            return Ok(refused(&words::to_self(zh)));
        }
        let Some(target) = find(host.snapshot, to) else {
            return Ok(refused(&words::unknown(zh)));
        };
        let to = target["id"].as_str().unwrap_or(to);
        let client = target["source"].as_str().unwrap_or_default();
        if !matches!(client, "claude" | "codex" | "antigravity" | "deepseek") {
            return Ok(refused(&words::other_client(zh)));
        }
        if !target["parentId"].is_null() {
            return Ok(refused(&words::child(zh)));
        }
        let sender = party(host.snapshot, &caller.client, &caller.session_id);
        let recipient = party(host.snapshot, client, to);
        // One that cannot take it now is refused before anything is queued,
        // or held for its plugin's return (#721).
        let mut held = None;
        if let (Value::Bool(false), reason) = self.reachable(client, to, &self.loaded(), zh) {
            if !self.holdable(client) {
                (self.fly)(flight(&sender, &recipient, true, false, true));
                return Ok(refused(&reason));
            }
            held = Some(held::held_reason(zh, &reason));
        }
        let (chain, count) = self.next_pass(caller, host, replied.as_ref());
        let left = chain
            .as_deref()
            .map(|chain| self.left_of(chain, &caller.session_id))
            .unwrap_or_else(|| caller.session_id.clone());
        let from_left = same_session(&left, &caller.session_id);
        if let Some(limit) = self.preferences.limit.filter(|limit| count > *limit) {
            (self.fly)(flight(&sender, &recipient, from_left, false, true));
            return Ok(refused(&words::limit(zh, limit)));
        }
        let id = message_id();
        let form = self.form();
        let from = sender.clone();
        let delivered = words::compose(zh, form, &from, client, &id, reply_to, text);
        let request = SendRequest {
            provider: provider(client),
            session_id: to.into(),
            request_id: id.clone(),
            text: delivered.clone(),
            form,
            operation: Operation::Enqueue,
            expected_turn_id: None,
        };
        // Words the client would refuse are refused now, before anything is
        // taken back for them (#721 review P1-02). A held message's session
        // is away, which is why it is held.
        match self.clients.check(&request) {
            Err(delivery::Failure::Unavailable(_)) if held.is_some() => {}
            Err(error) => {
                (self.fly)(flight(&sender, &recipient, from_left, false, true));
                return Ok(refused(&plain(&error.to_string())));
            }
            Ok(()) => {}
        }
        let (plans, certain, hopeful) = self.plan_replaces(
            &replaces,
            (&caller.client, &caller.session_id),
            (client, to),
        );
        let mut round = self.review_round(chain.as_deref(), &left, caller, client, &certain);
        let mut replaced = None;
        if self.review_cap_reached(round).is_some() {
            let all = certain.union(&hopeful).cloned().collect();
            let hope = self.review_round(chain.as_deref(), &left, caller, client, &all);
            if hopeful.is_empty() || self.review_cap_reached(hope).is_some() {
                (self.fly)(flight(&sender, &recipient, from_left, false, true));
                let cap = self.review_cap_reached(round).unwrap_or_default();
                let mut answer = refused(&words::review_limit(zh, cap));
                if !replaces.is_empty() {
                    answer["replaced"] = Self::untouched(&plans, zh);
                }
                return Ok(answer);
            }
            // Only a withdrawal its plugin confirmed frees the round it held.
            let (rows, freed) = self.take_back(plans, &id, zh);
            round = self.review_round(chain.as_deref(), &left, caller, client, &freed);
            if let Some(cap) = self.review_cap_reached(round) {
                (self.fly)(flight(&sender, &recipient, from_left, false, true));
                let mut answer = refused(&words::review_limit(zh, cap));
                answer["replaced"] = rows;
                return Ok(answer);
            }
            replaced = Some(rows);
        } else if !replaces.is_empty() {
            replaced = Some(self.take_back(plans, &id, zh).0);
        }
        if let Some(reason) = held {
            let message = Message {
                id: id.clone(),
                kind: Kind::Send,
                chain: chain.unwrap_or_else(|| id.clone()),
                count,
                from,
                to: party(host.snapshot, client, to),
                form,
                reply_to: reply_to.map(str::to_owned),
                request_id: id.clone(),
                sent_at_ms: now,
                cursor: None,
                fingerprint: transcript::fingerprint(&delivered),
                state: "held".into(),
                reason: Some(reason.clone()),
                turn: None,
                answered: false,
                replied_by: None,
                held: true,
            };
            let prompt = transcript::current_prompt(host, caller);
            self.hold(message, delivered, prompt);
            (self.fly)(flight(&sender, &recipient, from_left, false, true));
            return Ok(
                json!({"id":id,"state":"held","delivered":false,"reason":reason,"pass":count,"round":round,"replaced":replaced}),
            );
        }
        // Where the recipient's transcript ends now: its answer is after this.
        // The store finds the answer by when it was sent instead.
        let cursor = match transcript::stored(host, client) {
            Some(_) => None,
            None => transcript::end(host.query, to),
        };
        let receipt = self.clients.send(request);
        if let Ok(receipt) = &receipt {
            self.clients.delivered(receipt, &caller.surface(), now);
        }
        let (state, reason) = match &receipt {
            Ok(receipt) => (
                delivered_or_refused(receipt.state),
                receipt.reason.as_deref().map(plain),
            ),
            Err(error) => ("refused", Some(plain(&error.to_string()))),
        };
        let message = Message {
            id: id.clone(),
            kind: Kind::Send,
            chain: chain.unwrap_or_else(|| id.clone()),
            count,
            from,
            to: party(host.snapshot, client, to),
            form,
            reply_to: reply_to.map(str::to_owned),
            request_id: id.clone(),
            sent_at_ms: now,
            cursor,
            fingerprint: transcript::fingerprint(&delivered),
            state: state.into(),
            reason: reason.clone(),
            turn: None,
            answered: false,
            replied_by: None,
            held: false,
        };
        self.journal.add(message);
        // A reply that went back to its parent's sender settles the parent:
        // get_message says it was replied to, and this reply's plane is the
        // one back, so the end of the turn that sent it throws no second.
        if state != "refused" {
            self.settle_parent(reply_to, client, to, &id);
        }
        (self.fly)(flight(
            &sender,
            &recipient,
            from_left,
            false,
            state == "refused",
        ));
        Ok(
            json!({"id":id,"state":state,"delivered":handed_over(state),"reason":reason,"pass":count,"round":round,"replaced":replaced}),
        )
    }

    /// The cross-AI review round a message would be (#631): one the chain's
    /// asker hands a session of another AI; replies and same-AI messages are
    /// none. Rounds begin again with the chain, when the user speaks up.
    pub(crate) fn review_round(
        &self,
        chain: Option<&str>,
        asker: &str,
        caller: &Caller,
        to_client: &str,
        leaving: &std::collections::BTreeSet<String>,
    ) -> Option<u32> {
        if !same_session(asker, &caller.session_id) || to_client == caller.client {
            return None;
        }
        Some(chain.map_or(0, |chain| self.journal.rounds(chain, asker, leaving)) + 1)
    }

    /// The cap `round` would go past, read from Settings each time (#631).
    pub(crate) fn review_cap_reached(&self, round: Option<u32>) -> Option<u32> {
        let cap = agent_hud_platform::clients::chatgpt::files::review_limit(&self.data);
        round.filter(|round| *round > cap).map(|_| cap)
    }

    /// The chain the caller's message joins and its pass in it. The caller's
    /// current turn began with one of Agent HUD's messages: the chain goes
    /// on. It began with the user's own words: a new chain, the first pass.
    /// `answers` is the message a reply answers.
    pub(crate) fn next_pass(
        &self,
        caller: &Caller,
        host: &Host<'_>,
        answers: Option<&Message>,
    ) -> (Option<String>, u32) {
        let received = self
            .journal
            .received(&caller.client, &caller.session_id)
            .collect::<Vec<_>>();
        if received.is_empty() {
            return (None, 1);
        }
        let parent = match transcript::current_prompt(host, caller) {
            Some(Some(prompt)) => received
                .iter()
                .find(|message| transcript::is_message(&prompt, message))
                .copied(),
            Some(None) => None,
            // The transcript could not be read: without a sign of the user,
            // the message it answers, else the newest it received, goes on
            // counting.
            None => answers.or(received.first().copied()),
        };
        match parent {
            Some(parent) => (Some(parent.chain.clone()), parent.count + 1),
            None => (None, 1),
        }
    }

    pub(crate) fn form(&self) -> PromptForm {
        if self.preferences.as_user {
            PromptForm::Own
        } else {
            PromptForm::Labelled
        }
    }
}
