//! Which sessions the sidebar leaves out (`offSidebar`): only the person's
//! own stand there, and only those ask and tell on it (#796).
use super::*;

/// Session number `n`: an id no real desktop app holds, since the index also
/// reads this Mac's own.
fn id(n: u32) -> String {
    format!("{n:08x}-0796-4000-8000-000000000796")
}

/// A Claude Code log at `path` under the projects folder: one turn, ended on
/// closing lines that wait on the owner. `client` is what each line says of
/// the client that wrote it.
fn claude_log(home: &Path, path: &str, session: &str, client: &[Value]) {
    let path = home.join(".claude/projects/test").join(path);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let at = Utc::now().to_rfc3339();
    let text = "改好了。\n\n**当前状态**：〔等你决定〕代码好了，差装机。\n**下一步**：做完后回「装机合并」。";
    let said = [
        json!({"type": "user", "message": {"role": "user", "content": "继续做"}}),
        json!({"type": "assistant", "message": {"id": format!("m-{path:?}"), "role": "assistant",
            "model": "claude-opus-4-6", "stop_reason": "end_turn",
            "usage": {"input_tokens": 10, "output_tokens": 5},
            "content": [{"type": "text", "text": text}]}}),
    ];
    let lines = said.into_iter().enumerate().map(|(at_line, mut line)| {
        line["sessionId"] = json!(session);
        line["timestamp"] = json!(at);
        let said_by = client.get(at_line).or(client.last()).unwrap();
        for (key, value) in said_by.as_object().unwrap() {
            line[key] = value.clone();
        }
        format!("{line}\n")
    });
    fs::write(&path, lines.collect::<String>()).unwrap();
}

/// The desktop app's record of a tab that holds `now` and held `before`.
fn tab(home: &Path, n: u32, now: &str, before: &[&str]) {
    let dir = home.join("Library/Application Support/Claude/claude-code-sessions/org/acct");
    fs::create_dir_all(&dir).unwrap();
    let tab = format!("local_{}", id(n));
    fs::write(
        dir.join(format!("{tab}.json")),
        json!({"sessionId": tab, "cliSessionId": now, "priorCliSessionIds": before, "isArchived": false})
            .to_string(),
    )
    .unwrap();
}

fn write(home: &Path, file: &str, value: &Value) {
    let path = home.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, value.to_string()).unwrap();
}

fn codex_log(home: &Path, session: &str, meta: Value) {
    let dir = home.join(".codex/sessions/2026/12/25");
    fs::create_dir_all(&dir).unwrap();
    let at = Utc::now().to_rfc3339();
    let mut payload = json!({"id": session, "timestamp": at, "cwd": "/w/repo"});
    for (key, value) in meta.as_object().unwrap() {
        payload[key] = value.clone();
    }
    let line = json!({"timestamp": at, "type": "session_meta", "payload": payload});
    let asked = json!({"timestamp": at, "type": "event_msg", "payload": {"type": "user_message", "message": "Ship it"}});
    fs::write(
        dir.join(format!("rollout-{session}.jsonl")),
        format!("{line}\n{asked}\n"),
    )
    .unwrap();
}

fn desktop() -> Value {
    json!({"entrypoint": "claude-desktop"})
}

/// `claude -p` run inside a desktop session: Claude Code notes that the
/// entrypoint is not its own.
fn inherited() -> Value {
    json!({"entrypoint": "claude-desktop", "entrypointInherited": true})
}

/// Each listed session with why it is off the sidebar, null for one on it.
fn listed(backend: &mut AgentHudCore) -> BTreeMap<String, Value> {
    backend.request("snapshot", json!({})).unwrap()["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| {
            (
                row["id"].as_str().unwrap().to_owned(),
                row["offSidebar"].clone(),
            )
        })
        .collect()
}

#[test]
fn a_run_a_script_started_is_off_the_sidebar_and_stays_in_the_list() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let log = |n: u32, client: &[Value]| {
        claude_log(home, &format!("{}.jsonl", id(n)), &id(n), client);
    };
    log(1, &[desktop()]);
    tab(home, 1, &id(1), &[]);
    // Answered from the sidebar while its process was gone: `claude -p
    // --resume` wrote its last lines, and the tab is still the person's own.
    log(2, &[desktop(), json!({"entrypoint": "sdk-cli"})]);
    tab(home, 2, &id(2), &[]);
    // Just started: the desktop app has not recorded the tab yet.
    log(3, &[desktop()]);
    log(4, &[json!({"entrypoint": "cli"})]);
    log(5, &[json!({"entrypoint": "sdk-cli"})]);
    log(6, &[inherited()]);
    codex_log(
        home,
        &id(7),
        json!({"source": "exec", "originator": "codex_exec"}),
    );
    codex_log(
        home,
        &id(8),
        json!({"source": "vscode", "originator": "Codex Desktop"}),
    );
    // A background job is the person's, whatever client its log names.
    log(9, &[json!({"entrypoint": "sdk-cli"})]);
    let job = json!({"state": "blocked", "sessionId": id(9), "template": "bg"});
    write(
        home,
        &format!(".claude/jobs/{}/state.json", &id(9)[..8]),
        &job,
    );

    let rows = listed(&mut fixture(home));
    let expected = [
        (1, Value::Null),
        (2, Value::Null),
        (3, Value::Null),
        (4, Value::Null),
        (5, json!("script")),
        (6, json!("script")),
        (7, json!("script")),
        (8, Value::Null),
        (9, Value::Null),
    ];
    assert_eq!(
        rows,
        expected.map(|(n, off)| (id(n), off)).into_iter().collect()
    );
}

#[test]
fn what_a_tab_held_before_is_off_the_sidebar() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    for n in [1, 2] {
        claude_log(home, &format!("{}.jsonl", id(n)), &id(n), &[desktop()]);
    }
    // The tab went on in a new session (a rewind, a cleared context).
    tab(home, 1, &id(2), &[&id(1)]);
    let mut backend = fixture(home);
    let rows = listed(&mut backend);
    assert_eq!(rows[&id(1)], "earlier");
    assert_eq!(rows[&id(2)], Value::Null);

    // Back in the first one: it is the tab's again.
    tab(home, 1, &id(1), &[&id(1), &id(2)]);
    backend.request("refresh", json!({})).unwrap();
    let rows = listed(&mut backend);
    assert_eq!(rows[&id(1)], Value::Null);
    assert_eq!(rows[&id(2)], "earlier");

    // The other one taken up again in a terminal: a process holds it.
    let process =
        json!({"pid": 101, "sessionId": id(2), "kind": "interactive", "entrypoint": "cli"});
    write(home, ".claude/sessions/101.json", &process);
    backend.look();
    assert_eq!(listed(&mut backend)[&id(2)], Value::Null);
}

#[test]
fn a_sub_agent_is_on_the_sidebar_only_under_its_session() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    claude_log(home, &format!("{}.jsonl", id(1)), &id(1), &[desktop()]);
    tab(home, 1, &id(1), &[]);
    claude_log(home, &format!("{}.jsonl", id(2)), &id(2), &[inherited()]);
    for (n, helper) in [(1, "agent-own"), (2, "agent-script"), (3, "agent-lone")] {
        let path = format!("{}/subagents/{helper}.jsonl", id(n));
        claude_log(home, &path, &id(n), &[desktop()]);
    }
    let rows = listed(&mut fixture(home));
    assert_eq!(rows["agent-own"], Value::Null);
    assert_eq!(rows["agent-script"], "orphan");
    // Its session's log is gone from the list.
    assert_eq!(rows["agent-lone"], "orphan");
}

#[test]
fn only_the_persons_own_sessions_leave_a_next_step_card() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let log = |n: u32, client: Value| {
        claude_log(home, &format!("{}.jsonl", id(n)), &id(n), &[client]);
    };
    log(1, desktop());
    log(2, desktop());
    tab(home, 1, &id(1), &[&id(2)]);
    log(3, json!({"entrypoint": "sdk-cli"}));
    log(4, inherited());
    log(5, json!({"entrypoint": "cli"}));
    let helper = format!("{}/subagents/agent-own.jsonl", id(1));
    claude_log(home, &helper, &id(1), &[desktop()]);

    let snapshot = fixture(home).request("snapshot", json!({})).unwrap();
    let mut asked = snapshot["approvals"]
        .as_array()
        .unwrap()
        .iter()
        .map(|card| card["sessionId"].as_str().unwrap().to_owned())
        .collect::<Vec<_>>();
    asked.sort();
    assert_eq!(asked, [id(1), id(5)]);
}

#[test]
fn a_script_run_stopped_on_a_permission_stands_on_the_sidebar_until_answered() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let run = json!({"entrypoint": "sdk-cli"});
    claude_log(home, &format!("{}.jsonl", id(1)), &id(1), &[run]);
    let mut backend = fixture(home);
    assert_eq!(listed(&mut backend)[&id(1)], "script");
    let request: agent_hud_agents::Request = serde_json::from_value(json!({
        "source": "claude", "sessionId": id(1), "kind": "permission",
        "requiresUserReviewer": false, "summary": "rm -rf build", "suggestions": [], "questions": []
    }))
    .unwrap();
    let _ticket = backend
        .requests
        .register(request, Utc::now().timestamp_millis());
    assert_eq!(listed(&mut backend)[&id(1)], Value::Null);
}
