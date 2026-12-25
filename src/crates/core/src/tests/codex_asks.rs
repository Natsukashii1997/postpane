//! The questions Codex threads ask while they work on, as cards: they can
//! only be answered in Codex, whose own channel to them is gone (#796).
use super::*;

const TITLE: &str = "要不要先装机？";

/// A Codex log under `home`: one running turn that asked `TITLE` and was told
/// the question was taken. Returns its path.
fn asking(home: &Path, session: &str, source: &str, originator: &str) -> PathBuf {
    let dir = home.join(".codex/sessions/2026/12/26");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(format!("rollout-{session}.jsonl"));
    let questions = json!({"questions": [
        {"title": TITLE, "options": ["先装机", "先不装"]},
        {"title": "先合哪个？", "options": ["796", "797"]},
    ]});
    append(
        &path,
        &[
            (
                "session_meta",
                json!({"id": session, "timestamp": Utc::now().to_rfc3339(), "cwd": "/w/repo",
                "source": source, "originator": originator}),
            ),
            (
                "event_msg",
                json!({"type": "task_started", "turn_id": "t1"}),
            ),
            (
                "response_item",
                json!({"type": "function_call", "name": "request_user_input_async",
                "call_id": "call-1", "arguments": questions.to_string()}),
            ),
            (
                "response_item",
                json!({"type": "function_call_output", "call_id": "call-1",
                "output": "{\"accepted\":true}"}),
            ),
        ],
    );
    path
}

fn append(path: &Path, lines: &[(&str, Value)]) {
    use std::io::Write;
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .unwrap();
    for (kind, payload) in lines {
        let line = json!({"timestamp": Utc::now().to_rfc3339(), "type": kind, "payload": payload});
        writeln!(file, "{line}").unwrap();
    }
}

fn reply(answered: &[usize]) -> (&'static str, Value) {
    let answers = answered
        .iter()
        .map(|index| {
            let key = json!(["request_user_input_async", "call-1", index]).to_string();
            json!({"questionItemId": key, "question": "?", "answer": "先装机"})
        })
        .collect::<Vec<_>>();
    let text = format!(
        "<send_user_message_question_reply>\n{}\n</send_user_message_question_reply>",
        json!(answers)
    );
    (
        "response_item",
        json!({"type": "message", "role": "user", "content": [{"type": "input_text", "text": text}]}),
    )
}

fn snapshot(backend: &mut AgentHudCore) -> Value {
    backend.file_changes(None);
    backend.request("snapshot", json!({})).unwrap()
}

fn cards(snapshot: &Value) -> Vec<Value> {
    snapshot["approvals"].as_array().unwrap().clone()
}

const THREAD: &str = "00000001-0796-4000-8000-000000000796";

#[test]
fn a_question_a_codex_thread_asks_while_working_is_a_card_until_it_is_answered() {
    let temp = tempfile::tempdir().unwrap();
    let log = asking(temp.path(), THREAD, "vscode", "Codex Desktop");
    let mut backend = fixture(temp.path());
    let shown = snapshot(&mut backend);
    let row = &shown["sessions"][0];
    assert_eq!(row["state"], "waiting");
    assert_eq!(
        row["navigationTarget"],
        json!({"kind": "codex-thread", "id": THREAD})
    );
    let card = &cards(&shown)[0];
    assert_eq!(cards(&shown).len(), 1);
    for (key, value) in [
        ("source", json!("codex")),
        ("vendor", json!("Codex")),
        ("sessionId", json!(THREAD)),
        ("kind", json!("question")),
        ("title", json!(TITLE)),
        ("cwd", json!("/w/repo")),
        // Nothing outside the app can hand it the answer.
        ("answersQuestion", json!(false)),
    ] {
        assert_eq!(card[key], value, "{key}");
    }
    let asked = |card: &Value| {
        card["questions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|question| question["question"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(asked(card), [TITLE, "先合哪个？"]);
    assert_eq!(
        card["questions"][0]["options"],
        json!([{"label": "先装机"}, {"label": "先不装"}])
    );

    // Its words come back after a restart: no checkpoint keeps them.
    drop(backend);
    let mut backend = fixture(temp.path());
    assert_eq!(
        asked(&cards(&snapshot(&mut backend))[0]),
        [TITLE, "先合哪个？"]
    );

    append(&log, &[reply(&[0])]);
    assert_eq!(asked(&cards(&snapshot(&mut backend))[0]), ["先合哪个？"]);
    append(&log, &[reply(&[1])]);
    let shown = snapshot(&mut backend);
    assert!(cards(&shown).is_empty());
    assert_eq!(shown["sessions"][0]["state"], "running");
}

#[test]
fn a_question_put_away_stays_away_and_goes_with_its_turn() {
    let temp = tempfile::tempdir().unwrap();
    let log = asking(temp.path(), THREAD, "vscode", "Codex Desktop");
    let mut backend = fixture(temp.path());
    let id = cards(&snapshot(&mut backend))[0]["id"].clone();
    backend
        .request(
            "answer_request",
            json!({"id": id, "decision": {"kind": "leave"}}),
        )
        .unwrap();
    assert!(cards(&snapshot(&mut backend)).is_empty());
    append(
        &log,
        &[(
            "event_msg",
            json!({"type": "task_complete", "turn_id": "t1"}),
        )],
    );
    let shown = snapshot(&mut backend);
    assert!(cards(&shown).is_empty());
    assert_eq!(shown["sessions"][0]["state"], "idle");
}

#[test]
fn a_question_whose_turn_was_left_behind_is_to_be_checked_not_answered() {
    let temp = tempfile::tempdir().unwrap();
    asking(temp.path(), THREAD, "vscode", "Codex Desktop");
    let mut backend = fixture(temp.path());
    let shown = snapshot(&mut backend);
    assert_eq!(cards(&shown).len(), 1);
    // The app quit: its log says nothing more, and it has no turn at work.
    let later = Utc::now().timestamp_millis() + 31 * 60_000;
    crate::snapshot::PINNED_CLOCK.set(Some(later));
    let shown = snapshot(&mut backend);
    assert!(cards(&shown).is_empty());
    let row = &shown["sessions"][0];
    assert_eq!(row["state"], "waiting");
    assert_eq!(row["liveFacts"]["requests"][0]["stale"], true);
}

#[test]
fn a_run_another_program_started_asks_nobody() {
    let temp = tempfile::tempdir().unwrap();
    asking(temp.path(), THREAD, "exec", "codex_exec");
    let other = "00000002-0796-4000-8000-000000000796";
    asking(temp.path(), other, "vscode", "Claude Code");
    let mut backend = fixture(temp.path());
    let shown = snapshot(&mut backend);
    assert!(cards(&shown).is_empty());
    let off = shown["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["offSidebar"].clone())
        .collect::<Vec<_>>();
    assert_eq!(off, ["script", "script"]);
}

#[test]
fn a_question_codexs_own_channel_shows_has_one_card() {
    let temp = tempfile::tempdir().unwrap();
    asking(temp.path(), THREAD, "vscode", "Codex Desktop");
    let mut backend = fixture(temp.path());
    let asked = [0, 1].map(|index| {
        let key = json!(["request_user_input_async", "call-1", index]).to_string();
        json!({"id": key, "answerKey": key, "question": TITLE, "options": []})
    });
    let own = json!({"source": "codex", "sessionId": THREAD, "kind": "question", "answersQuestion": true,
        "questions": asked});
    let ticket = backend
        .requests()
        .register_native("codex-desktop-question:1".into(), own, 0);
    let shown = cards(&snapshot(&mut backend));
    assert_eq!(shown.len(), 1);
    assert_eq!(shown[0]["id"], "codex-desktop-question:1");
    drop(ticket);
}
