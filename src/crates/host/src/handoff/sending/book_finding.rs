//! A review's words never known to have gone in are looked for in their
//! conversation (#509, owner 2026-11-22). Till then nothing looked: the
//! round trip stopped on them, no other words went, and the same words sent
//! again were not sent (two handoffs stood so for a day). They begin with a
//! line naming their request, so the conversation's prompts tell: one so,
//! they went in, as word of them would have said, as that prompt (round 1
//! P1-02); none past the last prompt known to have gone in, and nothing
//! being written, they did not go, as when send was never pressed (#466).
//! Not told, they stay as they are.
//!
//! Only a review's: PostPane's own ask to mend is not looked for.
//!
//! Found absent, the session is told to send them again; looked for
//! `FIND_MOST` times and still not known, the person has them and the
//! session is told so (#524). A look counts once the extension was asked.
use super::{Book, Cause, Handoff, Pending, Phase, Step, StepKind};
#[path = "book_looks.rs"]
pub mod looks;
use looks::Heard;

/// How long after words went out they are first looked for: past the wait
/// for word of them (`SEND_TIME`, 30 s), and the extension's own time to
/// press send.
pub const FIND_AFTER_MS: i64 = 40 * 1000;
/// How long between two looks for the same words.
pub const FIND_EVERY_MS: i64 = 2 * 60 * 1000;
/// How often the same words are looked for: an hour of looks, counted
/// across restarts (#524).
pub const FIND_MOST: u32 = 30;

/// When the words asked as `request` went out: its request names the time.
fn asked_at(request: &str) -> Option<i64> {
    request.rsplit_once("~send")?.1.parse().ok()
}

impl Handoff {
    /// The review asked as `request`, never known to have gone in and not
    /// answered.
    fn unsure_of(&self, request: &str) -> Option<&Pending> {
        let pending = self.gate.pending.as_ref()?;
        (pending.request == request && !pending.answered).then_some(pending)
    }
}

impl Book {
    /// The reviews to look for now, each as its conversation, request and
    /// the last prompt of the handoff's known to have gone in (round 1
    /// P1-01: past it the history must reach for the words to be absent):
    /// unsure, unanswered, out `FIND_AFTER_MS`, and not looked for within
    /// `FIND_EVERY_MS`. They are not looked for again till then. Each look
    /// is counted, and its number taken, here: the caller keeps the book
    /// before it goes, and gives back a look the extension was never asked
    /// (`look_unsent`), so it counts once the extension was asked (#524) and
    /// no number comes again after a restart (#701).
    pub fn to_find(&mut self, now: i64) -> Vec<(String, String, Option<String>, u32)> {
        let due = |handoff: &mut Handoff| {
            let conversation = handoff.chatgpt_conversation.clone()?;
            let after = handoff.steps.iter().rev().find_map(|s| s.asked_id.clone());
            // The first words' request names no time: their step does.
            let (opening, mut steps) = (handoff.request(), handoff.steps.iter());
            let bound = steps.rfind(|s| s.kind == StepKind::Ask).map(|s| s.at);
            let pending = handoff.gate.pending.as_mut().filter(|p| !p.answered)?;
            let (at, times) = pending.looked;
            let out = asked_at(&pending.request).or(bound.filter(|_| pending.request == opening))?;
            let waited = now - out >= FIND_AFTER_MS;
            let again = at == 0 || now - at >= FIND_EVERY_MS;
            (waited && again && times < FIND_MOST && !pending.lost).then(|| {
                pending.looked = (now, times + 1);
                pending.looks.sent(times + 1);
                (conversation, pending.request.clone(), after, times + 1)
            })
        };
        self.list
            .iter_mut()
            .filter(|handoff| handoff.live())
            .filter_map(due)
            .collect()
    }
    /// Look `look` for the words asked as `request` never reached the
    /// extension: it is not counted, and its number may go again (#524).
    pub fn look_unsent(&mut self, request: &str, look: u32) {
        let id = request.rsplit_once('~').map_or("", |(id, _)| id);
        let asked = |p: &&mut Pending| p.request == request && p.looked.1 == look;
        if let Some(pending) = self
            .live_mut(id)
            .and_then(|h| h.gate.pending.as_mut().filter(asked))
        {
            pending.looked.1 -= 1;
            pending.looks.unsent(look);
        }
    }
    /// Reviews looked for `FIND_MOST` times, the last `FIND_EVERY_MS` ago,
    /// and still not known: `note` on the card, for the person, and their
    /// sessions are told (#524). Once each. Whether any changed.
    pub fn lost_finding(&mut self, note: &str, now: i64) -> bool {
        let mut changed = false;
        for handoff in self.list.iter_mut().filter(|h| h.live()) {
            let Some(pending) = handoff.gate.pending.as_mut() else {
                continue;
            };
            let (at, times) = pending.looked;
            if pending.answered || pending.lost || times < FIND_MOST || now - at < FIND_EVERY_MS {
                continue;
            }
            pending.lost = true;
            let step = Step::new(now, StepKind::Work, Some(note)).by_auto();
            handoff.steps.push(step.caused(Cause::Lost));
            handoff.updated_at = now;
            changed = true;
        }
        changed
    }
    /// What the answer `outcome` of look `look` for the review asked as
    /// `request` comes to (#701, `book_looks.rs`).
    pub fn pending_heard(&mut self, id: &str, request: &str, answer: (&str, Option<u32>)) -> Heard {
        let asked = |p: &&mut Pending| p.request == request && !p.answered;
        let pending = self
            .live_mut(id)
            .and_then(|h| h.gate.pending.as_mut().filter(asked));
        let (outcome, look) = answer;
        pending.map_or(Heard::Wait, |p| p.looks.heard(look, outcome, p.looked.1))
    }
    /// Whether `request` is a review of `id`'s, in `conversation`, still
    /// unsure and unanswered: what a look for it may change.
    pub fn looked_for(&self, id: &str, conversation: &str, request: &str) -> bool {
        self.get(id).is_some_and(|handoff| {
            handoff.live()
                && handoff.chatgpt_conversation.as_deref() == Some(conversation)
                && handoff.unsure_of(request).is_some()
        })
    }
    /// The review asked as `request` is in the conversation, as prompt
    /// `asked_id` when the page told it, and nothing kept in this run says
    /// what it was (a restart since): it went in, with the pull request,
    /// commit and cap kept with it, its words as they were kept, and the
    /// prompt an answer is held to by (#437, round 1 P1-02), as any words
    /// that went in. Whether the card changed.
    pub fn found_late(
        &mut self,
        id: &str,
        request: &str,
        asked_id: Option<&str>,
        now: i64,
    ) -> bool {
        let Some(pending) = self
            .live_mut(id)
            .and_then(|handoff| handoff.unsure_of(request).cloned())
        else {
            return false;
        };
        if pending.booked {
            return self.opening_known(id, request, asked_id, now);
        }
        let said = self.said_unknown(id, request);
        self.confirm_pending(id, request);
        self.set_limit(id, pending.limit);
        self.set_head(id, pending.head.as_deref());
        if let Some(pr) = &pending.pr {
            self.set_pr(id, pr);
        }
        let asked = self.asked(id, None, pending.words.as_deref().unwrap_or(""), now);
        self.asked_as(id, asked_id);
        if said {
            self.corrected(id, now);
        }
        asked
    }
    /// The first words of `id` are about to go, asked as `request`, into
    /// the conversation the person named: kept on disk first, as a review's
    /// are, so a quit before word of them is not taken as a failed opening
    /// and they are not sent again unlooked for (#667 P1-02).
    pub fn opening_out(&mut self, id: &str, request: &str, words: &str) -> bool {
        let pending = Pending {
            request: request.to_owned(),
            words: Some(words.to_owned()),
            booked: true,
            ..Pending::default()
        };
        self.ask_pending(id, pending)
    }
    /// Those words, on the card as the handoff was bound, were never known
    /// to have gone in (#544, gap 44, owner 2026-12-11 「都按推荐」): as a
    /// review's (`unconfirmed`), the round trip stops and the session is
    /// told; they are looked for there, and their answer cannot pass till
    /// they are found. Without a prompt of PostPane's known there before
    /// them they are never told absent: not found, the person has them.
    /// Known meanwhile, by late word, nothing stops.
    pub fn opened_unsure(&mut self, id: &str, halt: &str, now: i64) -> bool {
        self.get(id).is_some_and(Handoff::unsure) && self.unconfirmed(id, halt, true, now)
    }
    /// The app quit while `id` was opening: failed, as `error` says. But
    /// while those words went, it is bound to the conversation the person
    /// named, its step as old as the try, as when word of them never came;
    /// `pending_at_restart` stops on them.
    pub fn opening_cut_off(&mut self, id: &str, error: &str, now: i64) {
        let went = self.get(id).filter(|handoff| handoff.unsure());
        let went = went.and_then(|h| Some((h.named.clone()?, h.phase_at)));
        let Some((conversation, tried)) = went else {
            self.failed(id, error, now);
            return;
        };
        self.opened(id, &conversation, now);
        if let Some(step) = self.live_mut(id).and_then(|h| h.steps.last_mut()) {
            step.at = tried;
        }
    }
    /// Those words did go in, as prompt `asked_id` when it was told: found
    /// there, or said by the extension; before their send returned too,
    /// and then the handoff is bound in the same save, so no quit finds it
    /// neither bound nor unsure (#667 round 2 P1-02). The round trip that
    /// stopped on them goes on, their answer waited for from now, and the
    /// session hears so. Whether they were waited for.
    pub fn opening_known(
        &mut self,
        id: &str,
        request: &str,
        asked_id: Option<&str>,
        now: i64,
    ) -> bool {
        let Some(named) = self
            .get(id)
            .filter(|h| h.live() && h.unsure_of(request).is_some_and(|p| p.booked))
            .map(|h| h.named.clone())
        else {
            return false;
        };
        if let Some(named) = named {
            self.opened(id, &named, now); // Nothing when it is bound already.
        }
        let said = self.said_unknown(id, request);
        self.confirm_pending(id, request);
        self.asked_as(id, asked_id);
        if let Some(handoff) = self.live_mut(id) {
            handoff.enter(Phase::Delivered, now);
            if handoff.stopped_as_unconfirmed() {
                handoff.resume_for_ask(now);
            }
        }
        if said {
            self.corrected(id, now);
        }
        true
    }
    /// Whether the session heard the words asked as `request` were never
    /// known to have gone in (#544): a stop for them, or a look given up.
    pub fn said_unknown(&self, id: &str, request: &str) -> bool {
        self.get(id).is_some_and(|handoff| {
            [&handoff.gate.pending, &handoff.gate.mending]
                .into_iter()
                .flatten()
                .any(|p| p.request == request && (p.said || p.lost || p.restarted))
        })
    }
    /// The session hears `id`'s words unanswered were never known to have
    /// gone in (`unconfirmed`, told now or by the caller): word they did go
    /// in after all is told too (#544, gaps 4, 5).
    pub(super) fn said_unsure(&mut self, id: &str) {
        if let Some(handoff) = self.live_mut(id) {
            let gate = &mut handoff.gate;
            let unsure = [&mut gate.mending, &mut gate.pending].into_iter().flatten();
            if let Some(pending) = unsure.into_iter().find(|p| !p.answered) {
                pending.said = true;
            }
        }
    }
    /// The review asked as `request` is not in the conversation: it did not
    /// go (`not_sent`), `note` on the card, and the round trip that stopped
    /// on it goes on once nothing else is unsure.
    pub fn found_absent(&mut self, id: &str, request: &str, note: &str, now: i64) -> bool {
        if !self.not_sent(id, request, note, now) {
            return false;
        }
        // Its session is told to send them again (#524).
        self.caused_last(id, Cause::Absent);
        if let Some(handoff) = self.live_mut(id).filter(|handoff| !handoff.unsure()) {
            handoff.resume_for_ask(now);
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Round 2: the last prompt known to have gone in may be PostPane's ask
    // to mend the last lines; it went before the review looked for, which
    // is asked only after the answer it mended.
    #[test]
    fn a_look_past_a_mending_names_its_prompt() {
        let mut book = Book::default();
        let handoff = book.begin("s1", None, "修登录", None, "请审核", 1);
        book.opened(&handoff.id, "c1", 2);
        book.asked_as(&handoff.id, Some("p1"));
        book.replied("c1", "意见", Some("m1"), 3);
        assert!(book.format_asked(&handoff.id, "请补末尾四行", 4));
        assert!(book.asked_as(&handoff.id, Some("p2")));
        book.replied("c1", "意见（补了末尾）", Some("m2"), 5);
        let request = format!("{}~send6", handoff.id);
        let pending = Pending {
            request: request.clone(),
            ..Pending::default()
        };
        assert!(book.ask_pending(&handoff.id, pending));
        let due = book.to_find(6 + FIND_AFTER_MS);
        assert_eq!(due, [("c1".to_owned(), request, Some("p2".to_owned()), 1)]);
    }

    #[test]
    fn a_request_names_when_its_words_went_out() {
        assert_eq!(asked_at("h1a2~send1795233002405"), Some(1795233002405));
        assert_eq!(asked_at("h1a2~format1795233002405"), None);
        assert_eq!(asked_at("pp-1-2"), None);
    }
}
