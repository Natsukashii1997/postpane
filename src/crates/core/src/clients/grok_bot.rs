//! Grok Bot says nothing when a turn of its ends: its roster is looked at
//! again while one works (`Reads::bot_poll`).
use crate::ingestion::Reads;

impl Reads {
    /// Puts the Grok Bot roster among the logs to read once its time came.
    pub(crate) fn take_bot_poll(&mut self, now: i64) -> bool {
        let Some((_, path)) = self.bot_poll.take_if(|(at, _)| now >= *at) else {
            return false;
        };
        self.pending.insert(path.clone());
        self.forced.insert(path);
        true
    }
}
