//! The replies that may wait on the owner, given their words again after a
//! relaunch (#796).
use crate::*;
use agent_hud_agents::claude::{last_words::last_words, AGENT as CLAUDE};

/// A reply left for longer is not read again: hundreds like it, dealt with
/// elsewhere or let go, would bury the backlog (#796).
const REPLIES_READ: i64 = 7 * 86_400_000;

impl AgentHudCore {
    /// Gives the latest reply of each of the person's own sessions its words
    /// again after a relaunch, which leaves them out, from the end of its
    /// log, once: one that waits on the owner stands as a card by them
    /// (#562).
    pub(crate) fn reread_replies(&mut self, now: i64) {
        let desktop = &self.claude_desktop;
        let own = desktop.own();
        let unread = self
            .logs
            .values()
            .filter(|log| log.source == CLAUDE.id && !log.live.is_subagent)
            .filter(|log| !log.gone && !log.archived)
            .filter_map(|log| {
                let turn = log.live.turns.back()?;
                (turn.outcome.as_deref() == Some("completed")
                    && turn.message.is_none()
                    && now - turn.observed < REPLIES_READ
                    && !desktop.reread.contains(&(log.path.clone(), turn.observed))
                    && own.off(log).is_none())
                .then(|| (log.path.clone(), turn.clone()))
            })
            .collect::<Vec<_>>();
        for (path, turn) in unread {
            let Some(head) = self.logs.get_mut(&path) else {
                continue;
            };
            let words = last_words(head.origin_path.as_ref().unwrap_or(&path), &turn);
            let mut read = head.clone();
            if let Some(last) = read.live.turns.back_mut() {
                last.message = words;
            }
            head.keep_words(&read);
            self.claude_desktop.reread.insert((path, turn.observed));
        }
    }
}
