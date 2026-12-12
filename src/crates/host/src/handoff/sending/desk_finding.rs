//! Looking for a review's words never known to have gone in (#509): the
//! extension loads the conversation's tab again and reads its newest prompt
//! (`find`), and what it found is booked (`book_finding.rs`).
use super::super::{guard, Desk, Lines};
use crate::handoff::book::Heard;
use serde_json::Value;

impl Desk {
    /// Reviews looked for as often as they may be, and still not known,
    /// go to the person (#524): kept only when one did, the refresh coming
    /// every second (review of #524, P1). Nothing asked of the extension, so
    /// not put off while it is away.
    pub(in crate::handoff) fn lose_unfound(&self, now: i64) {
        if self.lock().lost_finding(&guard::finding_lost(), now) {
            self.change(|_| ());
        }
    }
    /// Asks the extension to look for each review due a look: a look
    /// counts once it was asked (#524). Each look's number is kept before it
    /// goes, and none goes while the book cannot be kept: no number comes
    /// again after a restart (#701, review of #704 round 3).
    pub(in crate::handoff) fn find_unsure(&self, lines: &dyn Lines, now: i64) {
        let Some(due) = self.kept_before(|book| book.to_find(now)) else {
            return;
        };
        for (conversation, request, after, look) in due {
            if let Err(error) = lines.find(&conversation, &request, after.as_deref(), look) {
                agent_hud_runtime::note!("{error}");
                self.change(|book| book.look_unsent(&request, look));
            }
        }
        // Known as gone in, and maybe not there after all (#669): once for
        // each read that says so.
        let Some(doubted) = self.kept_before(|book| book.doubted()) else {
            return;
        };
        for (conversation, request, after, look) in doubted {
            if let Err(error) = lines.find(&conversation, &request, Some(&after), look) {
                agent_hud_runtime::note!("{error}");
                self.lock().doubt_unsent(&request, look);
            }
        }
    }
    /// The extension looked for the words asked as `request`. There, they
    /// went in, as the prompt it names (round 1 P1-02): as word of them in
    /// this run makes it (`went_in`), or from what was kept with them. Absent, they did not go: the handoff is as
    /// before they were asked, the words kept to send are dropped, and the
    /// same words may go again, unless an earlier look says so late (#701).
    /// Not told, nothing changes. Whether the card
    /// changed.
    pub(in crate::handoff) fn heard_found(&self, message: &Value, now: i64) -> bool {
        let text = |key: &str| message[key].as_str().unwrap_or("");
        let (conversation, request) = (text("conversation"), text("request"));
        let asked_id = message["promptId"].as_str();
        let id = request.rsplit_once('~').map_or("", |(id, _)| id);
        // Not loaded again to look, the page says why (#705): in the turn
        // log beside the reads' (#702), and the app's log.
        if let Some(why) = message["heldBy"].as_str() {
            self.append_turn(&serde_json::json!({"at": now, "conversation": conversation,
                "phase": "find", "outcome": message["outcome"], "heldBy": why}));
            agent_hud_runtime::note!(
                "ChatGPT page of {conversation} was not loaded again to look for {request}: {why}"
            );
        }
        // Which look this answers (#701): an earlier one's absent, late, is
        // not now's.
        let look = message["look"].as_u64().and_then(|n| u32::try_from(n).ok());
        let answer = (text("outcome"), look);
        // Each taken out first: the book is not held while it changes (L-93).
        let settled = self.lock().doubt_settled(id, conversation, request, answer);
        if let Some(gone) = settled {
            return gone && self.vanished(id, request, now);
        }
        if !self.lock().looked_for(id, conversation, request) {
            return false;
        }
        let heard = self.lock().pending_heard(id, request, answer);
        match heard {
            Heard::There => {
                self.went_in(request, now, asked_id)
                    || self.change(|book| book.found_late(id, request, asked_id, now))
            }
            Heard::Absent => {
                self.asking().retain(|_, asking| asking.request != request);
                self.change(|book| book.found_absent(id, request, &guard::found_absent(), now))
            }
            Heard::Wait => false,
        }
    }
    /// `change`, kept when anything is due: none of it when the book could
    /// not be kept, and the change undone (#701).
    fn kept_before<T>(
        &self,
        change: impl FnOnce(&mut crate::handoff::book::Book) -> Vec<T>,
    ) -> Option<Vec<T>> {
        let due = |due: &Vec<T>| !due.is_empty();
        let kept = self.change_saved_if(change, due, |error| error.to_owned());
        kept.map_err(|error| agent_hud_runtime::note!("{error}"))
            .ok()
    }
    /// The words asked as `request`, drawn as a prompt and known as gone in,
    /// are not in the conversation (#669).
    fn vanished(&self, id: &str, request: &str, now: i64) -> bool {
        let why = guard::not_taken();
        let note = guard::mending_vanished();
        let twice = guard::mending_never_sent(&why);
        let words = (note.as_str(), twice.as_str(), why.as_str());
        self.change(|book| book.vanished(id, request, words, now))
    }
}
