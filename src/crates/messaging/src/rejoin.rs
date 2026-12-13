//! Sending a held message once its session is back (#721): the settings of
//! that very moment, its sender's turn, and what the client answered.
use super::held::{as_user_off, surface, Held};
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
            .filter(|limit| message.count > *limit)
        {
            Some(words::limit(zh, limit))
        } else {
            self.held_round_past_cap(message)
                .map(|cap| words::review_limit(zh, cap))
        }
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

    /// Whether the sender's turn left `message`'s chain since it was held:
    /// its turn began again with other words that are no message of that
    /// chain, as when the user spoke there (#721 review P2-02). None when
    /// its turn cannot be read.
    pub(crate) fn sender_moved_on(
        &self,
        message: &Message,
        kept: &Held,
        host: &Host<'_>,
    ) -> Option<bool> {
        let sender = Caller {
            client: message.from.client.clone(),
            session_id: message.from.session_id.clone(),
            turn_id: None,
        };
        // Unreadable now is not known to be the same turn: it waits until
        // it can be read, or its day ends (#721 review round 2).
        let now = transcript::current_prompt(host, &sender)?;
        // A turn with no words to read is no evidence either (#721 review
        // round 3).
        now.as_ref()?;
        if kept.prompt.as_ref() == Some(&now) {
            return Some(false);
        }
        let in_chain = now.as_ref().is_some_and(|prompt| {
            self.journal
                .received(&sender.client, &sender.session_id)
                .any(|got| got.chain == message.chain && transcript::is_message(prompt, got))
        });
        Some(!in_chain)
    }

    /// Hands held `message` over now, under its own id: it was never sent,
    /// so no copy of it can be in the session already. Where the
    /// recipient's transcript ends is read first, as a send does (#721
    /// review P2-04), and the settings once more right before it goes. Its
    /// words are let go only once the client answered: refused before
    /// anything was handed over (its plugin gone again a moment ago), it is
    /// held on until its day ends; refused once handed over, or uncertain,
    /// it is not tried again, and its sender is told which.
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
        let receipt = self.clients.send(SendRequest {
            provider: provider(&client),
            session_id: message.to.session_id.clone(),
            request_id: message.request_id.clone(),
            text: words,
            form: message.form,
            operation: Operation::Enqueue,
            expected_turn_id: None,
        });
        let receipt = match receipt {
            Ok(receipt) => receipt,
            // Nothing was handed over: it stays held, words and all.
            Err(_) => return,
        };
        self.held.remove(&message.id);
        self.clients
            .delivered(&receipt, &surface(&message.from), now);
        let state = delivered_or_refused(receipt.state);
        // Its answer is after this moment, not after its first try; and it
        // goes in at the pass its chain has got to while it waited, so its
        // recipient counts on from there (#721 review round 3).
        message.sent_at_ms = now;
        if state != "refused" {
            message.count = message.count.max(self.journal.top_count(&message.chain));
        }
        message.cursor = cursor;
        (message.state, message.reason) = (state.into(), receipt.reason.as_deref().map(plain));
        message.held = state == "refused";
        self.journal.replace(message.clone());
        let left = self.left_of(&message.chain, &message.from.session_id);
        let from_left = same_session(&left, &message.from.session_id);
        let recipient = party(host.snapshot, &client, &message.to.session_id);
        let falls = state == "refused";
        (self.fly)(flight(&message.from, &recipient, from_left, false, falls));
        let outcome = match state {
            "refused" => told::Outcome::Failed,
            "uncertain" => told::Outcome::Unsure,
            _ => {
                let to = message.to.session_id.clone();
                self.settle_parent(message.reply_to.as_deref(), &client, &to, &message.id);
                told::Outcome::Sent
            }
        };
        self.tell(message, outcome, host, now);
    }
}
