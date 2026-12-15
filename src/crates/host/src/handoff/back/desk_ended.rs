//! 接力结束后关掉它的 ChatGPT 标签页（#542）：每次刷新告诉插件哪些会话的接力都已结束、
//! 哪些接力已结束、哪些会话还有接力在用，插件只关「驿窗接力」组里的标签页。
use super::{Desk, Lines};
use crate::handoff::book::{Book, Handoff, Phase, Status, StepKind};
use agent_hud_runtime::chatgpt::Ended;
use serde_json::Value;
use std::collections::BTreeSet;

/// The conversations every handoff of which is closed, in order. One a
/// handoff still opening, open or failed has is not: a failed one's tab is
/// where Changhao looks at what went wrong, and it may still bind.
///
/// Nor is one a review went into at the person's word (#598): it is theirs,
/// and its tab stays.
pub(crate) fn ended_conversations(book: &Book) -> Vec<String> {
    let live = live_conversations(book);
    let named: BTreeSet<_> = book
        .list
        .iter()
        .filter_map(|h| h.named.as_deref())
        .collect();
    let closed = book.list.iter().filter(|h| h.status == Status::Closed);
    let ended = closed
        .filter_map(|h| h.chatgpt_conversation.clone())
        .filter(|conversation| !live.contains(conversation))
        .filter(|conversation| !named.contains(conversation.as_str()));
    ended.collect::<BTreeSet<_>>().into_iter().collect()
}

/// The conversations a handoff not closed (opening, open or failed) has, in
/// order: a tab of one is kept, whatever opened it (review round 2, P2-09).
pub(crate) fn live_conversations(book: &Book) -> Vec<String> {
    let live = book.list.iter().filter(|h| h.status != Status::Closed);
    let conversations = live.filter_map(|h| h.chatgpt_conversation.clone());
    conversations.collect::<BTreeSet<_>>().into_iter().collect()
}

/// The handoffs closed, in order (#542 review P1-01): a tab one opened is
/// closed by it, though its opening failed and it never had a conversation.
pub(crate) fn ended_handoffs(book: &Book) -> Vec<String> {
    let ended = book.list.iter().filter(|h| h.status == Status::Closed);
    let ids = ended.map(|h| h.id.clone()).collect::<BTreeSet<_>>();
    ids.into_iter().collect()
}

// A background page can still be showing the previous reply, notably
// while the short answer to a format request is already available.
// Never skip a gap in the history to find an older pair with ids.
fn previous(h: &Handoff) -> Option<(&str, &str)> {
    use StepKind::{Ask, Format, Reply};
    let mut turns = h
        .steps
        .iter()
        .rev()
        .filter(|s| matches!(s.kind, Ask | Format | Reply));
    let current = turns.next()?;
    let answer = turns.next()?;
    let question = turns.next()?;
    if !matches!(current.kind, Ask | Format)
        || answer.kind != Reply
        || !matches!(question.kind, Ask | Format)
    {
        return None;
    }
    let prompt = question.asked_id.as_deref()?;
    let id = answer.key.as_deref()?;
    (!prompt.is_empty() && !id.is_empty() && current.asked_id.as_deref() != Some(prompt))
        .then_some((prompt, id))
}

/// The shadow switch alone cannot authorize an additional check: the
/// desk still has to be waiting on these exact, acknowledged words.
fn awaiting(book: &Book, ended: &mut Ended) {
    for h in book.list.iter().filter(|h| {
        h.status == Status::Open
            && h.auto
            && !h.unsure()
            && matches!(h.phase, Phase::Delivered | Phase::Working)
            && !(h.gate.rereading.epoch == h.phase_at
                && (h.gate.rereading.failed || h.gate.rereading.stopped))
    }) {
        let Some(prompt) = h
            .last_asked()
            .and_then(|step| step.asked_id.as_ref())
            .filter(|id| !id.is_empty())
        else {
            continue;
        };
        let Some(id) = &h.chatgpt_conversation else {
            continue;
        };
        ended.awaiting.push((id.clone(), prompt.clone()));
        ended.wait_epochs.push(h.phase_at);
        if let Some((prior, reply)) = previous(h) {
            ended.previous_turns.push((
                id.clone(),
                prompt.clone(),
                prior.to_owned(),
                reply.to_owned(),
            ));
        }
    }
}

impl Desk {
    /// The snapshot's handoffs as of `now`, and then the extension told what
    /// ended (#542): told after, so one the snapshot ends (24 hours idle) is
    /// told at once (review P2-03). The channel says it again only when it
    /// changes.
    pub(crate) fn projection_told(&self, lines: &dyn Lines, now: i64) -> Value {
        let snapshot = self.projection(now);
        let ended = {
            let book = self.lock();
            let mut state = Ended {
                conversations: ended_conversations(&book),
                handoffs: ended_handoffs(&book),
                live: live_conversations(&book),
                ..Ended::default()
            };
            awaiting(&book, &mut state);
            state
        };
        lines.ended(&ended);
        snapshot
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_conversation_is_ended_once_every_handoff_of_it_is_closed() {
        let mut book = Book::default();
        let first = book.begin("s1", None, "修登录", None, "brief", 10).id;
        assert!(book.opened(&first, "c1", 11));
        assert!(ended_conversations(&book).is_empty(), "open");
        assert!(book.end(&first, 12));
        assert_eq!(ended_conversations(&book), ["c1"]);
        // A new handoff taking the conversation on keeps it.
        let again = book.begin("s2", None, "修登录", None, "brief", 20).id;
        assert!(book.opened(&again, "c1", 21));
        assert!(ended_conversations(&book).is_empty(), "taken on again");
        // Closed as its session asks for another review: ended once more.
        book.begin("s2", None, "下一轮", None, "brief", 30);
        assert_eq!(ended_conversations(&book), ["c1"]);
    }

    #[test]
    fn a_failed_handoffs_conversation_is_not_ended() {
        let mut book = Book::default();
        let failed = book.begin("s1", None, "t", None, "brief", 10).id;
        assert!(book.failed(&failed, "没打开", 11));
        assert!(book.opened(&failed, "c2", 12), "bound late");
        book.list[0].status = Status::Failed;
        assert!(ended_conversations(&book).is_empty());
        // Ended by Changhao, it is.
        assert!(book.end(&failed, 13));
        assert_eq!(ended_conversations(&book), ["c2"]);
    }

    #[test]
    fn the_handoffs_ended_are_the_closed_ones_conversation_or_not() {
        let mut book = Book::default();
        let failed = book.begin("s1", None, "t", None, "brief", 10).id;
        assert!(book.failed(&failed, "没打开", 11));
        let open = book.begin("s2", None, "t", None, "brief", 12).id;
        assert!(book.opened(&open, "c3", 13));
        assert!(ended_handoffs(&book).is_empty());
        assert_eq!(live_conversations(&book), ["c3"]);
        assert!(book.end(&failed, 14));
        assert!(book.end(&open, 15));
        let mut both = vec![failed, open];
        both.sort();
        assert_eq!(ended_handoffs(&book), both);
    }
}
