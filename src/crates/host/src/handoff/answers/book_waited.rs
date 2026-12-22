//! 等回信等到头时，断过线的页面和 ChatGPT 自己出错停下（#669）怎么说：发给会话的
//! 那句，和常浩怎样能把回信收回来。

use super::super::super::{Cause, Handoff, Step, StepKind};
use super::{Reading, Seen, Waited, READ_MOST, REPLY_WAIT_MS};
use agent_hud_runtime::l10n;

pub const STALE: &str = "ChatGPT 标签页中途断过线，驿窗没能重新加载它（还没连上网、输入框里有没发出的字，或页面正在用），读不到完整回信";
pub const STALE_HINT: &str =
    "常浩刷新那个 ChatGPT 标签页（输入框里有没发出的字先留好），驿窗就能读到。";
pub const UNREADY: &str = "驿窗在 ChatGPT 网页上读不到这一轮的回答（页面或正文未显示）";
pub const UNREADY_HINT: &str = "请先核对原网页的最新回答，勿重复提交。";
pub const LIMITED: &str = "ChatGPT 临时限制了这个聊天，网页加载不出来，驿窗读不到回信";
pub const LIMITED_HINT: &str =
    "请常浩过一会儿在那个 ChatGPT 标签页点「再试一次」，再在接力卡点「继续自动」，勿重复提交。";
pub const FAILED: &str = "ChatGPT 这一轮出错停下了，没写完（页面写着「出了点问题，请重试」）";
pub const FAILED_HINT: &str = "常浩在那个 ChatGPT 标签页点「重试」，重新写完的回信驿窗照样收。";

/// What a read is taken as when its page shows ChatGPT's temporary limit
/// (`unloaded` with `heldBy: limited`, #737).
pub const LIMITED_READ: &str = "limited";

/// Why the rereads stopped, after as many as are made in a row.
pub(super) fn stopped_reading(limited: bool) -> String {
    if limited {
        return l10n::text(
            &format!("{LIMITED}，已停止自动重读。{LIMITED_HINT}"),
            "ChatGPT limits this chat for now and does not load it, so PostPane stopped automatic rereads. Press Retry in its tab later, then choose Resume auto on the handoff card.",
        );
    }
    l10n::text(
        &format!("驿窗连续 {READ_MOST} 次没能读回 ChatGPT 回信，已停止自动重读。请打开对应的 ChatGPT 标签页核对；需要再读时，在接力卡点「继续自动」。"),
        &format!("PostPane could not read back the ChatGPT answer in {READ_MOST} attempts and stopped automatic rereads. Please check its ChatGPT tab; choose Resume auto on the handoff card to try again."),
    )
}

impl Reading {
    /// 读不到的原因，说得出的那几种。
    pub(in crate::handoff) fn unread(&self) -> Option<Seen> {
        match self.seen {
            _ if self.stale => Some(Seen::Stale),
            _ if self.limited => Some(Seen::Limited),
            _ if self.unready => Some(Seen::Unready),
            Seen::Other => None,
            seen => Some(seen),
        }
    }
}

impl Handoff {
    /// The read just heard found ChatGPT broke this answer off: whether the
    /// card changed (`was`: it was known so before). Paused, it is told now.
    pub(super) fn failed_read(&mut self, was: bool, now: i64) -> Option<bool> {
        if !self.gate.rereading.failed {
            return None;
        }
        if !was && !self.auto {
            self.broke_off(now);
        }
        Some(!was)
    }
    /// 自动往返停着（常浩暂停，或早先已停）时 ChatGPT 出错停下：没有「等到头」来说，
    /// 在这里记一步并通知发起会话；停着的照旧停着（审查 PP670-P1-04）。
    pub(super) fn broke_off(&mut self, now: i64) {
        let why = Waited::Failed.why();
        let step = Step::new(now, StepKind::Fail, Some(&why)).by_auto();
        self.steps.push(step.caused(Cause::NoAnswer));
        self.updated_at = now;
    }
}

/// The stop's words when ChatGPT broke the answer off.
pub fn failed_out() -> String {
    l10n::text(
        &format!("{}，自动往返停下，交还常浩", Waited::Failed.why()),
        "ChatGPT ran into an error and did not finish this answer; left to you: press Retry in its tab",
    )
}

impl Reading {
    /// What a read found that the wait's end is told by.
    pub(super) fn saw(&mut self, outcome: Option<&str>) {
        (self.seen, self.stale) = (Seen::of(outcome), outcome == Some("stale"));
        self.limited = outcome == Some(LIMITED_READ);
        self.unready = self.limited || matches!(outcome, Some("unopened" | "unloaded" | "undrawn"));
    }

    /// The extension is off, so nothing is read: whether that is news.
    pub(super) fn off(&mut self) -> bool {
        let news = Reading {
            seen: Seen::Disconnected,
            stale: false,
            unready: false,
            limited: false,
            ..*self
        };
        std::mem::replace(self, news) != news
    }
}

impl Handoff {
    // An acknowledged question can be waiting on a page that has not drawn
    // the answer. Silence alone says nothing about generation there.
    pub(super) fn no_writing(&self) -> Waited {
        let read = &self.gate.rereading;
        match read.unread().filter(|_| read.epoch == self.phase_at) {
            Some(seen) => Waited::Unread(seen),
            None if self.has_prompt() => Waited::Unverified,
            None => Waited::Silent,
        }
    }

    fn has_prompt(&self) -> bool {
        self.last_asked()
            .and_then(|s| s.asked_id.as_ref())
            .is_some_and(|id| !id.is_empty())
    }

    // Leave room for a check before the 30-minute timeout. Compute the
    // same interval after a restart and when recording a refused request.
    pub(super) fn read_interval(&self, attempts: u32, backoff: i64) -> i64 {
        if attempts == 3 && self.auto && !self.unsure() && self.has_prompt() {
            10 * 60_000
        } else {
            backoff
        }
    }
}

pub(super) fn unverified() -> String {
    format!(
        "驿窗 {} 分钟内未能从网页核实本轮回信",
        REPLY_WAIT_MS / 60_000
    )
}

pub(super) fn unread_out(seen: Seen) -> String {
    l10n::text(
                &format!("{}，自动往返停下，交还常浩", Waited::Unread(seen).why()),
                match seen {
                    Seen::Closed => "The ChatGPT tab of this conversation was closed; left to you",
                    Seen::Disconnected => "The Chrome extension is not connected; left to you",
                    Seen::Stale => "The ChatGPT tab lost its connection midway and could not be loaded again; left to you",
                    Seen::Limited => "ChatGPT limits this chat for now and does not load it; left to you",
                    Seen::Unready => "PostPane cannot read this answer in the ChatGPT tab (the page or answer has not appeared); left to you",
                    _ => "The ChatGPT tab does not answer (signed out or an error page?); left to you",
                },
            )
}
