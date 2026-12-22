//! Back after a while away (#669): the machine woke, the Chrome extension
//! connected again, or the app started. What was last read of a conversation
//! is from before, and the wait was judged by it the same second: "midway",
//! "not connected" (2026-12-11, 18:59:21; review PP670-P1-05). It is read
//! again at once, and nothing is judged till that read says what is there,
//! or `RESUME_MS` is up.
use super::super::super::reread::{AGAIN_MS, MISSES_MOST, READ_MOST};
use super::super::{Book, Handoff, Phase, REPLY_WAIT_MS};
use super::reading::Seen;
use super::reading::Waited;
use serde::{Deserialize, Serialize};

/// How long a wait is not judged after coming back: Chrome starting, its
/// tabs and the extension with it, and a read or two.
pub const RESUME_MS: i64 = 3 * 60 * 1000;
/// Coming back again and again, nothing read in between, does not put the
/// judging off for ever.
const RENEW_MS: i64 = 10 * 60 * 1000;
/// How soon a page not there yet is read once more meanwhile.
const SOON_MS: i64 = 60 * 1000;

impl Handoff {
    /// Back a moment ago, and not read since.
    pub(super) fn resuming(&self, now: i64) -> bool {
        let since = self.gate.resumed;
        since.heard < since.at && now - since.at < RESUME_MS
    }
    /// What coming back says of the wait now, if anything: not over while
    /// back a moment ago and not read since; once that is up with nothing
    /// read, over by why it could not be read, whatever was heard before it
    /// came back (review PP670-P1-09). None: as any other time.
    pub(super) fn since_back(&self, now: i64) -> Option<Option<Waited>> {
        if self.resuming(now) {
            return Some(None);
        }
        let (since, read) = (self.gate.resumed, &self.gate.rereading);
        let unread = since.at != 0 && since.heard < since.at && read.epoch == self.phase_at;
        let late = now - self.phase_at > REPLY_WAIT_MS;
        let why = read.unread().filter(|_| unread && late)?;
        Some(Some(Waited::Unread(why)))
    }
    /// A read since it came back found `outcome`. A page not there yet may
    /// be in a minute, and does not end it: its tab closed, not answering,
    /// not loaded again, its history not drawn, or only being made (review
    /// PP670-P1-07).
    pub(super) fn resumed_read(&mut self, outcome: Option<&str>, now: i64) {
        if !self.resuming(now) {
            return;
        }
        if matches!(
            outcome,
            Some("closed" | "unreachable" | "stale" | "unopened" | "unloaded" | "limited")
        ) {
            if self.gate.resumed.soon {
                let read = &mut self.gate.rereading;
                read.at = now - (AGAIN_MS << read.attempts.min(MISSES_MOST)) + SOON_MS;
            }
            return;
        }
        self.gate.resumed.heard = now;
    }
}

/// When a handoff's wait was last come back to, and first read since.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Resumed {
    at: i64,
    heard: i64,
    /// Not at a start of the app.
    soon: bool,
}

impl Resumed {
    pub fn never(&self) -> bool {
        self.at == 0
    }
}

impl Book {
    /// Back: each handoff waiting on ChatGPT is read at the next chance
    /// (`soon`: not at a start, which keeps how far apart the reads are),
    /// its count of fruitless reads as it was (#433). Connected (`on`), that
    /// the extension was not is no reason of now. Whether there is anything
    /// to keep.
    pub fn resumed(&mut self, on: bool, soon: bool, now: i64) -> bool {
        let before = self.list.iter().map(|h| h.gate.resumed).collect::<Vec<_>>();
        for h in &mut self.list {
            if !(h.live() && matches!(h.phase, Phase::Delivered | Phase::Working)) {
                continue;
            }
            let since = &mut h.gate.resumed;
            // Read since the last time, or that long ago.
            if since.heard >= since.at || now - since.at >= RENEW_MS {
                (since.at, since.heard) = (now, 0);
            }
            since.soon |= soon;
            let read = &mut h.gate.rereading;
            if soon && read.epoch == h.phase_at && read.attempts < READ_MOST {
                read.at = 0;
            }
            if on && read.seen == Seen::Disconnected {
                read.seen = Seen::Other;
            }
        }
        self.list
            .iter()
            .zip(before)
            .any(|(h, before)| h.gate.resumed != before)
    }
}
