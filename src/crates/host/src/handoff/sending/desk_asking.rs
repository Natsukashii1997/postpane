//! Words on their way into a review conversation (`Asking`), booked once
//! they went in, with the prompt ChatGPT shows them as (#410).
use super::{Asking, Desk};
#[path = "desk_finding.rs"]
mod finding;
use std::collections::HashMap;
use std::sync::MutexGuard;

impl Desk {
    pub(super) fn asking(&self) -> MutexGuard<'_, HashMap<String, Asking>> {
        self.asking.lock().unwrap_or_else(|p| p.into_inner())
    }
    /// Send was never pressed for the words asked as `request` (#466): the
    /// handoff is as before they were asked, and they may go again. What
    /// the session that asked hears.
    pub(super) fn not_sent(&self, id: &str, request: &str, error: &str, now: i64) -> String {
        let mut asking = self.asking();
        if asking.get(id).is_some_and(|a| a.request == request) {
            asking.remove(id);
        }
        drop(asking);
        let note = super::guard::not_sent_note(error);
        self.change(|book| book.not_sent(id, request, &note, now));
        super::guard::not_sent(error)
    }
    /// Words asked as `request` went into ChatGPT (as prompt `asked_id`,
    /// #410): into the book once, whichever of `ask` and the extension's
    /// late word comes first.
    pub(super) fn went_in(&self, request: &str, now: i64, asked_id: Option<&str>) -> bool {
        let id = request.rsplit_once('~').map_or("", |(id, _)| id);
        let asking = {
            let mut asking = self.asking();
            if !asking.get(id).is_some_and(|a| a.request == request) {
                drop(asking);
                // No review asked in this run. A mending's word (#446):
                // late, and before its answer, it went in all the same.
                // Else (a restart since) word after its answer still goes
                // on the card (round 4 P2-16).
                let mended = super::guard::mending_confirmed_late();
                return self.change(|book| match book.mending_heard(id, request, &mended, now) {
                    Some(changed) => book.asked_as(id, asked_id) || changed,
                    None => {
                        book.confirmed_late(id, request, &super::guard::confirmed_late(), now)
                            || book.opening_known(id, request, asked_id, now)
                    }
                });
            }
            asking.remove(id)
        };
        let Some(asking) = asking else {
            return false;
        };
        self.change(|book| {
            // After its answer: only goes on the card (L3 P1-12).
            if book.confirmed_late(id, request, &super::guard::confirmed_late(), now) {
                return true;
            }
            let said = book.said_unknown(id, request);
            book.confirm_pending(id, request);
            asking.anchor.set(book, id);
            // Taken words turn a self-stopped round trip on again (#410),
            // evidence paused for among them; `evidence_in` is left the rest.
            let asked = book.asked(id, asking.summary.as_deref(), &asking.brief, now);
            book.asked_as(id, asked_id);
            if asking.evidence {
                book.evidence_in(id, now);
            }
            // Told they were never known to have gone in (#544, gap 4).
            if said {
                book.corrected(id, now);
            }
            asked
        })
    }
}

impl Desk {
    // The waiter and the receipt listener race. Only the still pending
    // request may stop the handoff. A missing pending entry alone is not
    // a receipt: the booked ask must carry these exact tagged words.
    pub(super) fn confirmed_at_timeout(
        &self,
        id: &str,
        request: &str,
        sent: &str,
        now: i64,
    ) -> bool {
        self.change(|book| {
            let Some(h) = book.get(id) else { return false };
            if h.gate
                .pending
                .as_ref()
                .is_some_and(|p| p.request == request)
            {
                book.unconfirmed(id, &super::guard::send_unconfirmed(), false, now);
                return false;
            }
            // Step.text is an excerpt. Its first line identifies this attempt,
            // the stored key covers the full brief, including long reviews.
            let tag = super::book::tagged(request, "");
            h.gate.pending.is_none()
                && h.last_asked().is_some_and(|s| {
                    s.kind == super::StepKind::Ask
                        && s.text.as_deref().is_some_and(|text| text.starts_with(&tag))
                })
                && book.asked_already(id, super::book::untagged(sent))
        })
    }

    // An opening is reported on both paths. The first matching receipt
    // binds once, including in the gap between a timeout and its bookkeeping.
    pub(super) fn heard_opened(
        &self,
        message: &serde_json::Value,
        conversation: &str,
        now: i64,
    ) -> bool {
        if !agent_hud_agents::chatgpt::conversation_id(conversation) {
            return false;
        }
        let request = message["requestId"].as_str().unwrap_or("");
        let Some((id, _)) = request.rsplit_once('~') else {
            return false;
        };
        let bound = self.change_if(
            |book| {
                if book.get(id).is_none_or(|h| h.named.is_some())
                    || !book.opened_late(request, conversation, now)
                {
                    return false;
                }
                book.asked_as(id, message["promptId"].as_str());
                true
            },
            |changed| *changed,
        );
        if bound && !self.turn_waits(conversation) {
            self.caught_up(conversation);
        }
        bound
    }

    pub(super) fn finish_open(
        &self,
        id: &str,
        request: &str,
        result: Result<(String, Option<String>, bool), String>,
        now: i64,
    ) -> Result<String, String> {
        self.change(|book| {
            let Some(h) = book.get(id).filter(|h| h.request() == request) else {
                return Err(super::guard::moved_meanwhile());
            };
            if let Some(bound) = &h.chatgpt_conversation {
                return Ok(bound.clone());
            }
            match result {
                Ok((conversation, asked_id, unsure)) => {
                    if !agent_hud_agents::chatgpt::conversation_id(&conversation) {
                        let reason = super::guard::moved_meanwhile();
                        book.failed(id, &reason, now);
                        return Err(reason);
                    }
                    if !book.opened_late(request, &conversation, now) {
                        return Err(super::guard::moved_meanwhile());
                    }
                    book.asked_as(id, asked_id.as_deref());
                    if unsure {
                        book.opened_unsure(id, &super::guard::send_unconfirmed(), now);
                    } else {
                        book.confirm_pending(id, request);
                    }
                    Ok(conversation)
                }
                Err(error) => {
                    book.failed(id, &error, now);
                    Err(error)
                }
            }
        })
    }

    pub(super) fn after_open(
        &self,
        id: &str,
        request: &str,
        opened: Result<String, String>,
    ) -> Result<String, String> {
        // After releasing the opening claim, recheck a failure once. A
        // receipt in the gap bound its chat but had to leave turns queued.
        let opened = opened.or_else(|error| {
            self.lock()
                .get(id)
                .filter(|h| h.request() == request)
                .and_then(|h| h.chatgpt_conversation.clone())
                .ok_or(error)
        });
        if let Ok(conversation) = &opened {
            self.caught_up(conversation);
        }
        opened
    }
}
