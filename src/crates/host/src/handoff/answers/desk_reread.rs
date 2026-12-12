//! 静默会话的自动重读：有退避、有上限，重启不清零（#356、#507、#433）。
use super::{Desk, Lines, Phase};
use std::sync::OnceLock;
use std::time::{Instant, SystemTime};

/// How long ChatGPT may be quiet on words it has before its conversation is
/// read again: a whole answer, once a word of it was lost.
pub(super) const QUIET_MS: i64 = 3 * 60 * 1000;
/// How long between two reads of the same handoff's conversation, before
/// any backoff.
pub(super) const AGAIN_MS: i64 = 2 * 60 * 1000;
/// Reads in a row that brought nothing back double the time to the next,
/// this many times at most: every 32 minutes then (#507; on 2026-11-21 one
/// was read 128 times, two apart; #433 counts every fruitless read, not
/// only those that reached no page).
pub(super) const MISSES_MOST: u32 = 4;
/// How soon a read the channel could not pass on is tried again: the
/// extension may be back at once, and the refresh comes every second.
pub(super) const RETRY_MS: i64 = 15 * 1000;
/// 常浩 2026-11-25 定（按推荐）：给页面多次恢复机会，又不让答不上的接力空转一整天；
/// 到上限停读并暂停自动往返，在接力卡点「继续自动」重新计数。
pub(super) const READ_MOST: u32 = 5;

/// Asleep this long since the last look, the machine lost its connections.
const SLEPT_MS: i64 = 30 * 1000;

/// How long the machine has slept since this was first asked, in ms.
/// `Instant` stands still while a Mac sleeps; the clock goes on.
pub(super) fn slept() -> i64 {
    static START: OnceLock<(SystemTime, Instant)> = OnceLock::new();
    let (clock, awake) = START.get_or_init(|| (SystemTime::now(), Instant::now()));
    let since = clock.elapsed().unwrap_or_default();
    i64::try_from(since.saturating_sub(awake.elapsed()).as_millis()).unwrap_or(0)
}

impl Desk {
    /// Asks the extension to read again each live handoff that has waited on
    /// ChatGPT (delivered or answering) `QUIET_MS` since its phase began; how
    /// often and how many times is kept in the book (`book_reread.rs`), so a
    /// restart does not start the count again. How many were asked.
    pub(crate) fn reread(&self, lines: &dyn Lines, now: i64) -> usize {
        self.lose_unfound(now);
        let pass = (lines.slept(), lines.connected());
        let last = {
            let mut passed = self.passed.lock().unwrap_or_else(|p| p.into_inner());
            passed.replace(pass)
        };
        // Back after a while away: what was read before is old (#669).
        if last.is_none_or(|(slept, on)| pass.0 - slept > SLEPT_MS || (pass.1 && !on)) {
            // A start keeps how far apart the reads are (#433).
            self.change_if(
                |book| book.resumed(pass.1, last.is_some(), now),
                |kept| *kept,
            );
        }
        if !pass.1 {
            // What the wait ends on is said as it is (#544): not read, not
            // "no answer". Kept only when it changes; this runs every second.
            let off = self.lock().unread_while_off();
            if off {
                self.change(|_| ());
            }
            return 0;
        }
        self.find_unsure(lines, now);
        let quiet = self
            .lock()
            .list
            .iter()
            .filter(|h| h.live() && matches!(h.phase, Phase::Delivered | Phase::Working))
            .filter(|h| now - h.phase_at >= QUIET_MS)
            .filter_map(|h| Some((h.id.clone(), h.chatgpt_conversation.clone()?)))
            .collect::<Vec<_>>();
        let mut count = 0;
        for (id, conversation) in quiet {
            // 与记账持同一把锁，快回报不会被发送后的计数覆盖。等待重读期间不写盘。
            let (_, sent) = self.change_if(
                |book| book.read_again(&id, now, || lines.reread(&conversation)),
                |(changed, _)| *changed,
            );
            count += usize::from(sent);
        }
        count
    }
}
