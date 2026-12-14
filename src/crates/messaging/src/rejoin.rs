//! Sending a held message once its session is back (#721): the settings of
//! that very moment, the pass it would go in at, and what the client
//! answered.
use super::held::{as_user_off, surface};
use super::*;

impl Messaging {
    /// Why held `message` may not go under the settings of this very moment,
    /// read again each time: the look's snapshot may be older (#721 review
    /// P1-05). None when it may.
    pub(crate) fn refusal_now(
        &mut self,
        message: &Message,
        host: &Host<'_>,
        zh: bool,
    ) -> Option<String> {
        let settings = host
            .settings
            .and_then(|now| now())
            .unwrap_or_else(|| host.snapshot["settings"].clone());
        self.preferences = Preferences::read(&settings);
        if !self.preferences.enabled {
            Some(words::off(zh))
        } else if message.form == PromptForm::Own && !self.preferences.as_user {
            Some(as_user_off(zh))
        } else if !self.holdable(&message.to.client) {
            Some(
                self.reachable(
                    &message.to.client,
                    &message.to.session_id,
                    &self.loaded(),
                    zh,
                )
                .1,
            )
        } else if let Some(limit) = self
            .preferences
            .limit
            .filter(|limit| self.pass_now(message) > *limit)
        {
            Some(words::limit(zh, limit))
        } else {
            self.held_round_past_cap(message)
                .map(|cap| words::review_limit(zh, cap))
        }
    }

    /// The pass held `message` goes in at: its chain may have gone on while
    /// it waited, and its recipient counts on from there. The limit of this
    /// moment is met at this pass, and the journal keeps it (#721 review
    /// round 4).
    pub(crate) fn pass_now(&self, message: &Message) -> u32 {
        message.count.max(self.journal.top_count(&message.chain))
    }

    /// The cross-AI review cap sending held `message` now would go past:
    /// other rounds may have been spent in its chain while it waited.
    fn held_round_past_cap(&self, message: &Message) -> Option<u32> {
        let asker = self.left_of(&message.chain, &message.from.session_id);
        if !same_session(&asker, &message.from.session_id)
            || message.to.client == message.from.client
        {
            return None;
        }
        let rounds = self.journal.rounds(&message.chain, &asker);
        self.review_cap_reached(Some(rounds + 1))
    }

    /// Hands held `message` over now, under its own id: it was never sent,
    /// so no copy of it can be in the session already. Where the
    /// recipient's transcript ends is read first, as a send does (#721
    /// review P2-04), and the settings once more right before it goes; then
    /// the journal says it is going in, with the pass, moment and transcript
    /// end it goes in at, before anything is handed over. Its
    /// words are let go only once the client answered: refused before
    /// anything was handed over (its plugin gone again a moment ago), it is
    /// held on until its day ends; refused once handed over, or uncertain,
    /// it is not tried again; get_message says which.
    /// Saves what became of a held message, saying in the app's log when it
    /// cannot (#721 review round 6): the disk then still says it is going
    /// in, which reads uncertain after a restart.
    fn write_down(&mut self, message: Message) {
        let id = message.id.clone();
        if let Err(error) = self.journal.replace_saved(message.clone()) {
            agent_hud_core::note!(
                "Agent messages: what became of held message {id} could not be saved: {error}"
            );
            // Kept in memory all the same: this run goes by it.
            self.journal.replace(message);
        }
    }

    pub(crate) fn rejoin(
        &mut self,
        mut message: Message,
        words: String,
        host: &Host<'_>,
        now: i64,
    ) {
        let zh = language(host.snapshot);
        let client = message.to.client.clone();
        let cursor = match transcript::stored(host, &client) {
            Some(_) => None,
            None => transcript::end(host.query, &message.to.session_id),
        };
        if let Some(why) = self.refusal_now(&message, host, zh) {
            return self.expire(message, why);
        }
        // Written down before the words go (#721 review round 5): the pass,
        // moment and transcript end it goes in at. Not saved, nothing goes.
        let held = message.clone();
        message.count = self.pass_now(&message);
        message.sent_at_ms = now;
        message.cursor = cursor;
        (message.state, message.reason) = (journal::GOING_IN.into(), None);
        message.held = false;
        if self.journal.replace_saved(message.clone()).is_err() {
            return;
        }
        #[cfg(test)]
        if self.crash_before_handing_over.as_deref() == Some(message.id.as_str()) {
            return;
        }
        let receipt = self.clients.send(SendRequest {
            provider: provider(&client),
            session_id: message.to.session_id.clone(),
            request_id: message.request_id.clone(),
            text: words,
            form: message.form,
            operation: Operation::Enqueue,
            expected_turn_id: None,
        });
        #[cfg(test)]
        if self.crash_after_calling.as_deref() == Some(message.id.as_str()) {
            return;
        }
        let receipt = match receipt {
            Ok(receipt) => receipt,
            // Nothing was handed over: it stays held, words and all.
            Err(_) => return self.write_down(held),
        };
        #[cfg(test)]
        if self.crash_after_handing_over {
            return;
        }
        self.held.remove(&message.id);
        self.clients
            .delivered(&receipt, &surface(&message.from), now);
        let state = delivered_or_refused(receipt.state);
        if state == "refused" {
            // Refused once handed over: no pass spent, never tried again.
            message.count = held.count;
        }
        (message.state, message.reason) = (state.into(), receipt.reason.as_deref().map(plain));
        message.held = state == "refused";
        self.write_down(message.clone());
        let left = self.left_of(&message.chain, &message.from.session_id);
        let from_left = same_session(&left, &message.from.session_id);
        let recipient = party(host.snapshot, &client, &message.to.session_id);
        let falls = state == "refused";
        (self.fly)(flight(&message.from, &recipient, from_left, false, falls));
        if state != "refused" && state != "uncertain" {
            let to = message.to.session_id.clone();
            self.settle_parent(message.reply_to.as_deref(), &client, &to, &message.id);
        }
    }
}
