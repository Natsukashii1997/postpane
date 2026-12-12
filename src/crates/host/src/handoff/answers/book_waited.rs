//! 等回信等到头时，断过线的页面和 ChatGPT 自己出错停下（#669）怎么说：发给会话的
//! 那句，和常浩怎样能把回信收回来。

use super::super::super::{Cause, Handoff, Step, StepKind};
use super::{Reading, Seen, Waited};
use agent_hud_runtime::l10n;

pub const STALE: &str = "ChatGPT 标签页中途断过线，驿窗没能重新加载它（还没连上网、输入框里有没发出的字，或页面正在用），读不到完整回信";
pub const STALE_HINT: &str =
    "常浩刷新那个 ChatGPT 标签页（输入框里有没发出的字先留好），驿窗就能读到。";
pub const UNREADY: &str = "驿窗在 ChatGPT 标签页里读不到这一轮的回答（标签页还没打开，或页面上这一轮还没有回答、也没在写）";
pub const UNREADY_HINT: &str =
    "常浩点开那个 ChatGPT 标签页看看：已经答完的，驿窗就能收下；没在写的，在那里点「重新生成」。";
pub const FAILED: &str = "ChatGPT 这一轮出错停下了，没写完（页面写着「出了点问题，请重试」）";
pub const FAILED_HINT: &str = "常浩在那个 ChatGPT 标签页点「重试」，重新写完的回信驿窗照样收。";

impl Reading {
    /// 读不到的原因，说得出的那几种。
    pub(in crate::handoff) fn unread(&self) -> Option<Seen> {
        match self.seen {
            _ if self.stale => Some(Seen::Stale),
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
        self.unready = matches!(outcome, Some("unopened" | "unloaded"));
    }
}
