//! A turn whose log has said nothing for half an hour goes on for as long as
//! its client itself says the session is at work (#796): asleep, or waiting
//! for the model, it writes nothing.
use super::*;

const MINUTE: i64 = 60_000;
const SESSION: &str = "00000796-0000-4000-8000-000000000796";

/// A log under `home`, its lines written `ago` minutes ago.
fn log(home: &Path, file: &str, ago: i64, lines: &[Value]) {
    let at = (Utc::now() - chrono::Duration::milliseconds(ago * MINUTE)).to_rfc3339();
    let path = home.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut text = String::new();
    for line in lines {
        let mut line = line.clone();
        line["timestamp"] = json!(at);
        // Lines older than a Codex session itself are its parent's.
        if line["type"] == "session_meta" {
            line["payload"]["timestamp"] = json!(at);
        }
        text += &format!("{line}\n");
    }
    fs::write(path, text).unwrap();
}

fn state(core: &mut AgentHudCore) -> Value {
    let snapshot = core.request("snapshot", json!({})).unwrap();
    let rows = snapshot["sessions"].as_array().unwrap();
    let row = rows.iter().find(|row| row["id"] == SESSION);
    row.expect("the session is listed")["state"].clone()
}

#[test]
fn a_claude_turn_quiet_for_an_hour_runs_on_while_its_process_is_busy() {
    let home = tempfile::tempdir().unwrap();
    let lines = [
        json!({"sessionId": SESSION, "type": "user", "entrypoint": "claude-desktop",
        "message": {"role": "user", "content": "跑一个很久的命令"}}),
    ];
    let file = format!(".claude/projects/work/{SESSION}.jsonl");
    log(home.path(), &file, 58, &lines);
    let registers = |status: &str| {
        let file = home.path().join(".claude/sessions/500.json");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let entry =
            json!({"pid": 500, "sessionId": SESSION, "pidDomain": "darwin", "status": status});
        fs::write(file, entry.to_string()).unwrap();
    };
    registers("busy");
    let mut core = fixture(home.path());
    core.look();
    assert_eq!(state(&mut core), "running");

    registers("idle");
    assert!(core.look(), "its process is no longer busy");
    assert_eq!(state(&mut core), "idle");
}

/// The app marks the profile it runs in with a link, as Chromium does on Unix.
#[cfg(unix)]
mod codex_app {
    use super::*;

    /// A Codex turn that went to sleep `ago` minutes ago; with `over`, it ended.
    fn codex_turn(home: &Path, ago: i64, over: bool) {
        let mut lines = vec![
            json!({"type": "session_meta", "payload": {"id": SESSION, "cwd": "/w/repo",
                "source": "vscode", "originator": "Codex Desktop"}}),
            json!({"type": "event_msg", "payload": {"type": "task_started", "turn_id": "t1"}}),
            json!({"type": "response_item", "payload": {"type": "function_call", "name": "sleep",
                "call_id": "c1", "arguments": "{\"duration_ms\":3500000}"}}),
        ];
        if over {
            lines.push(
                json!({"type": "event_msg", "payload": {"type": "task_complete", "turn_id": "t1",
                "last_agent_message": "好了"}}),
            );
        }
        let file = format!(".codex/sessions/2026/12/26/rollout-{SESSION}.jsonl");
        log(home, &file, ago, &lines);
    }

    /// The desktop app under `home`, running, with `SESSION` at work.
    fn app(home: &Path) -> rusqlite::Connection {
        let profile = home.join("Codex");
        fs::create_dir_all(&profile).unwrap();
        let mark = format!("mac.local-{}", std::process::id());
        std::os::unix::fs::symlink(mark, profile.join("SingletonLock")).unwrap();
        fs::create_dir_all(home.join(".codex/sqlite")).unwrap();
        let database = rusqlite::Connection::open(home.join(".codex/sqlite/codex.db")).unwrap();
        database
            .execute_batch(
                "CREATE TABLE active_chat_turns (profile TEXT NOT NULL, account_id TEXT NOT NULL, \
                 user_id TEXT NOT NULL, thread_id TEXT NOT NULL, launch_id TEXT NOT NULL, \
                 observed_at_ms INTEGER NOT NULL, \
                 PRIMARY KEY (profile, account_id, user_id, thread_id)) WITHOUT ROWID;",
            )
            .unwrap();
        database
            .execute(
                "INSERT INTO active_chat_turns VALUES (?1, 'a', 'u', ?2, 'l', 0)",
                [profile.to_str().unwrap(), SESSION],
            )
            .unwrap();
        database
    }

    #[test]
    fn a_codex_turn_quiet_for_an_hour_runs_on_while_the_app_has_it_at_work() {
        let home = tempfile::tempdir().unwrap();
        codex_turn(home.path(), 58, false);
        let app = app(home.path());
        let mut core = fixture(home.path());
        core.look();
        assert_eq!(state(&mut core), "running");

        let changed = json!({"changesOnly": true});
        let unchanged = core.request("snapshot", changed.clone()).unwrap();
        assert_eq!(unchanged, json!({"unchanged": true}));
        app.execute("DELETE FROM active_chat_turns", []).unwrap();
        assert!(core.look(), "the app no longer has it at work");
        let shown = core.request("snapshot", changed).unwrap();
        assert_eq!(shown["sessions"][0]["state"], "idle");
    }

    #[test]
    fn a_question_asked_an_hour_ago_is_a_card_while_the_app_has_its_turn_at_work() {
        let home = tempfile::tempdir().unwrap();
        let questions = json!({"questions": [{"title": "先合哪个？", "options": ["796", "797"]}]});
        let lines = [
            json!({"type": "session_meta", "payload": {"id": SESSION, "cwd": "/w/repo",
                "source": "vscode", "originator": "Codex Desktop"}}),
            json!({"type": "event_msg", "payload": {"type": "task_started", "turn_id": "t1"}}),
            json!({"type": "response_item", "payload": {"type": "function_call",
                "name": "request_user_input_async", "call_id": "c1",
                "arguments": questions.to_string()}}),
            json!({"type": "response_item", "payload": {"type": "function_call_output",
                "call_id": "c1", "output": "{\"accepted\":true}"}}),
        ];
        let file = format!(".codex/sessions/2026/12/26/rollout-{SESSION}.jsonl");
        log(home.path(), &file, 58, &lines);
        let app = app(home.path());
        let mut core = fixture(home.path());
        core.look();
        let cards = |core: &mut AgentHudCore| {
            let snapshot = core.request("snapshot", json!({})).unwrap();
            snapshot["approvals"].as_array().unwrap().len()
        };
        assert_eq!(cards(&mut core), 1);
        app.execute("DELETE FROM active_chat_turns", []).unwrap();
        assert!(core.look(), "the app no longer has it at work");
        assert_eq!(cards(&mut core), 0);
        assert_eq!(state(&mut core), "waiting");
    }

    #[test]
    fn a_list_that_cannot_be_read_stands_as_it_was_for_a_minute() {
        let home = tempfile::tempdir().unwrap();
        codex_turn(home.path(), 58, false);
        let app = app(home.path());
        let mut core = fixture(home.path());
        core.look();
        assert_eq!(state(&mut core), "running");
        app.execute_batch("ALTER TABLE active_chat_turns RENAME TO turns;")
            .unwrap();
        let now = Utc::now().timestamp_millis();
        let look = |core: &mut AgentHudCore, at: i64| {
            crate::snapshot::PINNED_CLOCK.set(Some(at));
            // The app writes on: its files are read again.
            app.execute_batch(&format!("CREATE TABLE \"{at}\" (id TEXT);"))
                .unwrap();
            core.look();
            state(core)
        };
        assert_eq!(look(&mut core, now), "running");
        assert_eq!(look(&mut core, now + 59_000), "running");
        // An app that keeps no such list any more would leave it for good.
        assert_eq!(look(&mut core, now + 60_000), "idle");
    }

    #[test]
    fn a_codex_turn_its_log_saw_end_is_over_whatever_the_app_still_has_at_work() {
        let home = tempfile::tempdir().unwrap();
        codex_turn(home.path(), 1, true);
        let _app = app(home.path());
        let mut core = fixture(home.path());
        core.look();
        assert_eq!(state(&mut core), "idle");
    }

    #[test]
    fn a_turn_the_app_left_behind_as_it_went_does_not_run_on() {
        let home = tempfile::tempdir().unwrap();
        codex_turn(home.path(), 58, false);
        let _app = app(home.path());
        let mut core = fixture(home.path());
        core.look();
        assert_eq!(state(&mut core), "running");
        fs::remove_file(home.path().join("Codex/SingletonLock")).unwrap();
        assert!(core.look(), "the app has gone");
        assert_eq!(state(&mut core), "idle");
    }
}
