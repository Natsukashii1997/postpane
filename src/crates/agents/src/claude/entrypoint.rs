//! Whose entrypoint a Claude Code log names. `claude -p` run inside a desktop
//! session inherits that session's `CLAUDE_CODE_ENTRYPOINT`, so its lines say
//! `claude-desktop` as a desktop tab's do; since 2.1.334 at the latest they
//! also say `entrypointInherited: true`, which a tab's own lines never do.
use serde_json::Value;
use std::{
    fs::File,
    io::{BufRead, BufReader, Read},
    path::Path,
};

/// How far into a log its first line with an entrypoint is looked for: a few
/// lines of bookkeeping come before it.
const HEAD: u64 = 1024 * 1024;

/// Whether the log's first line with an entrypoint says it is inherited.
pub fn inherited(log: &Path) -> bool {
    let Ok(file) = File::open(log) else {
        return false;
    };
    BufReader::new(file.take(HEAD))
        .lines()
        .map_while(Result::ok)
        .filter(|line| line.contains("\"entrypoint\""))
        .filter_map(|line| serde_json::from_str::<Value>(&line).ok())
        .find(|line| line["entrypoint"].is_string())
        .is_some_and(|line| line["entrypointInherited"] == true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_logs_first_entrypoint_says_whether_it_is_its_own() {
        let temp = tempfile::tempdir().unwrap();
        let log = temp.path().join("s.jsonl");
        let reads = |lines: &[Value]| {
            let text: String = lines.iter().map(|line| format!("{line}\n")).collect();
            std::fs::write(&log, text).unwrap();
            inherited(&log)
        };
        // Bookkeeping lines name no entrypoint; a prompt can speak of one.
        let owner = json!({"type": "session-owner", "sessionId": "s"});
        let said = json!({"type": "queue-operation", "content": "why \"entrypoint\"?"});
        let nested =
            json!({"type": "user", "entrypoint": "claude-desktop", "entrypointInherited": true});
        let tab = json!({"type": "user", "entrypoint": "claude-desktop"});
        assert!(reads(&[owner.clone(), said.clone(), nested.clone()]));
        assert!(!reads(&[owner, said, tab, nested]));
        assert!(!reads(&[]));
        assert!(!inherited(&temp.path().join("gone.jsonl")));
    }
}
