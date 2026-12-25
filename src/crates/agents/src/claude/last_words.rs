//! The words a turn ended on, read again from its log: a checkpoint keeps
//! nothing a session said.
use super::{transcript::request_copy, AGENT as CLAUDE};
use crate::transcript::live::{LiveLog, Turn};
use serde_json::Value;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

/// How far from its end a log is read: where nearly every turn's last words
/// are, then for one that ended among long lines.
const REACH: [u64; 2] = [64 << 10, 1 << 20];

/// The message `turn`, the latest of the log at `path`, ended on, as reading
/// the whole log gives it; None when the log has gone on since, or when that
/// far from its end holds none.
pub fn last_words(path: &Path, turn: &Turn) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    REACH.into_iter().find_map(|reach| {
        let start = length.saturating_sub(reach);
        let mut end = Vec::new();
        file.seek(SeekFrom::Start(start)).ok()?;
        (&file).take(reach).read_to_end(&mut end).ok()?;
        let mut log = LiveLog::new(path, CLAUDE.id);
        // The turn as it stood before any of its lines was read.
        log.turns.push_back(Turn {
            running: true,
            outcome: None,
            observed: turn.started.unwrap_or(i64::MIN),
            ..turn.clone()
        });
        // Read from within the log, the first line is not whole.
        let lines = end.split(|byte| *byte == b'\n');
        for line in lines.skip(usize::from(start > 0)) {
            let Ok(line) = serde_json::from_slice::<Value>(line) else {
                continue;
            };
            if !request_copy(&line) && log.accepts(CLAUDE.id, &line) {
                log.ingest(CLAUDE.id, &line);
            }
        }
        let read = log.turns.pop_back()?;
        (!read.running && read.observed == turn.observed)
            .then_some(read.message)
            .flatten()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Log;
    use serde_json::json;

    fn said(at: u32, role: &str, content: Value) -> Value {
        json!({"type": role, "timestamp": format!("2026-12-20T08:00:{at:02}Z"), "uuid": format!("u{at}"),
            "message": {"id": format!("m{at}"), "role": role, "content": content}})
    }

    fn ended(at: u32, words: &str) -> Value {
        let mut line = said(at, "assistant", json!([{"type": "text", "text": words}]));
        line["message"]["stop_reason"] = json!("end_turn");
        line
    }

    /// The log of `lines`, and its latest turn as a checkpoint keeps it with
    /// the words reading it whole gave.
    fn log(lines: &[Value]) -> (tempfile::NamedTempFile, Turn, Option<String>) {
        let file = tempfile::NamedTempFile::new().unwrap();
        let text = lines.iter().map(|line| format!("{line}\n"));
        std::fs::write(file.path(), text.collect::<String>()).unwrap();
        let mut read = Log::new(file.path().into(), CLAUDE.id);
        lines.iter().for_each(|line| read.parse(line));
        let mut turn = read.live.turns.pop_back().unwrap();
        let words = turn.message.take();
        (file, turn, words)
    }

    #[test]
    fn a_turns_last_words_are_those_reading_its_whole_log_gives() {
        let closing = "改好了。\n\n**当前状态**：〔等你决定〕差装机。\n**下一步**：回「装机」。";
        let long = "x".repeat(100 << 10);
        let before = said(1, "user", json!("先看看"));
        let asked = said(5, "user", json!("继续做"));
        let working = said(
            6,
            "assistant",
            json!([{"type": "text", "text": "我先查一下。"}]),
        );
        let result = said(
            7,
            "user",
            json!([{"type": "tool_result", "tool_use_id": "t", "content": long}]),
        );
        let after = json!({"type": "ai-title", "aiTitle": long});
        for lines in [
            vec![asked.clone(), ended(8, closing)],
            vec![
                before.clone(),
                ended(2, "好。"),
                asked.clone(),
                working.clone(),
                ended(8, closing),
            ],
            // The prompt is further back than the end first read, or the
            // words themselves are.
            vec![asked.clone(), working, result, ended(8, closing)],
            vec![asked.clone(), ended(8, closing), after],
        ] {
            let (file, turn, words) = log(&lines);
            assert!(words.as_ref().unwrap().contains("回「装机」"));
            assert_eq!(last_words(file.path(), &turn), words);
        }

        // The log went on after its checkpoint, or its end holds no words.
        let (_file, turn, _) = log(&[asked.clone(), ended(8, closing)]);
        let next = said(9, "user", json!("装机"));
        for more in [vec![next.clone()], vec![next, ended(10, "装好了。")]] {
            let (longer, _, _) = log(&[vec![asked.clone(), ended(8, closing)], more].concat());
            assert_eq!(last_words(longer.path(), &turn), None);
        }
        let far = json!({"type": "ai-title", "aiTitle": "x".repeat(2 << 20)});
        let (file, turn, _) = log(&[asked, ended(8, closing), far]);
        assert_eq!(last_words(file.path(), &turn), None);
        assert_eq!(last_words(&file.path().join("gone"), &turn), None);
    }
}
