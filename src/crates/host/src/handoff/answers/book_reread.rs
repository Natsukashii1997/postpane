//! 自动重读的账本：连续次数与截止时间写盘；每个新阶段重新计数（#433）。
//! 也记最近一次读到 ChatGPT「在写」的时间：等回信看信号，不只看钟（#544）。
use super::super::super::reread::{AGAIN_MS, MISSES_MOST, READ_MOST, RETRY_MS};
use super::super::{Book, Handoff, Phase, Step, StepKind, REPLY_WAIT_MS};
use agent_hud_runtime::l10n;
use serde::{Deserialize, Serialize};

#[path = "book_waited.rs"]
mod waited;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub epoch: i64,
    pub at: i64,
    pub attempts: u32,
    pub stopped: bool,
    /// 这一阶段最近一次重读报「在写」的时间；0 是没报过。
    #[serde(default)]
    pub streamed: i64,
    /// 这一阶段最近一次读到什么：等到头时按它说为什么读不到（#544）。
    #[serde(default)]
    pub seen: Seen,
    /// 读到页面断过线、没能重新加载（#669）。单独一项不进 `seen`：旧版读不出新取值。
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub stale: bool,
    /// ChatGPT 这一轮自己出错停下了（`failed`，#669）：不等满时限就停，也不再读。
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub failed: bool,
    /// 读到页面还没打开，或这一轮还没有回答也没在写（`unopened`、`unloaded`，PP670-P1-08）。
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub unready: bool,
}

/// 最近一次读的结果里，说得出「读不到」原因的几种；其余都是 `Other`。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Seen {
    #[default]
    Other,
    /// 这个会话的标签页一个都没有了（插件报 `closed`）。
    Closed,
    /// 标签页在，但不应答这个会话：可能掉了登录、停在错误页（`unreachable`）。
    Unreachable,
    /// Chrome 插件没连上，读不了（驿窗自己记）。
    Disconnected,
    /// 页面断过线、没能重新加载（`Reading::stale`）：只用来说，不落盘。
    #[serde(skip)]
    Stale,
    #[serde(skip)]
    Unready,
}

impl Seen {
    fn of(outcome: Option<&str>) -> Self {
        match outcome {
            Some("closed") => Seen::Closed,
            Some("unreachable") => Seen::Unreachable,
            _ => Seen::Other,
        }
    }
}

/// 最近这么久内报过「在写」就算还在写：在写时每 2 分钟重读一次（`AGAIN_MS`），
/// 错过一次也还算。侧栏 `relay-stamps.ts` 用同一个数。
pub const WRITING_FRESH_MS: i64 = 5 * 60 * 1000;
/// 在写也最多等这么久（常浩 2026-11-27 回「改」：在写不超时，另设 2 小时总上限）。
pub const REPLY_MOST_MS: i64 = 2 * 60 * 60 * 1000;

/// 等回信等到头时 ChatGPT 是什么样：一直没写、写到一半没了动静、写满总上限。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waited {
    Silent,
    /// 一直没读到回信，原因看得出：标签页关了、不应答、插件没连上（#544）。
    Unread(Seen),
    Quiet,
    TooLong,
    /// 这一轮 ChatGPT 自己出错、没写完（#669）。
    Failed,
}

impl Handoff {
    /// 这一阶段最近一次读到「在写」的时间。
    pub fn writing_at(&self) -> Option<i64> {
        let read = &self.gate.rereading;
        (read.epoch == self.phase_at && read.streamed != 0).then_some(read.streamed)
    }
    /// 到 `now` 为止，等 ChatGPT 回信是不是等到头了。满 `REPLY_WAIT_MS` 后，最近
    /// `WRITING_FRESH_MS` 内在写就接着等，最多等到 `REPLY_MOST_MS`（11-24 #319
    /// 写了 54 分钟，30 分钟时被当成没回信）。通知在停下的同一拍里按停下时刻再判一次
    /// （`Desk::tell` 先 `late` 后 `untold`），说法和停因一致。
    pub fn wait_over(&self, now: i64) -> Option<Waited> {
        let read = &self.gate.rereading;
        if read.failed && read.epoch == self.phase_at {
            return Some(Waited::Failed);
        }
        if let Some(over) = self.since_back(now) {
            return over;
        }
        let waited = now - self.phase_at;
        if waited <= REPLY_WAIT_MS {
            return None;
        }
        if waited > REPLY_MOST_MS {
            return Some(Waited::TooLong);
        }
        match self.writing_at() {
            None => {
                let unread = read.unread().filter(|_| read.epoch == self.phase_at);
                Some(unread.map_or(Waited::Silent, Waited::Unread))
            }
            Some(at) if now - at <= WRITING_FRESH_MS => None,
            Some(_) => Some(read.unread().map_or(Waited::Quiet, Waited::Unread)),
        }
    }
    /// 等到头了的停下说法（`no_answer`：一直没写的那种）。
    pub fn waited_out(&self, now: i64, no_answer: &str) -> Option<String> {
        Some(match self.wait_over(now)? {
            Waited::Silent => no_answer.to_owned(),
            Waited::Unread(seen) => l10n::text(
                &format!("{}，自动往返停下，交还常浩", Waited::Unread(seen).why()),
                match seen {
                    Seen::Closed => "The ChatGPT tab of this conversation was closed; left to you",
                    Seen::Disconnected => "The Chrome extension is not connected; left to you",
                    Seen::Stale => "The ChatGPT tab lost its connection midway and could not be loaded again; left to you",
                    Seen::Unready => "PostPane cannot read this answer in the ChatGPT tab (not open yet, or no answer there and none being written); left to you",
                    _ => "The ChatGPT tab does not answer (signed out or an error page?); left to you",
                },
            ),
            Waited::Quiet => l10n::text(
                &format!("{}，自动往返停下，交还常浩", Waited::Quiet.why()),
                "ChatGPT stopped writing midway (not writing for 5 minutes); left to you",
            ),
            Waited::TooLong => l10n::text(
                &format!("{}，自动往返停下，交还常浩", Waited::TooLong.why()),
                "ChatGPT has been writing for 2 hours and has not finished; left to you",
            ),
            Waited::Failed => waited::failed_out(),
        })
    }
}

impl Waited {
    /// 读不到时，常浩怎样能把回信收回来（发给会话的通知里说）。
    pub fn hint(self) -> &'static str {
        match self {
            Waited::Unread(Seen::Stale) => waited::STALE_HINT,
            Waited::Unread(Seen::Unready) => waited::UNREADY_HINT,
            Waited::Failed => waited::FAILED_HINT,
            Waited::Unread(Seen::Closed) => "常浩重新打开那个 ChatGPT 对话，驿窗就能读到。",
            Waited::Unread(Seen::Disconnected) => {
                "要先让 Chrome 插件重新连上驿窗（在 Chrome 扩展程序页重新加载驿窗插件）。"
            }
            Waited::Unread(_) => "常浩打开那个 ChatGPT 标签页看看，可能要重新登录。",
            _ => "",
        }
    }

    /// 发给会话的那句开头（会话里只说中文）。
    pub fn why(self) -> String {
        match self {
            Waited::Unread(Seen::Stale) => waited::STALE.to_owned(),
            Waited::Unread(Seen::Unready) => waited::UNREADY.to_owned(),
            Waited::Failed => waited::FAILED.to_owned(),
            Waited::Silent => format!("ChatGPT {} 分钟没回信", REPLY_WAIT_MS / 60_000),
            Waited::Unread(Seen::Closed) => {
                "ChatGPT 那个会话的标签页已经关了，驿窗读不到回信".to_owned()
            }
            Waited::Unread(Seen::Disconnected) => {
                "Chrome 插件没连上，驿窗读不到 ChatGPT".to_owned()
            }
            Waited::Unread(_) => {
                "ChatGPT 标签页不应答（可能掉了登录或停在错误页），驿窗读不到回信".to_owned()
            }
            Waited::Quiet => format!(
                "ChatGPT 写到一半没了动静（{} 分钟没在写）",
                WRITING_FRESH_MS / 60_000
            ),
            Waited::TooLong => format!("ChatGPT 写了 {} 小时还没写完", REPLY_MOST_MS / 3_600_000),
        }
    }
}

impl Book {
    /// 返回（账本是否变化、是否确实交给插件）；发送只写本机通道，不等网页。
    pub fn read_again(
        &mut self,
        id: &str,
        now: i64,
        send: impl FnOnce() -> Result<(), String>,
    ) -> (bool, bool) {
        let Some(h) = self
            .get_mut(id)
            .filter(|h| h.live() && matches!(h.phase, Phase::Delivered | Phase::Working))
        else {
            return (false, false);
        };
        let mut read = h.gate.rereading;
        if read.epoch != h.phase_at {
            read = Reading {
                epoch: h.phase_at,
                ..Default::default()
            };
        }
        if read.stopped || read.failed {
            return (false, false);
        }
        let wait = AGAIN_MS << read.attempts.min(MISSES_MOST);
        if read.at != 0 && now - read.at < wait {
            return (false, false);
        }
        if read.attempts >= READ_MOST {
            return (stop_reading(h, now), false);
        }
        let sent = match send() {
            Err(error) => {
                agent_hud_runtime::note!("{error}");
                read.at = now - wait + RETRY_MS;
                false
            }
            Ok(()) => {
                read.at = now;
                read.attempts += 1;
                true
            }
        };
        h.gate.rereading = read;
        (true, sent)
    }

    /// Chrome 插件没连上：等回信的接力都记下「读不了」，到头时照实说（#544）。
    /// 有变化才返回真，调用方据此决定要不要写盘。
    pub fn unread_while_off(&mut self) -> bool {
        let mut changed = false;
        for h in &mut self.list {
            if !(h.live() && matches!(h.phase, Phase::Delivered | Phase::Working)) {
                continue;
            }
            let read = &mut h.gate.rereading;
            if read.epoch != h.phase_at {
                *read = Reading {
                    epoch: h.phase_at,
                    ..Default::default()
                };
            }
            changed |= read.seen != Seen::Disconnected || read.stale || read.unready;
            (read.seen, read.stale, read.unready) = (Seen::Disconnected, false, false);
        }
        changed
    }

    pub fn reread_result(&mut self, id: &str, outcome: Option<&str>, now: i64) -> bool {
        let Some(h) = self
            .get_mut(id)
            .filter(|h| h.live() && matches!(h.phase, Phase::Delivered | Phase::Working))
        else {
            return false;
        };
        let read = &mut h.gate.rereading;
        if read.epoch != h.phase_at || read.stopped {
            return false;
        }
        h.resumed_read(outcome, now);
        let read = &mut h.gate.rereading;
        read.saw(outcome);
        let failed = std::mem::replace(&mut read.failed, outcome == Some("failed"));
        // An answer told and taken moved the phase on (checked above); one
        // told but not taken is an older round's and brings nothing (#539
        // round 4, 2026-11-26: read for twelve hours past the limit).
        if outcome == Some("streaming") {
            read.streamed = now;
            read.attempts = 0;
            return true;
        }
        if let Some(changed) = h.failed_read(failed, now) {
            return changed;
        }
        if h.gate.rereading.attempts >= READ_MOST {
            return stop_reading(h, now);
        }
        false
    }
}

fn stop_reading(h: &mut Handoff, now: i64) -> bool {
    let reason = l10n::text(
        &format!("驿窗连续 {READ_MOST} 次没能读回 ChatGPT 回信，已停止自动重读。请打开对应的 ChatGPT 标签页核对；需要再读时，在接力卡点「继续自动」。"),
        &format!("PostPane could not read back the ChatGPT answer in {READ_MOST} attempts and stopped automatic rereads. Please check its ChatGPT tab; choose Resume auto on the handoff card to try again."),
    );
    h.gate.rereading.stopped = true;
    if h.auto {
        h.halt = Some(reason.clone());
    }
    h.auto = false;
    h.steps
        .push(Step::new(now, StepKind::Fail, Some(&reason)).by_auto());
    h.updated_at = now;
    true
}

#[cfg(test)]
mod tests {
    use super::super::super::{Book, Cause, Trouble};
    use super::*;

    const SILENT: &str = "ChatGPT 30 分钟没回信";
    const MIN: i64 = 60 * 1000;

    /// Asked at 2: a review ChatGPT has, read again and found writing at `at`.
    fn asked() -> (Book, String) {
        let mut book = Book::default();
        let handoff = book.begin("s1", None, "修登录", None, "请审核", 1);
        book.opened(&handoff.id, "c1", 2);
        (book, handoff.id)
    }
    fn writing(book: &mut Book, id: &str, at: i64) {
        book.list[0].gate.rereading.at = 0;
        book.read_again(id, at, || Ok(()));
        assert!(book.reread_result(id, Some("streaming"), at));
    }
    fn halt(book: &Book) -> String {
        book.list[0].halt.clone().unwrap_or_default()
    }

    // 11-24 #319: ChatGPT wrote for 54 minutes and was stopped at 30.
    #[test]
    fn writing_past_half_an_hour_is_waited_on_until_it_goes_quiet() {
        let (mut book, id) = asked();
        writing(&mut book, &id, 2 + 28 * MIN);
        assert!(!book.overdue(2 + 31 * MIN, SILENT, "没人领"));
        writing(&mut book, &id, 2 + 31 * MIN);
        assert!(!book.overdue(2 + 36 * MIN, SILENT, "没人领"));
        assert!(book.list[0].auto);
        // Five minutes with no word of writing: it stopped midway.
        assert!(book.overdue(2 + 37 * MIN, SILENT, "没人领"));
        assert!(halt(&book).contains("midway"), "{}", halt(&book));
        assert_eq!(
            book.list[0].steps.last().unwrap().cause,
            Some(Cause::NoAnswer)
        );
        let untold = book.untold(0);
        assert_eq!(untold[0].2, Trouble::NoAnswer(Waited::Quiet));
    }

    // #669, 2026-12-12 00:29: Chrome was closed while ChatGPT wrote; the stop
    // said it had gone quiet midway.
    #[test]
    fn quiet_for_a_reason_known_says_the_reason() {
        let (mut book, id) = asked();
        writing(&mut book, &id, 2 + 5 * MIN);
        assert!(book.unread_while_off());
        let late = 2 + 31 * MIN;
        assert!(book.overdue(late, SILENT, "没人领"));
        assert!(halt(&book).contains("not connected"), "{}", halt(&book));
        assert_eq!(
            book.untold(0)[0].2,
            Trouble::NoAnswer(Waited::Unread(Seen::Disconnected))
        );
    }

    #[test]
    fn writing_on_and_on_stops_at_two_hours() {
        let (mut book, id) = asked();
        let mut at = 2 + 28 * MIN;
        while at < 2 + REPLY_MOST_MS {
            writing(&mut book, &id, at);
            assert!(!book.overdue(at + MIN, SILENT, "没人领"), "{at}");
            at += 2 * MIN;
        }
        writing(&mut book, &id, 2 + REPLY_MOST_MS);
        assert!(book.overdue(3 + REPLY_MOST_MS, SILENT, "没人领"));
        assert!(halt(&book).contains("2 hours"), "{}", halt(&book));
        assert_eq!(book.untold(0)[0].2, Trouble::NoAnswer(Waited::TooLong));
    }

    #[test]
    fn never_writing_stops_at_half_an_hour_as_before() {
        assert_eq!(
            Waited::Quiet.why(),
            "ChatGPT 写到一半没了动静（5 分钟没在写）"
        );
        assert_eq!(Waited::TooLong.why(), "ChatGPT 写了 2 小时还没写完");
        let (mut book, _) = asked();
        assert!(!book.overdue(2 + REPLY_WAIT_MS, SILENT, "没人领"));
        assert!(book.overdue(3 + REPLY_WAIT_MS, SILENT, "没人领"));
        assert!(halt(&book).starts_with(SILENT));
        assert_eq!(book.untold(0)[0].2, Trouble::NoAnswer(Waited::Silent));
    }

    // Writing heard in an earlier phase (before 「继续自动」) is not this wait's.
    #[test]
    fn writing_heard_before_the_wait_began_again_does_not_count() {
        let (mut book, id) = asked();
        writing(&mut book, &id, 2 + 29 * MIN);
        book.list[0].phase_at = 2 + 30 * MIN;
        let late = 2 + 30 * MIN + REPLY_WAIT_MS + 1;
        assert_eq!(book.list[0].wait_over(late), Some(Waited::Silent));
    }

    #[test]
    fn what_a_read_found_is_kept_by_name() {
        let read: Reading = serde_json::from_str(
            r#"{"epoch":2,"at":5,"attempts":1,"stopped":false,"seen":"closed"}"#,
        )
        .unwrap();
        assert_eq!(read.seen, Seen::Closed);
        assert_eq!(Seen::of(Some("unreachable")), Seen::Unreachable);
        assert_eq!(Seen::of(Some("waiting")), Seen::Other);
        // 旧版只认得这几种取值：断过线的另记一项，旧版读到时忽略（#669）。
        let stale = Reading {
            stale: true,
            ..Reading::default()
        };
        let kept = serde_json::to_value(stale).unwrap();
        assert_eq!(
            (&kept["seen"], &kept["stale"]),
            (&"other".into(), &true.into())
        );
        assert_eq!(stale.unread(), Some(Seen::Stale));
    }

    // A file written before the time was kept still reads.
    #[test]
    fn a_reading_kept_before_reads_with_no_writing() {
        let read: Reading =
            serde_json::from_str(r#"{"epoch":2,"at":5,"attempts":1,"stopped":false}"#).unwrap();
        assert_eq!(read.streamed, 0);
        assert_eq!(read.seen, Seen::Other);
    }
}
