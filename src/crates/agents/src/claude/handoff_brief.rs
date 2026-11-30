//! What a handoff card hands on (#617): the title, background and first
//! message of the `start_session` card a Claude session proposed, read again
//! from the one line its call is on, so PostPane can start that session
//! itself when the owner presses 开始. The Claude desktop app refuses a start
//! from a turn PostPane's plugin began, so the card's own session cannot.
use crate::transcript::live::DesktopAsk;
use serde_json::Value;
use std::{fs, path::Path};

/// The longest call line read: a handoff's first message is a few KiB.
const REACH: u64 = 1 << 20;

/// A handoff card's session, as its card proposed it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandoffBrief {
    /// 「【交接】…」, the new session's name.
    pub title: String,
    /// The new session's first message: the card's background, then its prompt.
    pub words: String,
    /// Whether the card asked for a worktree of its own.
    pub worktree: bool,
}

/// The brief of the handoff card `ask` from its call's line in the log at
/// `path`. None when the line is gone, longer than the reach, or holds no
/// handoff card with words to send.
pub fn handoff_brief(path: &Path, ask: &DesktopAsk) -> Option<HandoffBrief> {
    use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
    if ask.kind != "handoff" {
        return None;
    }
    let mut file = fs::File::open(path).ok()?;
    file.seek(SeekFrom::Start(ask.offset?)).ok()?;
    let mut line = Vec::new();
    BufReader::new(file.take(REACH))
        .read_until(b'\n', &mut line)
        .ok()?;
    if line.last() != Some(&b'\n') {
        return None;
    }
    let value = serde_json::from_slice::<Value>(&line).ok()?;
    let input = &value["message"]["content"]
        .as_array()?
        .iter()
        .find(|block| {
            block["type"] == "tool_use"
                && block["id"] == ask.id.as_str()
                && block["name"] == "mcp__ccd_session__start_session"
        })?["input"];
    brief(input)
}

/// The brief a `start_session` card's input stands for.
pub fn brief(input: &Value) -> Option<HandoffBrief> {
    let text = |key: &str| {
        input[key]
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty())
    };
    let title = text("title").filter(|title| title.starts_with("【交接】"))?;
    let words = match (text("background"), text("prompt")) {
        (Some(background), Some(prompt)) => format!("{background}\n\n{prompt}"),
        (None, Some(only)) | (Some(only), None) => only.to_owned(),
        (None, None) => return None,
    };
    Some(HandoffBrief {
        title: title.to_owned(),
        words,
        worktree: input["use_worktree"] == true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Write;

    fn card(id: &str, input: Value) -> String {
        json!({"type":"assistant","message":{"id":"msg_1","content":[
            {"type":"tool_use","id":id,"name":"mcp__ccd_session__start_session","input":input}
        ]}})
        .to_string()
    }

    fn ask(id: &str, offset: u64) -> DesktopAsk {
        DesktopAsk {
            id: id.into(),
            kind: "handoff".into(),
            question: "【交接】门 A".into(),
            response: None,
            recap: None,
            options: Vec::new(),
            at: 0,
            offset: Some(offset),
        }
    }

    #[test]
    fn a_handoff_cards_brief_is_its_background_then_its_prompt_from_its_line() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("log.jsonl");
        let first = "{\"type\":\"user\"}\n";
        let line = card(
            "toolu_hand",
            json!({"initiation":"own_initiative","title":"【交接】门 A","use_worktree":true,
                   "background":"仓库在 ~/work/niuma-home。","prompt":"接着做门 A。"}),
        );
        let mut file = fs::File::create(&path).unwrap();
        write!(file, "{first}{line}\n").unwrap();
        let brief = handoff_brief(&path, &ask("toolu_hand", first.len() as u64)).unwrap();
        assert_eq!(brief.title, "【交接】门 A");
        assert_eq!(brief.words, "仓库在 ~/work/niuma-home。\n\n接着做门 A。");
        assert!(brief.worktree);
        // Another call's id, or a line not where the card was, gives nothing.
        assert_eq!(
            handoff_brief(&path, &ask("toolu_other", first.len() as u64)),
            None
        );
        assert_eq!(handoff_brief(&path, &ask("toolu_hand", 0)), None);
    }

    #[test]
    fn a_card_without_the_handoff_title_or_any_words_has_no_brief() {
        assert_eq!(
            brief(&json!({"title":"别的任务","prompt":"做点什么"})),
            None
        );
        assert_eq!(brief(&json!({"title":"【交接】空的","prompt":"  "})), None);
        let only = brief(&json!({"title":"【交接】只有一句","prompt":"开工"})).unwrap();
        assert_eq!(only.words, "开工");
        assert!(!only.worktree);
    }
}
