//! What a session has asked and not heard back on: the calls it holds open,
//! and where the words of a question start in its log. A checkpoint keeps the
//! place, never the words.
use super::live::{Activity, Call, LiveLog};
use serde_json::Value;
use std::{
    fs::File,
    io::{BufRead, BufReader, Read, Seek, SeekFrom},
    path::Path,
};

impl Activity {
    /// The calls without a result yet, and the questions that stand past
    /// theirs.
    pub(super) fn open_calls(&self) -> impl Iterator<Item = &Call> {
        self.calls
            .iter()
            .chain(self.standing_question.iter())
            .chain(self.asks.iter().map(|ask| &ask.call))
    }

    /// Keeps where the line just read starts with what it asked: a desktop
    /// question, a handoff card (#245), a Codex question (#796).
    pub(super) fn asked_at(&mut self, line_start: u64) {
        for ask in [&mut self.desktop_ask, &mut self.handoff]
            .into_iter()
            .flatten()
            .filter(|ask| ask.offset.is_none() && ask.is_worded())
        {
            ask.offset = Some(line_start);
        }
        for ask in self.asks.iter_mut().filter(|ask| ask.offset.is_none()) {
            ask.offset = Some(line_start);
        }
    }
}

impl LiveLog {
    /// Whether the latest turn goes on, and takes an answer: its client has
    /// it at work, or its log was written to lately.
    pub fn goes_on(&self, now: i64, source: &str) -> bool {
        self.goes_until(source).is_some_and(|until| now < until)
    }
}

/// The line of the log at `path` that starts at `offset`, whole and within
/// 64 KB.
pub fn line_at(path: &Path, offset: u64) -> Option<Value> {
    let mut file = File::open(path).ok()?;
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut line = Vec::new();
    BufReader::new(file.take(64 << 10))
        .read_until(b'\n', &mut line)
        .ok()?;
    if line.last() != Some(&b'\n') {
        return None;
    }
    serde_json::from_slice(&line).ok()
}
