//! Who does a handoff's work (#280, #282): Claude Code unless the record
//! says Codex. Texts name the doer as Claude; `by_doer` gives a Codex
//! one's as Codex. Moved out of book.rs (then handoffs.rs) for the 300-line ratchet.

use super::{Book, Handoff, StepKind};

#[derive(Clone, Debug, PartialEq)]
pub(super) struct Origin {
    turn: String,
    ask: usize,
    tag: Option<String>,
}

impl Book {
    /// Recorded before the send, but usable only for the corresponding booked
    /// Ask. A repeat never takes ownership. Format repairs keep the same Ask.
    pub fn bind_origin(&mut self, id: &str, turn: Option<&str>, request: Option<&str>) {
        let Some(h) = self.get_mut(id) else { return };
        h.gate.origin = turn
            .filter(|_| h.doer.as_deref() == Some("codex") && !h.thinking())
            .map(|turn| Origin {
                turn: turn.into(),
                ask: h.steps.iter().filter(|s| s.kind == StepKind::Ask).count() + 1,
                tag: request.map(|r| super::tagged(r, "")),
            });
    }
}
impl Handoff {
    pub fn has_origin(&self) -> bool {
        self.gate.origin.is_some()
    }
    pub fn receive_ask(&self, thread: &str, turn: &str) -> Option<usize> {
        let origin = self.gate.origin.as_ref()?;
        (self.live()
            && !self.back_unknown()
            && self.doer.as_deref() == Some("codex")
            && self.claude_session == thread
            && origin.turn == turn
            && matches!(
                self.phase,
                super::Phase::Sending
                    | super::Phase::Delivered
                    | super::Phase::Working
                    | super::Phase::Replied
            ))
        .then_some(origin.ask)
    }
    pub fn reply_origin(&self, thread: &str, prompt: &str) -> Option<&str> {
        let origin = self.gate.origin.as_ref()?;
        if self.doer.as_deref() != Some("codex")
            || self.claude_session != thread
            || !self.live()
            || self.unsure()
            || self.back_unknown()
            || self.prompt_for(StepKind::Back) != prompt
        {
            return None;
        }
        let mut asks = self
            .steps
            .iter()
            .enumerate()
            .filter(|(_, s)| s.kind == StepKind::Ask);
        let (at, ask) = asks.next_back()?;
        if asks.count() + 1 != origin.ask
            || origin.tag.as_deref().is_some_and(|tag| {
                !ask.text
                    .as_deref()
                    .is_some_and(|text| text.starts_with(tag))
            })
        {
            return None;
        }
        let last = self.steps[at + 1..].iter().rev().find(|s| {
            matches!(
                s.kind,
                StepKind::Format | StepKind::Reply | StepKind::Back | StepKind::Again
            )
        })?;
        (last.kind == StepKind::Reply).then_some(origin.turn.as_str())
    }
}

use agent_hud_runtime::claude_plugin::Opener;
use agent_hud_runtime::codex::{data_directory, turns};

/// The doer's name as texts give it.
pub fn doer_name(doer: Option<&str>) -> &'static str {
    match doer {
        Some("codex") => "Codex",
        _ => "Claude",
    }
}

/// `text`, which names the doer as Claude, as this doer's.
pub fn by_doer(text: &str, doer: Option<&str>) -> String {
    text.replace("Claude", doer_name(doer))
}

/// Who began a Codex thread's current turn, and when (#283): a relay it
/// started counts its rounds from one again once the person spoke up there.
pub fn codex_turn(thread: &str) -> Option<(Opener, i64)> {
    turns::current_turn(&data_directory().ok()?, thread)
}

/// Swipe launches carry their own code and their full words. For a letter
/// back, the timeline only holds an excerpt. Get the original fingerprint
/// under the desk lock, then release it before reading the transcript.
pub fn codex_began(app: &tauri::AppHandle, thread: &str, id: &str, words: &str) -> bool {
    use tauri::Manager;
    let Ok(home) = data_directory() else {
        return false;
    };
    if id.starts_with('L') {
        return turns::began_with(&home, thread, words);
    }
    let Some(desk) = app.try_state::<crate::handoff::Desk>() else {
        return false;
    };
    let step = delivery_step(&desk.lock(), thread, id);
    step.is_some_and(|s| began_in(&home, thread, &s))
}

fn delivery_step(book: &Book, thread: &str, id: &str) -> Option<super::Step> {
    use super::{Delivery, StepKind};
    // A queue turn itself has no delivery id. Do not credit one opener
    // to two pending deliveries of the same words in this thread.
    let letters = || {
        book.list
            .iter()
            .filter(|h| h.doer.as_deref() == Some("codex") && h.claude_session == thread)
            .flat_map(|h| h.steps.iter().rev())
            .filter(|s| matches!(s.kind, StepKind::Back | StepKind::Again))
    };
    let step = letters().find(|s| s.prompt.as_deref() == Some(id))?;
    let ambiguous = letters().any(|s| {
        s.prompt != step.prompt
            && s.key == step.key
            && matches!(s.delivery, Some(Delivery::Waiting | Delivery::Taken))
    });
    (!ambiguous).then(|| step.clone())
}

impl Book {
    /// Names the client doing `id`'s work, when not Claude Code (#280).
    pub fn set_doer(&mut self, id: &str, doer: &str) {
        self.get_mut(id)
            .into_iter()
            .for_each(|h| h.doer = Some(doer.into()));
    }
}

// A pasted copy, older identical reply, or identical first 600 characters
// cannot confirm a new delivery.
fn began_in(home: &std::path::Path, thread: &str, step: &super::Step) -> bool {
    let Some(expected) = step.key.as_deref() else {
        return false;
    };
    turns::rollout(home, thread).is_some_and(|path| {
        turns::turns(&path).iter().any(|t| {
            t.trigger.as_deref() == Some("queue")
                && t.at >= step.at
                && t.words.as_deref().is_some_and(|text| {
                    !text.trim().is_empty()
                        && (super::key(text) == expected
                            || super::key(super::unlabelled(text)) == expected)
                })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_name_the_doer() {
        let text = "转回 Claude 失败两次，交还常浩";
        assert_eq!(by_doer(text, None), text);
        assert_eq!(by_doer(text, Some("claude")), text);
        assert_eq!(
            by_doer(text, Some("codex")),
            "转回 Codex 失败两次，交还常浩"
        );
    }
}

#[test]
fn recovery_734_confirm_the_whole_queued_letter_not_the_display_excerpt() {
    use super::StepKind;
    use serde_json::json;
    let temp = tempfile::tempdir().unwrap();
    let day = temp.path().join("sessions/2026/11/09");
    std::fs::create_dir_all(&day).unwrap();
    let thread = "01a1be3c-e125-7411-a308-4169ce8921a9";
    let path = day.join(format!("rollout-2026-11-09T10-57-03-{thread}.jsonl"));
    let began = |text: &str, trigger: &str, step: &super::Step| {
        let started = json!({"timestamp":"2026-11-09T03:16:31.592Z","type":"event_msg","payload":{
            "type":"task_started","turn_attribution":{"turn_trigger":trigger}}});
        let said = json!({"type":"response_item","payload":{"type":"message","role":"user",
            "content":[{"type":"input_text","text":text}]}});
        std::fs::write(&path, format!("{started}\n{said}\n")).unwrap();
        began_in(temp.path(), thread, step)
    };
    let mut book = Book::default();
    let id = book.begin(thread, None, "t", None, "ask", 1).id;
    book.set_doer(&id, "codex");
    assert!(book.opened(&id, "c", 2));
    let prefix = "审".repeat(600);
    let full = format!("{prefix}请检查附件");
    assert!(book.returned(&id, StepKind::Back, &full, "h12-b1", true, 3));
    let mut step = book.get(&id).unwrap().steps.last().unwrap().clone();
    assert_ne!(step.text.as_deref(), Some(full.as_str()));
    assert!(began(&full, "queue", &step));
    assert!(began(
        &format!("[Agent HUD · 来自驿窗]\n\n{full}"),
        "queue",
        &step
    ));
    assert!(!began(&format!("{prefix}…另一封"), "queue", &step));
    assert!(!began(&full, "composer", &step));
    assert!(!began(&format!("引用：{full}"), "queue", &step));
    step.at = i64::MAX;
    assert!(!began(&full, "queue", &step));
    step.at = 3;
    step.key = None;
    assert!(!began(&full, "queue", &step));
}

#[test]
fn recovery_734_a_single_queue_event_cannot_start_two_identical_pending_letters() {
    let mut book = Book::default();
    for (thread, tag) in [("t", "one"), ("x", "other"), ("t", "two")] {
        let id = book
            .begin(thread, None, tag, None, "ask", book.list.len() as i64 + 1)
            .id;
        book.set_doer(&id, "codex");
        assert!(book.opened(&id, tag, 10));
        assert!(book.returned(&id, super::StepKind::Back, "same", tag, true, 11));
        assert_eq!(delivery_step(&book, "t", "one").is_some(), tag != "two");
    }
    assert!(delivery_step(&book, "t", "two").is_none());
    assert!(delivery_step(&book, "x", "other").is_some());
}
