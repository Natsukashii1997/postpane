//! Who does a handoff's work (#280, #282): Claude Code unless the record
//! says Codex. Texts name the doer as Claude; `by_doer` gives a Codex
//! one's as Codex. Moved out of book.rs (then handoffs.rs) for the 300-line ratchet.

use super::Book;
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

/// Whether a Codex thread began a turn with `words` (#283): words back that
/// its queue still calls queued have started.
pub fn codex_began(thread: &str, words: &str) -> bool {
    data_directory().is_ok_and(|home| turns::began_with(&home, thread, words))
}

impl Book {
    /// Names the client doing `id`'s work, when not Claude Code (#280).
    pub fn set_doer(&mut self, id: &str, doer: &str) {
        self.get_mut(id)
            .into_iter()
            .for_each(|h| h.doer = Some(doer.into()));
    }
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

// Keep the storage boundary injectable for an isolated transcript.
fn began_in(home: &std::path::Path, thread: &str, step: &super::Step) -> bool {
    turns::began_with(home, thread, step.text.as_deref().unwrap_or_default())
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
