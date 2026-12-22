//! What keeps a review's count and its commit whole on the host (#347, L3
//! round 2): one way back for a pass, checked against the pull request's
//! commit however it goes (P1-01, P1-09), and the words when a review is
//! refused for a review still with ChatGPT (P1-04) or a cap reached here
//! and not settled (P1-08).
use super::back::held_back_text;
use super::{back_text, Desk, Lines};
use crate::handoff::book::{self as book_file, Book};
use crate::handoff::book::{Handoff, Next};
use agent_hud_runtime::l10n;

/// Why a pass or a close was held back, and whether Claude sending the
/// pull request's current commit again sets it right: then the round trip
/// goes on, not left to the person (Fable review #8, review contract §4).
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Held {
    pub why: String,
    pub resend: bool,
}

impl Desk {
    /// Changes the book and keeps it on disk, or leaves it as it was and
    /// says why: for what must outlive a restart before anything goes.
    pub(super) fn change_kept(
        &self,
        change: impl FnOnce(&mut Book) -> bool,
    ) -> Result<bool, String> {
        let mut book = self.lock();
        let before = book.clone();
        if !change(&mut book) {
            return Ok(false);
        }
        let Some(data) = &self.data else {
            return Ok(true);
        };
        book_file::persist(data, &mut book)
            .map(|()| true)
            .map_err(|error| {
                *book = before;
                not_kept(&error)
            })
    }
    /// The words back for `handoff`'s newest answer `reply`, and, for a
    /// pass that does not hold for the commit under review, why: every
    /// way back, by hand or by itself, says the same.
    pub(super) fn back_words(
        &self,
        lines: &dyn Lines,
        handoff: &Handoff,
        reply: &str,
        held: bool,
    ) -> (String, Option<Held>) {
        // A 思维评审's close ends it as a pass does: words never known to
        // have gone in hold it back too (L3 P1-10).
        let blocked = matches!(handoff.outcome(), Next::Pass | Next::Close)
            .then(|| self.pass_blocked(lines, handoff))
            .flatten();
        // Not the pass's words with a word against them: words that say it
        // did not pass (L3 P1-09).
        let text = match &blocked {
            Some(held) => held_back_text(handoff, held),
            None => back_text(handoff, reply, held),
        };
        (text, blocked)
    }
}

/// A review of a pull request with no commit kept (from before the
/// review gate): no pass of it can be checked (P1-01).
pub(super) fn no_anchor(pr: &str) -> String {
    l10n::text(
        &format!("这张接力送审 {pr} 时没记受审提交（审核门之前开的），驿窗核对不了通过的是不是 PR 现在的版本，没有按通过结束：请用当前提交（head 填 40 位 SHA）重新送审"),
        &format!("This review of {pr} kept no commit (it began before the review gate), so PostPane cannot check the pass holds for the pull request now; not ended as a pass. Send the current commit (head, 40 digits) again"),
    )
}
/// The chain's newest handoff still waits on ChatGPT (P1-04).
pub(super) fn chain_busy(chain: &str, waiting: &str) -> String {
    l10n::text(
        &format!("审查链 {chain} 上一张接力（{waiting}）还在等 ChatGPT 回信，没有发出：等那封回信到了、算进轮数再接着送；不要了的话，等驿窗等到头停下后用 relay_end 结束那张，或请常浩结束。"),
        &format!("Review chain {chain}'s handoff {waiting} still waits on ChatGPT; nothing was sent. Send once its answer is in and counted; not wanted, end it with relay_end once PostPane stops waiting, or have the person end it."),
    )
}
/// A review here reached its cap and is not settled (P1-08).
pub(super) fn top_unsettled(chain: &str) -> String {
    l10n::text(
        &format!("这个会话或工作目录里的审查链 {chain} 已审到顶、还没了结，没有发出：接着审同一个目标，请常浩在会话里说一句，再填 chain 和 extra 送；确实是新的验收目标，也请常浩在会话里说一句再送（或由常浩在侧栏结束那张接力）。"),
        &format!("Review chain {chain} reached its cap in this session or working directory and is not settled; nothing was sent. To go on with it, have the person say so, then give chain and extra; for a new acceptance goal too, have the person say so in the session (or end that handoff), then send again."),
    )
}
/// The person's 「转回 Claude」 on a pass did not go: another send held
/// it (L3 P2-09).
pub(super) fn back_not_done() -> String {
    l10n::text(
        "这次没有转回：驿窗正在转这封回信，稍后看接力卡；还没转出去再点一次。",
        "Not sent back: PostPane is sending this answer; check the card shortly, and try again if it has not gone.",
    )
}
/// A review sent and not known to have gone in (L3 P1-10).
pub(super) fn unconfirmed() -> String {
    l10n::text(
        "这一轮送审驿窗没确认送到 ChatGPT（送出后没收到确认，或确认前驿窗重启），不知道这封回信审的是哪一版，没有按通过结束：请用当前提交（head 填 40 位 SHA）重新送审",
        "PostPane never heard this review went in to ChatGPT (no word after it was sent, or a restart first), so what the answer reviewed is not known; not ended as a pass. Send the current commit (head, 40 digits) again",
    )
}
/// Other words while a review waits on ChatGPT, or was never known to
/// have gone in (L3 P1-10).
pub(super) fn still_waiting() -> String {
    l10n::text(
        "这张接力上一段送审还在等 ChatGPT 回信（或没确认送到），没有发出：等回信到了再送；同一段话重送不会重复发。",
        "This handoff's review still waits on ChatGPT (or was never known to have gone in); nothing was sent. Send once the answer is in; the same words again are not sent twice.",
    )
}
/// Other words while an answer is being written in the conversation that
/// is not this handoff's review (#507 review P1-04).
pub(super) fn writing_other() -> String {
    let minutes = book_file::REPLY_WAIT_MS / 60_000;
    l10n::text(
        &format!("ChatGPT 正在这个会话里写另一个回答（不是这张接力送的，比如常浩自己在会话里发了话），没有发出。驿窗已让插件重读这个会话：页面说没在写就放行，过一两分钟原样重送；确实在写，等它写完再送。开始后 {minutes} 分钟没听到写完也不再拦。"),
        &format!("ChatGPT is writing another answer in this conversation (not to this handoff's words: the person may have asked something there); nothing was sent. PostPane has the conversation read again: if its page is not writing, the same words go in a minute or two; if it is, send once it is written. Not heard to end {minutes} minutes after it began, it holds nothing back."),
    )
}
/// Why the round trip stopped: words sent and never known to have gone in
/// (L3 P1-10).
pub(super) fn send_unconfirmed() -> String {
    l10n::text(
        "送审没确认送到 ChatGPT，自动往返停下，交还常浩：回信到了照样计一轮，但不按通过结束",
        "The review was never known to have gone in to ChatGPT; the auto round trip stopped, left to you: an answer counts, and cannot pass",
    )
}
/// What Claude hears when its words were never known to have gone in.
pub(super) fn sent_unknown(error: &str) -> String {
    l10n::text(
        &format!("驿窗没确认这段话送到了 ChatGPT（{error}），自动往返已停下交常浩。不要换一段话再送：同一段话重送不会重复发；它的回信到了也不会按通过结束。"),
        &format!("PostPane never heard these words went in to ChatGPT ({error}); the auto round trip stopped, left to the person. Do not send other words: the same words again are not sent twice, and an answer to them cannot pass."),
    )
}
/// The handoff ended or moved on while the review was made ready (round 5
/// P1-18): nothing was sent.
pub(super) fn moved_meanwhile() -> String {
    l10n::text(
        "接力状态已变化（这张接力刚被结束或被同一审查链的新接力接管），这一轮没有发出：请先看驿窗接力卡，确实要送再重新调用。",
        "The handoff changed meanwhile (ended, or taken over by a newer one of its chain); nothing was sent. Check the handoff card, then call again if it is still to go.",
    )
}
/// Word that a review went in, come after its answer (L3 P1-12).
pub(super) fn confirmed_late() -> String {
    l10n::text(
        "插件随后确认这一轮送审已送到；回信先到了，仍不按通过结束",
        "The extension later said this review went in; its answer came first, and still cannot pass",
    )
}
/// Word that PostPane's ask to mend the last lines went in, come after its
/// send gave up waiting and before the mended answer (#446).
pub(super) fn mending_confirmed_late() -> String {
    l10n::text(
        "插件随后确认补格式的话已送到；回信还没到，这次补格式算已送达",
        "The extension later said the ask to mend the last lines went in; its answer is not in yet, so it counts as gone in",
    )
}
/// What the session hears when send was never pressed for its words
/// (#466): they are not in the conversation, and may go again.
pub(super) fn not_sent(error: &str) -> String {
    l10n::text(
        &format!("这段话没送进 ChatGPT（{error}）：发送没有点下去，接力和发送前一样，自动往返没有停。可以直接再调用一次重送；连着几次都这样，请常浩看一眼 ChatGPT 那个标签页。"),
        &format!("These words did not go in to ChatGPT ({error}): send was never pressed, the handoff is as it was, and the auto round trip goes on. Call again to send them; if it keeps happening, ask the person to look at the ChatGPT tab."),
    )
}
/// What the card says of them.
pub(super) fn not_sent_note(error: &str) -> String {
    l10n::text(
        &format!("这一段没送成（{error}）：发送没有点下去，等会话重送"),
        &format!("These words did not go ({error}): send was never pressed; the session may send them again"),
    )
}
/// A review never known to have gone in was looked for and is not in its
/// conversation (#509): on the card.
pub(super) fn found_absent() -> String {
    l10n::text(
        "驿窗重新读了 ChatGPT 会话，里面没有这一段：这一段没送成，等会话重送",
        "PostPane read the conversation again and these words are not in it: they did not go; the session may send them again",
    )
}
/// An answer taken that was only the half of one (#669): on the card, in its
/// place.
pub(super) fn half_taken_back(chars: usize, failed: bool) -> String {
    if failed {
        return l10n::text(
            &format!("收到的 {chars} 字只是前半截：ChatGPT 这一轮出错停下了，没写完，不算回信"),
            &format!("The {chars} characters taken were the first half only: ChatGPT ran into an error and did not finish; not an answer"),
        );
    }
    l10n::text(
        &format!("收到的 {chars} 字只是前半截：刷新会话核实，ChatGPT 还在写，不算回信，接着等"),
        &format!("The {chars} characters taken were the first half only: its page, loaded again, shows ChatGPT still writing; not an answer, waited on"),
    )
}
/// Words ChatGPT drew as a prompt and never had (#669): the conversation,
/// read again, does not hold them. On the card.
pub(super) fn not_taken() -> String {
    l10n::text(
        "ChatGPT 页面先显示了这一段，实际没收下（电脑睡眠或断网），重新读会话里没有：这一段没送成",
        "The ChatGPT page showed these words and ChatGPT never had them (the machine slept, or the network went); the conversation, read again, does not hold them: they did not go",
    )
}
/// The same of PostPane's ask to mend the last lines, which goes once more.
pub(super) fn mending_vanished() -> String {
    l10n::text(
        &format!("补格式：{}，驿窗过一会儿再补一次", not_taken()),
        &format!(
            "The ask to mend the last lines: {}; PostPane asks once more in a while",
            not_taken()
        ),
    )
}
/// PostPane's ask to mend the last lines: send never pressed (#528).
pub(super) fn mending_not_sent(error: &str) -> String {
    l10n::text(
        &format!("补格式这一段没送成（{error}）：发送没有点下去，驿窗过一会儿再补一次"),
        &format!("The ask to mend the last lines did not go ({error}): send was never pressed; PostPane asks once more in a while"),
    )
}
/// PostPane's ask to mend the last lines: send never pressed once more
/// either (#544): why the round trip stopped.
pub(super) fn mending_never_sent(error: &str) -> String {
    l10n::text(
        &format!("补格式两次都没发出去：{error}"),
        &format!("The ask to mend the last lines did not go, twice: {error}"),
    )
}
/// A review looked for `FIND_MOST` times is still not known (#524): on the
/// card.
pub(super) fn finding_lost() -> String {
    let times = crate::handoff::book::FIND_MOST;
    l10n::text(
        &format!("驿窗去 ChatGPT 会话里找了 {times} 次仍查不清这一段送到没有，交常浩"),
        &format!("PostPane looked in the conversation {times} times and still cannot tell whether these words went in; left to the person"),
    )
}
/// Words that must be on disk before they go could not be kept.
pub(super) fn not_kept(error: &str) -> String {
    l10n::text(
        &format!("驿窗没能把这一轮送审记到磁盘（{error}），没有发出：稍后再送"),
        &format!("PostPane could not keep this review on disk ({error}); nothing was sent. Send again later"),
    )
}

/// A user asked for a change that could not be saved.
pub(super) fn not_saved(error: &str) -> String {
    l10n::text(
        &format!("驿窗没能把这次接力状态存到磁盘，操作没有生效，请稍后再试（{error}）"),
        &format!("PostPane could not save this handoff to disk, so the change did not take effect. Try again later ({error})"),
    )
}

/// The message may have gone out, but its delivery could not be saved.
pub(super) fn not_saved_after_send(error: &str) -> String {
    l10n::text(
        &format!("这段话可能已经转回会话，但驿窗没能把接力状态存到磁盘。请先查看接力卡，确认后再操作（{error}）"),
        &format!("The words may have gone back to the session, but PostPane could not save the handoff state. Check the handoff card before acting again ({error})"),
    )
}
/// What a restart says of words pending (L3 P1-10), in the language
/// stored (Core does not follow the setting yet then).
pub(super) fn pending_at_restart(chinese: bool) -> String {
    if chinese {
        "驿窗重启时这一轮送审还没确认送到 ChatGPT，自动往返停下，交还常浩：回信到了照样计一轮，但不按通过结束".to_owned()
    } else {
        "PostPane restarted before this review was known to have gone in; the auto round trip stopped, left to you: its answer counts, and cannot pass".to_owned()
    }
}

pub(super) fn repeated(confirmed: bool) -> String {
    if confirmed {
        l10n::text(
            "这段内容刚才已经送到 ChatGPT，还没回信，没有再送一次；回信会出现在驿窗侧栏。",
            "These words already reached ChatGPT and await an answer; they were not sent again. The answer shows in PostPane's sidebar.",
        )
    } else {
        l10n::text(
            "上一段是否送到 ChatGPT 还没确认，驿窗没有重发。请先在接力卡核对送达状态。",
            "Delivery to ChatGPT is still unconfirmed. PostPane did not resend. Check the handoff card for delivery status.",
        )
    }
}
