//! Trouble before any answer came (#318): the conversation could not open,
//! or ChatGPT did not answer in time. Such trouble used to stay on the
//! sidebar, and the session that handed its work over waited on, unaware;
//! now it is told once, through the way words go back to it, and the
//! card's line for the trouble says whether it was.
use super::{Desk, Lines, Unsent, CLAUDE, CODEX};
use crate::handoff::book::{self, by_doer, Handoff, Trouble};
use agent_hud_runtime::l10n;

impl Desk {
    /// Tells each session of trouble its handoff ran into since the app
    /// started, once: openings that took too long and waits gone too long
    /// are found first. Nothing runs in the background for it: a session
    /// that cannot take it now finds it in its queue. Whether anything changed.
    #[cfg(test)]
    pub(crate) fn tell(&self, lines: &dyn Lines, now: i64) -> bool {
        self.tell_ready(lines, now, &serde_json::Value::Null)
    }
    pub(super) fn tell_ready(
        &self,
        lines: &dyn Lines,
        now: i64,
        snapshot: &serde_json::Value,
    ) -> bool {
        let mut changed = self.late(now);
        // Keep a timeout in the book while its Codex thread is busy. Once
        // accepted by the client's queue it can no longer be withdrawn.
        // tell_one rechecks the step after claiming the handoff.
        let untold = {
            let book = self.lock();
            let mut pending = book.untold(self.since);
            pending.retain(|(id, _, trouble)| {
                !matches!(
                    trouble,
                    Trouble::NoAnswer(_) | Trouble::Undrawn | Trouble::PromptUnread
                ) || !book.get(id).is_some_and(|h| codex_busy(h, snapshot))
            });
            pending
        };
        for (id, at, trouble) in untold {
            changed |= self.tell_one(lines, &id, at, &trouble, now);
        }
        changed
    }
    /// Tells `id`'s session of `trouble` at step `at`. Whether it did.
    pub(super) fn tell_one(
        &self,
        lines: &dyn Lines,
        id: &str,
        at: usize,
        trouble: &Trouble,
        now: i64,
    ) -> bool {
        let (how, conversation) = {
            // Words on their way meanwhile: told at the next look.
            let Ok(_sending) = self.claim(id) else {
                return false;
            };
            // The book's other changes wait till the words are out.
            let _telling = Telling::begin(self);
            // Still so (review of #318, P2-03): a retry, the auto round trip
            // on again or a newer handoff since makes it out of date.
            let handoff = {
                let book = self.lock();
                let still = book.untold_of(id, self.since).as_ref() == Some(&(at, trouble.clone()));
                book.get(id).filter(|_| still).cloned()
            };
            let Some(handoff) = handoff else {
                return false;
            };
            let (doer, session) = (
                handoff.doer.as_deref().unwrap_or(CLAUDE),
                &handoff.claude_session,
            );
            let text = notice_text(&handoff, trouble);
            // Its own id: told again after a restart, it leaves no second copy.
            let prompt = format!("{id}-n{at}");
            let sent = lines
                .reaches(doer, session)
                .map_err(Unsent::Failed)
                .and_then(|()| lines.reply(doer, session, &prompt, &text));
            let how = match sent {
                Ok(()) | Err(Unsent::Again) => told(),
                Err(Unsent::Failed(_)) => match lines.queue(doer, session, &prompt, &text) {
                    Ok(()) | Err(Unsent::Again) => told_queued(),
                    Err(Unsent::Failed(error)) => not_told(&error),
                },
            };
            (by_doer(&how, Some(doer)), handoff.chatgpt_conversation)
        };
        let told = self.change(|book| book.told(id, at, &how, now));
        // Turns ChatGPT reported meanwhile were held back, words being on
        // their way (`turn_waits`): taken now, in order.
        let caught = conversation.is_some_and(|conversation| self.caught_up(&conversation));
        told | caught
    }
}

// Use the snapshot being projected. Reading the app's backend again here
// would take its lock a second time. A quiet turn can still be in flight.
fn codex_busy(h: &Handoff, snapshot: &serde_json::Value) -> bool {
    h.doer.as_deref() == Some(CODEX)
        && snapshot["sessions"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|session| {
                let live = &session["liveFacts"];
                session["source"] == CODEX
                    && session["id"].as_str() == Some(h.claude_session.as_str())
                    && (matches!(
                        session["state"].as_str(),
                        Some("running" | "waiting" | "waitingForApproval")
                    ) || (!live["turnStartedAt"].is_null()
                        && live["endedAt"].is_null()
                        && live["outcome"].is_null()))
            })
}

/// A session being told of trouble: the book's other changes wait
/// (`Desk::quiet`) till it is dropped.
struct Telling<'a>(&'a Desk);
impl<'a> Telling<'a> {
    fn begin(desk: &'a Desk) -> Self {
        *desk.telling.lock().unwrap_or_else(|p| p.into_inner()) += 1;
        Self(desk)
    }
}
impl Drop for Telling<'_> {
    fn drop(&mut self) {
        *self.0.telling.lock().unwrap_or_else(|p| p.into_inner()) -= 1;
        self.0.told_out.notify_all();
    }
}

/// What the session is told: what went wrong, how the handoff stands, and
/// what to do — not to hand it over again by itself.
pub(super) fn notice_text(handoff: &Handoff, trouble: &Trouble) -> String {
    let what = match trouble {
        // The extension may still report it opened (`opened_late`), and the
        // handoff carries on: not told there will be no answer (P2-01).
        Trouble::NotOpened(error) => format!(
            "驿窗没能确认 ChatGPT 审核会话已打开（{error}）。先用 relay_list 核对接力 {}。已重试、接力不在列表或阶段已离开 failed 时，忽略这条旧通知。仅凭打开失败无法判断是否已发送。插件若稍后确认打开成功，驿窗会接回这次接力，回信照常转回这里。先不要再调用 relay_to_chatgpt。请向常浩说明当时的情况，只有确认未发，常浩才可以在驿窗接力卡上点「重试」。",
            handoff.id
        ),
        Trouble::NoAnswer(waited) => format!(
            "{}，驿窗的自动往返已经停下，这次接力交常浩处理。{}ChatGPT 之后回信，驿窗仍会收下：{}。先不要再调用 relay_to_chatgpt 重送。",
            waited.why(),
            waited.hint(),
            later(handoff)
        ),
        // Answered all the same: the person opening the tab draws it (#457).
        Trouble::Undrawn => format!(
            "当时 ChatGPT 已经答完，但标签页没画出回信，自动往返已经停下。仍未收回时可点开原 ChatGPT 标签页核实。{}。先不要再调用 relay_to_chatgpt 重送。",
            later(handoff)
        ),
        Trouble::PromptUnread => "ChatGPT 在那个对话里答完了一轮，但页面上看不到这一轮的提问（多半被 ChatGPT 做成了附件），认不出回的是不是这次送审，驿窗没有收下，自动往返已经停下。请向常浩说明，请常浩打开那个 ChatGPT 对话核对。先不要再调用 relay_to_chatgpt 重送，也不要当成审查已通过。".to_owned(),
        // Not ChatGPT being slow: what to fix is PostPane's extension (#548).
        Trouble::PageChanged(what) => format!(
            "{what}。这不是 ChatGPT 没回信：页面改了样子，驿窗读不到回信，这次接力交常浩处理（要先修驿窗的 Chrome 插件）。先不要再调用 relay_to_chatgpt 重送，请向常浩说明是 ChatGPT 页面改版、驿窗认不出页面。"
        ),
        // What it heard before no longer holds (#544, gaps 4, 5).
        Trouble::Confirmed => format!(
            "驿窗随后确认上一段话其实已经送到了 ChatGPT，之前说的「送达状态未知」不再成立。{}ChatGPT 的回信到了照常收下、转回这里，写「通过」的可以按通过结束。不要重送这一段。请向常浩说明上一段其实已送到。",
            if handoff.auto {
                "自动往返已经恢复，"
            } else {
                "自动往返仍停着（常浩暂停了，或还有别的原因），下一步等常浩决定；"
            }
        ),
        // Nothing more comes back by this one (#544, gap 15).
        Trouble::TakenOver(why) => format!(
            "{why}。这不是审查结论：这次接力不会再有回信转回这里。先不要再调用 relay_to_chatgpt 往那个会话送；还要接着审，请向常浩说明，由常浩决定怎么接。"
        ),
        // Not a failure: it may well have gone in (round 4 P1-14).
        Trouble::Unconfirmed => "驿窗没确认这一轮送审送到了 ChatGPT（送出后没收到确认，或确认前驿窗重启），送达状态未知，自动往返已经停下，这次接力交常浩处理。ChatGPT 若已收到并回信，驿窗仍会收下、照算一轮，但不按通过结束。先不要换一段话再送，也不要当成审查已通过；请向常浩说明这一轮送审状态未知。".to_owned(),
        // The round trip may stay stopped (review of #524, P2): an earlier
        // review never known to have gone in, or the person's pause.
        Trouble::Absent => format!(
            "驿窗没确认上一段送审送到了 ChatGPT，去会话里查了，上一段查明没送到：接力已恢复到发送前，{}。请把上一段送审原样重送（内容不变，再调用一次 relay_to_chatgpt）；连着几次都这样，请常浩看一眼 ChatGPT 那个标签页。",
            if handoff.auto {
                "自动往返没有停"
            } else {
                "自动往返仍停着（更早还有一段没确认送到，或常浩暂停了自动往返），重送前先向常浩说明"
            }
        ),
        // Not a failure either: it may yet have gone in.
        Trouble::Lost => format!(
            "驿窗去 ChatGPT 会话里找了 {} 次，仍查不清上一段送审送到没有，送达状态未知，这次接力交常浩处理。ChatGPT 若已收到并回信，驿窗仍会收下、照算一轮，但不按通过结束。先不要换一段话再送，也不要当成审查已通过；请向常浩说明这一轮送审状态未知、驿窗已查不清。",
            book::FIND_MOST
        ),
    };
    let head = match trouble {
        Trouble::Confirmed => book::correction_head(handoff),
        _ => book::notice_head(handoff),
    };
    if matches!(
        trouble,
        Trouble::NoAnswer(_) | Trouble::Undrawn | Trouble::PromptUnread
    ) {
        // A message already accepted by another client's queue can outlive
        // this stop. It is a dated observation, never an unconditional task.
        return format!("{head}这是当时的记录，接力 {}，已计 {} 轮。先用 relay_list 核对当前状态。若这张接力已不在列表、轮次或停因已变、已恢复或已收到回信，忽略本通知，不再要求常浩处理。只有仍在同一次暂停时才说明情况。记录如下。{what}",handoff.id,handoff.counted());
    }
    format!("{head}{what}")
}

/// What becomes of an answer that comes after the stop: it goes back all
/// the same (#410 S1); what comes next is the person's, but for a pass,
/// which ends the handoff.
fn later(handoff: &Handoff) -> &'static str {
    if handoff.thinking() {
        "回信会照样转回这里，收口以外的结论会写明下一步等常浩决定"
    } else {
        "回信会照样转回这里；写「通过」的驿窗结束接力，其他结论会写明下一步等常浩决定"
    }
}

/// What the card's line for the trouble ends with: sent, not yet taken up
/// (review of #318, P3-03).
pub(super) fn told() -> String {
    l10n::text("已发到 Claude 会话", "sent to the Claude session")
}
pub(super) fn told_queued() -> String {
    l10n::text(
        "已排进 Claude 会话的待发送队列",
        "queued for the Claude session",
    )
}
pub(super) fn not_told(error: &str) -> String {
    l10n::text(
        &format!("没能通知 Claude：{error}"),
        &format!("Claude could not be notified: {error}"),
    )
}
