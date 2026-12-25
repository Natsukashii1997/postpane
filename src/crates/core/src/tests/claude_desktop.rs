//! The Claude desktop app: which sessions it opens, its archive, and the
//! questions it asks in its own window and how they are answered.
use super::*;

#[test]
fn claude_desktop_targets_only_its_own_sessions_and_archiving_there_shows_without_a_log_change() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let cli = "66666666-6666-4666-8666-666666666666";
    let desk = "77777777-7777-4777-8777-777777777777";
    let at = Utc::now().to_rfc3339();
    for (id, entrypoint) in [(cli, "cli"), (desk, "claude-desktop")] {
        let line = json!({"sessionId":id,"entrypoint":entrypoint,"timestamp":at,"type":"assistant","message":{"id":format!("m-{id}"),"model":"claude-fable-5","usage":{"input_tokens":1,"output_tokens":1}}});
        fs::write(root.join(format!("{id}.jsonl")), format!("{line}\n")).unwrap();
    }
    let tabs = home.join("Library/Application Support/Claude/claude-code-sessions/org/acct");
    fs::create_dir_all(&tabs).unwrap();
    let tab = |local: &str, cli_id: &str, archived: bool| {
        fs::write(
            tabs.join(format!("{local}.json")),
            json!({"sessionId":local,"cliSessionId":cli_id,"isArchived":archived}).to_string(),
        )
        .unwrap();
    };
    let cli_tab = "local_88888888-8888-4888-8888-888888888888";
    let desk_tab = "local_99999999-9999-4999-8999-999999999999";
    tab(cli_tab, cli, false);
    tab(desk_tab, desk, false);
    let mut backend = fixture(home);
    let snapshot = backend.request("snapshot", json!({})).unwrap();
    let target = |snapshot: &Value, id: &str| {
        snapshot["sessions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == id)
            .map(|s| s["navigationTarget"].clone())
    };
    assert_eq!(
        target(&snapshot, cli),
        Some(Value::Null),
        "a CLI session open in a Desktop tab stays where it runs"
    );
    assert_eq!(
        target(&snapshot, desk),
        Some(json!({"kind":"claude-desktop","id":desk_tab}))
    );
    tab(desk_tab, desk, true);
    let snapshot = backend.request("refresh", json!({})).unwrap();
    assert_eq!(
        target(&snapshot, desk),
        None,
        "archived in the app: no longer listed, no log change needed"
    );
}

#[test]
fn a_claude_desktop_session_carries_its_effort_and_sidebar_section() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let desk = "77777777-7777-4777-8777-777777777777";
    let at = Utc::now().to_rfc3339();
    let line = json!({"sessionId":desk,"entrypoint":"claude-desktop","timestamp":at,"type":"assistant","message":{"id":"m-1","model":"claude-opus-5-5","usage":{"input_tokens":1,"output_tokens":1}}});
    fs::write(root.join(format!("{desk}.jsonl")), format!("{line}\n")).unwrap();
    let app = home.join("Library/Application Support/Claude");
    let tabs = app.join("claude-code-sessions/org/acct");
    fs::create_dir_all(&tabs).unwrap();
    let tab = "local_99999999-9999-4999-8999-999999999999";
    fs::write(
        tabs.join(format!("{tab}.json")),
        json!({"sessionId":tab,"cliSessionId":desk,"isArchived":false,"effort":"high"}).to_string(),
    )
    .unwrap();
    let session = |snapshot: &Value| {
        snapshot["sessions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["id"] == desk)
            .cloned()
            .unwrap()
    };
    let mut backend = fixture(home);
    let snapshot = backend.request("snapshot", json!({})).unwrap();
    assert_eq!(session(&snapshot)["effort"], "high");
    assert_eq!(
        session(&snapshot)["section"],
        Value::Null,
        "no settings: no section"
    );
    fs::write(
        app.join("claude_desktop_config.json"),
        json!({"preferences":{"epitaxyPrefs":{
            "dframe-code-sections":{"org/acct":{"sections":[{"id":"cg-1","name":"驿窗 | PostPane"}]}},
            "dframe-group-scopes":{"org/acct":{"assignments":{format!("code:{tab}"):"cg-1"}}}
        }}})
        .to_string(),
    )
    .unwrap();
    let snapshot = backend.request("refresh", json!({})).unwrap();
    assert_eq!(session(&snapshot)["section"], "驿窗 | PostPane");
}

#[test]
fn claude_desktop_archive_filtering_navigation_targets_and_asks() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let claude_root = home.join(".claude/projects/test");
    fs::create_dir_all(&claude_root).unwrap();

    let active_id = "11111111-2222-3333-4444-555555555555";
    let archived_id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    let local_active = "local_99999999-8888-7777-6666-555555555555";
    let local_archived = "local_00000000-1111-2222-3333-444444444444";

    let desktop_dir =
        home.join("Library/Application Support/Claude/claude-code-sessions/org1/acct1");
    fs::create_dir_all(&desktop_dir).unwrap();
    fs::write(
        desktop_dir.join(format!("{local_active}.json")),
        json!({
            "sessionId": local_active,
            "cliSessionId": active_id,
            "isArchived": false
        })
        .to_string(),
    )
    .unwrap();
    fs::write(
        desktop_dir.join(format!("{local_archived}.json")),
        json!({
            "sessionId": local_archived,
            "cliSessionId": archived_id,
            "isArchived": true
        })
        .to_string(),
    )
    .unwrap();

    let now = Utc::now().to_rfc3339();
    let active_path = claude_root.join(format!("{active_id}.jsonl"));
    fs::write(
        &active_path,
        format!(
            "{}\n{}\n",
            json!({
                "sessionId": active_id,
                "entrypoint": "claude-desktop",
                "timestamp": now,
                "type": "user",
                "uuid": "u1",
                "message": {"role": "user", "content": "Ship feature"}
            }),
            json!({
                "sessionId": active_id,
                "entrypoint": "claude-desktop",
                "timestamp": now,
                "type": "assistant",
                "message": {
                    "id": "m1",
                    "role": "assistant",
                    "model": "claude-sonnet-4-6",
                    "usage": {"input_tokens": 100, "output_tokens": 50},
                    "content": [{
                        "type": "tool_use",
                        "id": "toolu_wrap1",
                        "name": "mcp__ccd_turn__wrap_up",
                        "input": {
                            "recap": "Implemented the feature and passed tests.",
                            "ask": "Would you like me to commit and open a PR?",
                            "actions": [
                                {"action": "commit"},
                                {"label": "Run benchmarks", "message": "Please run benchmarks first"}
                            ]
                        }
                    }]
                }
            })
        ),
    )
    .unwrap();

    let archived_path = claude_root.join(format!("{archived_id}.jsonl"));
    fs::write(
        &archived_path,
        format!(
            "{}\n",
            json!({
                "sessionId": archived_id,
                "timestamp": now,
                "type": "assistant",
                "message": {
                    "id": "m2",
                    "role": "assistant",
                    "model": "claude-sonnet-4-6",
                    "usage": {"input_tokens": 200, "output_tokens": 40}
                }
            })
        ),
    )
    .unwrap();

    let mut backend = fixture(home);
    let snap = backend.request("snapshot", json!({})).unwrap();
    // Totals include both active (150) and archived (240) = 390
    assert_eq!(snap["totals"]["total"], 390);
    // Only the non-archived session is listed
    let sessions = snap["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0]["id"], active_id);
    assert_eq!(
        sessions[0]["navigationTarget"],
        json!({"kind": "claude-desktop", "id": local_active})
    );
    assert_eq!(sessions[0]["state"], "waiting");

    // The wrap_up next-step box is surfaced in approvals
    let approvals = snap["approvals"].as_array().unwrap();
    assert_eq!(approvals.len(), 1);
    assert_eq!(approvals[0]["sessionId"], active_id);
    assert_eq!(approvals[0]["toolName"], "mcp__ccd_turn__wrap_up");
    assert_eq!(approvals[0]["answersQuestion"], false);
    assert_eq!(
        approvals[0]["questions"][0]["options"],
        json!([
            {"label": "Commit", "description": null},
            {"label": "Run benchmarks", "description": "Please run benchmarks first"}
        ])
    );
}

/// A host that reaches the sessions in `reached`, records what it is
/// given, and refuses with `refusal` when one is set.
#[derive(Default)]
struct FakeReplies {
    reached: std::sync::Mutex<HashSet<String>>,
    refusal: std::sync::Mutex<Option<String>>,
    sent: std::sync::Mutex<Vec<(String, String, String)>>,
}
impl replies::SessionReplies for FakeReplies {
    fn reaches(&self, _source: &str, session: &str) -> Result<(), replies::Unreachable> {
        if self.reached.lock().unwrap().contains(session) {
            Ok(())
        } else {
            Err(replies::Unreachable::new(
                "plugin not loaded".into(),
                Some(replies::AnswerFix::ReloadPlugins),
            ))
        }
    }
    fn reply(&self, source: &str, session: &str, words: &str) -> Result<(), String> {
        if let Some(refusal) = self.refusal.lock().unwrap().clone() {
            return Err(refusal);
        }
        self.sent
            .lock()
            .unwrap()
            .push((source.into(), session.into(), words.into()));
        Ok(())
    }
}

/// A Claude desktop session whose last line asks `name` with `input`.
fn desktop_asking(root: &Path, session: &str, call: &str, name: &str, input: Value) {
    desktop_asking_at(root, session, call, name, input, Utc::now());
}

/// The same, asked at `at`.
fn desktop_asking_at(
    root: &Path,
    session: &str,
    call: &str,
    name: &str,
    input: Value,
    at: chrono::DateTime<Utc>,
) {
    let now = at.to_rfc3339();
    fs::write(
        root.join(format!("{session}.jsonl")),
        format!(
            "{}\n{}\n",
            json!({"sessionId": session, "entrypoint": "claude-desktop", "timestamp": now, "type": "user",
                   "uuid": format!("u-{call}"), "message": {"role": "user", "content": "Ship feature"}}),
            json!({"sessionId": session, "entrypoint": "claude-desktop", "timestamp": now, "type": "assistant",
                   "message": {"id": format!("m-{call}"), "role": "assistant", "model": "claude-sonnet-4-6",
                               "usage": {"input_tokens": 10, "output_tokens": 5},
                               "content": [{"type": "tool_use", "id": call, "name": name, "input": input}]}})
        ),
    )
    .unwrap();
}

fn desktop_cards(backend: &mut AgentHudCore) -> Vec<Value> {
    backend.request("snapshot", json!({})).unwrap()["approvals"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|card| {
            card["id"]
                .as_str()
                .unwrap_or("")
                .starts_with("claude-desktop-ask:")
        })
        .cloned()
        .collect()
}

#[test]
fn a_claude_desktop_box_is_answered_into_its_session_where_the_host_reaches_it() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let boxed = "11111111-2222-3333-4444-555555555555";
    let offered = "66666666-7777-8888-9999-000000000000";
    desktop_asking(
        &root,
        boxed,
        "toolu_box",
        "mcp__ccd_turn__wrap_up",
        json!({
            "recap": "The catch-up task is pushed.",
            "ask": "Put a build on your iPhone?",
            "actions": [
                {"label": "Install on my iPhone", "message": "Build and install it on my iPhone"},
                {"action": "commit"}
            ]
        }),
    );
    desktop_asking(
        &root,
        offered,
        "toolu_offer",
        "mcp__ccd_session__start_session",
        json!({"initiation": "offer", "title": "Clean the build folder", "prompt": "Clean it"}),
    );

    // The public build has no way into a session: both cards say why.
    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 2);
    for card in &cards {
        assert_eq!(card["answersQuestion"], false);
        assert!(card["answerNote"]
            .as_str()
            .is_some_and(|note| !note.is_empty()));
        // Nothing on this Mac would let the public build answer them.
        assert_eq!(card["answerFix"], Value::Null);
    }
    let shown = cards
        .iter()
        .find(|card| card["sessionId"] == boxed)
        .unwrap()["id"]
        .clone();
    let answer =
        json!({"kind": "answer", "answers": {"toolu_box": {"selected": ["Install on my iPhone"]}}});
    assert!(backend
        .request("answer_request", json!({"id": shown, "decision": answer}))
        .is_err());

    // A host that does not reach the session: the box stays display only, with the host's reason.
    let host = std::sync::Arc::new(FakeReplies::default());
    backend.set_session_replies(Some(host.clone()));
    let cards = desktop_cards(&mut backend);
    let card = cards
        .iter()
        .find(|card| card["sessionId"] == boxed)
        .unwrap();
    assert_eq!(card["answersQuestion"], false);
    assert_eq!(card["answerNote"], "plugin not loaded");
    // With the step that would let it answer, for the HUD and the phone to word.
    assert_eq!(card["answerFix"], "reloadPlugins");

    // Once it reaches the session the box is another card, an answerable one; the offer's buttons are the
    // app's own actions, so it stays display only.
    host.reached
        .lock()
        .unwrap()
        .extend([boxed.to_string(), offered.to_string()]);
    let cards = desktop_cards(&mut backend);
    assert_eq!(
        cards.len(),
        2,
        "the display-only box card was replaced, not kept beside"
    );
    let card = cards
        .iter()
        .find(|card| card["sessionId"] == boxed)
        .unwrap()
        .clone();
    assert!(card["id"]
        .as_str()
        .unwrap()
        .starts_with("claude-desktop-ask:reply:"));
    assert_eq!(card["answersQuestion"], true);
    assert_eq!(card["answerNote"], Value::Null);
    assert_eq!(card["answerFix"], Value::Null);
    let offer = cards
        .iter()
        .find(|card| card["sessionId"] == offered)
        .unwrap();
    assert_eq!(offer["answersQuestion"], false);
    assert!(offer["answerNote"].is_string());
    // Its buttons work only in Claude's window, plugin or not.
    assert_eq!(offer["answerFix"], Value::Null);

    // A session the host stops reaching for a while keeps its answerable card; the answer is refused instead.
    host.reached.lock().unwrap().remove(boxed);
    assert!(
        desktop_cards(&mut backend)
            .iter()
            .any(|shown| shown["id"] == card["id"]),
        "not replaced back"
    );
    host.reached.lock().unwrap().insert(boxed.to_string());

    // A refusal leaves the card waiting and says why.
    *host.refusal.lock().unwrap() = Some("the words could not be left".into());
    let refused = backend.request(
        "answer_request",
        json!({"id": card["id"], "decision": answer}),
    );
    assert_eq!(refused.unwrap_err(), "the words could not be left");
    assert!(desktop_cards(&mut backend)
        .iter()
        .any(|shown| shown["id"] == card["id"]));

    // Picking a button sends its message into the session, and the card goes while the log still shows the box.
    *host.refusal.lock().unwrap() = None;
    backend
        .request(
            "answer_request",
            json!({"id": card["id"], "decision": answer}),
        )
        .unwrap();
    assert_eq!(
        *host.sent.lock().unwrap(),
        vec![(
            "claude".to_string(),
            boxed.to_string(),
            "Build and install it on my iPhone".to_string()
        )]
    );
    let cards = desktop_cards(&mut backend);
    assert!(
        cards.iter().all(|shown| shown["sessionId"] != boxed),
        "an answered box has no card, answerable or not"
    );
    host.reached.lock().unwrap().remove(boxed);
    assert!(desktop_cards(&mut backend)
        .iter()
        .all(|shown| shown["sessionId"] != boxed));
}

#[test]
fn a_next_step_box_left_for_hours_stays_in_the_sidebar_while_approvals_wait_until_answered() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    desktop_asking_at(
        &root,
        "11111111-2222-3333-4444-555555555555",
        "toolu_box",
        "mcp__ccd_turn__wrap_up",
        json!({"recap": "Merged.", "ask": "Delete the worktree?",
               "actions": [{"label": "Delete it", "message": "Delete the worktree"}]}),
        Utc::now() - chrono::Duration::hours(3),
    );
    let mut backend = fixture(home);
    backend
        .apply_setting("approvalWaitMinutes", &json!(0))
        .unwrap();
    assert_eq!(desktop_cards(&mut backend).len(), 1, "一直等: still shown");
    backend
        .apply_setting("approvalWaitMinutes", &json!(10))
        .unwrap();
    assert!(
        desktop_cards(&mut backend).is_empty(),
        "10 minutes: put away long ago"
    );
}

#[test]
fn turning_answer_questions_off_makes_a_reached_box_display_only_at_once() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let boxed = "11111111-2222-3333-4444-555555555555";
    desktop_asking(
        &root,
        boxed,
        "toolu_box",
        "mcp__ccd_turn__wrap_up",
        json!({
            "recap": "The catch-up task is pushed.",
            "ask": "Put a build on your iPhone?",
            "actions": [{"label": "Install on my iPhone", "message": "Build and install it on my iPhone"}]
        }),
    );
    let mut backend = fixture(home);
    let host = std::sync::Arc::new(FakeReplies::default());
    host.reached.lock().unwrap().insert(boxed.to_string());
    backend.set_session_replies(Some(host.clone()));
    assert_eq!(desktop_cards(&mut backend)[0]["answersQuestion"], true);
    assert_eq!(
        backend.request("snapshot", json!({})).unwrap()["settings"]["claudeAnswers"],
        true
    );

    // Off on the plugin's row in Settings: the reached box is display only and says where to turn it on.
    backend
        .request(
            "set_setting",
            json!({"key": "claudeAnswers", "value": false}),
        )
        .unwrap();
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 1);
    assert_eq!(cards[0]["answersQuestion"], false);
    let note = cards[0]["answerNote"].as_str().unwrap();
    assert!(
        note.contains("Agent plugins") || note.contains("智能体插件"),
        "{note}"
    );
    assert_eq!(cards[0]["answerFix"], "turnOnAnswers");
    let answer =
        json!({"kind": "answer", "answers": {"toolu_box": {"selected": ["Install on my iPhone"]}}});
    assert!(backend
        .request(
            "answer_request",
            json!({"id": cards[0]["id"], "decision": answer})
        )
        .is_err());
    assert!(host.sent.lock().unwrap().is_empty());

    // On again: answerable again.
    backend
        .request(
            "set_setting",
            json!({"key": "claudeAnswers", "value": true}),
        )
        .unwrap();
    assert_eq!(desktop_cards(&mut backend)[0]["answersQuestion"], true);
}

#[test]
fn a_claude_desktop_box_sends_a_button_label_or_the_users_own_words_and_a_dismissal_sends_nothing()
{
    let view = agent_hud_agents::claude::transcript::desktop_ask_view(
        "claude-desktop-ask:reply:k",
        "s1",
        None,
        &live_facts::DesktopAsk {
            id: "toolu_box".into(),
            response: None,
            kind: "next_step".into(),
            question: "Commit it?".into(),
            recap: Some("Done.".into()),
            options: vec![
                live_facts::DesktopAskOption {
                    label: "Commit".into(),
                    message: None,
                },
                live_facts::DesktopAskOption {
                    label: "Not yet".into(),
                    message: Some("Leave it uncommitted".into()),
                },
            ],
            at: 0,
            offset: None,
        },
        None,
    );
    // The ASK tag says it already: no 「下一步」 heading beside it (#559).
    assert!(view["questions"][0]["header"].is_null());
    let words =
        |decision: Value| agent_hud_agents::claude::transcript::desktop_ask_words(&view, &decision);
    assert_eq!(
        words(json!({"kind": "answer", "answers": {"toolu_box": {"selected": ["Commit"]}}}))
            .as_deref(),
        Some("Commit")
    );
    assert_eq!(
        words(json!({"kind": "answer", "answers": {"toolu_box": {"selected": ["Not yet"]}}}))
            .as_deref(),
        Some("Leave it uncommitted")
    );
    assert_eq!(
        words(json!({"kind": "answer", "answers": {"toolu_box": {"selected": [], "custom": "  Wait for CI  "}}})).as_deref(),
        Some("Wait for CI")
    );
    assert_eq!(
        words(json!({"kind": "answer", "answers": {}})),
        None,
        "skipped"
    );
    assert_eq!(words(json!({"kind": "leave"})), None);

    // Put away on the HUD, a box sends nothing and has no card again while it stands, not even an answerable
    // one once the host reaches its session.
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let boxed = "11111111-2222-3333-4444-555555555555";
    desktop_asking(
        &root,
        boxed,
        "toolu_box",
        "mcp__ccd_turn__wrap_up",
        json!({"recap": "Done.", "ask": "Commit it?", "actions": [{"action": "commit"}]}),
    );
    let mut backend = fixture(home);
    let host = std::sync::Arc::new(FakeReplies::default());
    backend.set_session_replies(Some(host.clone()));
    let card = desktop_cards(&mut backend).remove(0);
    assert_eq!(card["answersQuestion"], false);
    backend
        .request(
            "answer_request",
            json!({"id": card["id"], "decision": "leave"}),
        )
        .unwrap();
    assert!(host.sent.lock().unwrap().is_empty());
    host.reached.lock().unwrap().insert(boxed.into());
    assert!(
        desktop_cards(&mut backend).is_empty(),
        "nor comes back as an answerable card"
    );
}

#[test]
fn every_replies_setting_is_a_setting_that_starts_on() {
    let temp = tempfile::tempdir().unwrap();
    let core = AgentHudCore::new(Vec::new(), temp.path().to_owned());
    let mut with_replies = 0;
    for agent in agent_hud_agents::ALL {
        if let Some(replies) = agent.replies {
            with_replies += 1;
            assert_eq!(core.settings[replies.setting], true, "{}", agent.id);
        }
    }
    assert_eq!(with_replies, 1, "Claude Code alone takes words today");
}

/// One line of a Claude desktop session's log.
fn desktop_line(session: &str, at: &str, kind: &str, message: Value) -> String {
    json!({"sessionId": session, "entrypoint": "claude-desktop", "timestamp": at, "type": kind,
           "uuid": format!("u-{}", message["id"].as_str().unwrap_or(at)), "message": message})
    .to_string()
}

/// A session that proposed a handoff card titled `title` near the end of its
/// context, then closed the turn with a next-step box of no question.
fn handing_off(root: &Path, session: &str, title: &str) -> std::path::PathBuf {
    let at = Utc::now().to_rfc3339();
    let path = root.join(format!("{session}.jsonl"));
    let lines = [
        desktop_line(
            session,
            &at,
            "user",
            json!({"role": "user", "content": "继续做"}),
        ),
        desktop_line(
            session,
            &at,
            "assistant",
            json!({"id": "m1", "role": "assistant", "model": "claude-opus-4-6",
            "usage": {"input_tokens": 10, "output_tokens": 5},
            "content": [{"type": "tool_use", "id": "toolu_hand", "name": "mcp__ccd_session__start_session",
                         "input": {"initiation": "own_initiative", "context": "fresh", "title": title, "prompt": "① 目标…"}}]}),
        ),
        desktop_line(
            session,
            &at,
            "user",
            json!({"role": "user", "content": [{"type": "tool_result", "tool_use_id": "toolu_hand",
            "content": [{"type": "text", "text": "Proposed \"x\" (task_id: task_1). The user sees a card."}]}]}),
        ),
        desktop_line(
            session,
            &at,
            "assistant",
            json!({"id": "m2", "role": "assistant", "model": "claude-opus-4-6",
            "usage": {"input_tokens": 10, "output_tokens": 5},
            "content": [{"type": "tool_use", "id": "toolu_wrap", "name": "mcp__ccd_turn__wrap_up",
                         "input": {"recap": "上下文已到约 50%。"}}]}),
        ),
        desktop_line(
            session,
            &at,
            "user",
            json!({"role": "user", "content": [{"type": "tool_result", "tool_use_id": "toolu_wrap",
            "content": [{"type": "text", "text": "Shown."}]}]}),
        ),
        desktop_line(
            session,
            &at,
            "assistant",
            json!({"id": "m3", "role": "assistant", "model": "claude-opus-4-6",
            "stop_reason": "end_turn", "usage": {"input_tokens": 10, "output_tokens": 5},
            "content": [{"type": "text", "text": "上下文已到约 50%，建议切到新会话。"}]}),
        ),
    ];
    // The session works in a project folder, where its handoff opens (#617).
    let lines = lines.map(|line| {
        let mut value: Value = serde_json::from_str(&line).unwrap();
        value["cwd"] = json!("/work/repo");
        value.to_string()
    });
    fs::write(&path, lines.join("\n") + "\n").unwrap();
    path
}

/// A host that starts handoff cards' sessions: records each card it is
/// given, and refuses with `refusal` when one is set (#617).
#[derive(Default)]
struct FakeStarts {
    refusal: std::sync::Mutex<Option<String>>,
    started: std::sync::Mutex<Vec<replies::HandoffStart>>,
}
impl replies::HandoffStarts for FakeStarts {
    fn start(&self, card: replies::HandoffStart) -> Result<(), String> {
        if let Some(refusal) = self.refusal.lock().unwrap().clone() {
            return Err(refusal);
        }
        self.started.lock().unwrap().push(card);
        Ok(())
    }
}

fn append_line(path: &Path, line: String) {
    use std::io::Write;
    let mut file = fs::OpenOptions::new().append(true).open(path).unwrap();
    writeln!(file, "{line}").unwrap();
}

#[test]
fn a_handoff_card_hangs_a_start_tag_until_the_user_moves_on() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let handing = "11111111-2222-3333-4444-555555555555";
    let other = "66666666-7777-8888-9999-000000000000";
    let path = handing_off(&root, handing, "【交接】驿窗｜START 小签");
    // A card of its own initiative that is not a handoff hangs nothing.
    handing_off(&root, other, "Clean the build folder");

    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 1, "only the handoff card: {cards:?}");
    let card = &cards[0];
    assert_eq!(card["sessionId"], handing);
    assert_eq!(card["badge"], "START");
    assert_eq!(card["title"], "【交接】驿窗｜START 小签");
    // The START tag says it already: no 「切换会话」 heading beside it (#559).
    assert!(card["questions"][0]["header"].is_null(), "{card:?}");
    // With no host that starts sessions it can only be started in Claude's own window.
    assert_eq!(card["answersQuestion"], false);
    assert!(card["answerNote"].is_string());
    // A host that reaches the session but starts nothing changes nothing: 「开始」 sent into the
    // session never started one, the Claude desktop app refuses a start from that turn (#617).
    let host = std::sync::Arc::new(FakeReplies::default());
    backend.set_session_replies(Some(host.clone()));
    host.reached.lock().unwrap().insert(handing.to_string());
    assert_eq!(desktop_cards(&mut backend)[0]["answersQuestion"], false);

    // A host that starts sessions: the sidebar's 开始 has it start the card's session, in the
    // proposing session's folder, named after the card, with the card's words; nothing goes into
    // the session from here, and the card goes (#617).
    let starts = std::sync::Arc::new(FakeStarts::default());
    backend.set_handoff_starts(Some(starts.clone()));
    let card = desktop_cards(&mut backend).remove(0);
    assert_eq!(card["badge"], "START");
    assert_eq!(card["answersQuestion"], true);
    let key = card["questions"][0]["answerKey"].clone();
    let start = json!({"kind": "answer", "answers": {key.as_str().unwrap(): {"selected": [], "custom": "开始"}}});
    // A host that cannot begin the start leaves the card waiting, with why.
    *starts.refusal.lock().unwrap() = Some("Claude Code is not installed".into());
    let refused = backend.request(
        "answer_request",
        json!({"id": card["id"], "decision": start}),
    );
    assert!(
        format!("{refused:?}").contains("Claude Code is not installed"),
        "{refused:?}"
    );
    assert_eq!(desktop_cards(&mut backend).len(), 1, "still waiting");
    *starts.refusal.lock().unwrap() = None;
    backend
        .request(
            "answer_request",
            json!({"id": card["id"], "decision": start}),
        )
        .unwrap();
    assert_eq!(
        starts.started.lock().unwrap().clone(),
        vec![replies::HandoffStart {
            session: handing.into(),
            folder: "/work/repo".into(),
            title: "【交接】驿窗｜START 小签".into(),
            words: "① 目标…".into(),
            worktree: false,
        }]
    );
    assert!(
        host.sent.lock().unwrap().is_empty(),
        "nothing sent into the session"
    );
    assert!(desktop_cards(&mut backend).is_empty(), "started");
    backend.set_session_replies(None);
    backend.set_handoff_starts(None);

    // The user's next words in that session: the reminder has done its work.
    let at = Utc::now().to_rfc3339();
    append_line(
        &path,
        desktop_line(
            handing,
            &at,
            "user",
            json!({"role": "user", "content": "先不切"}),
        ),
    );
    assert!(
        desktop_cards(&mut backend).is_empty(),
        "gone once the user writes again"
    );

    // A new handoff card, then put away on the sidebar (back to the session, or dismissed): it does not
    // come back while it stands.
    handing_off(
        &root,
        "aaaaaaaa-2222-3333-4444-555555555555",
        "【交接】驿窗｜START 小签 第二张",
    );
    let card = desktop_cards(&mut backend).remove(0);
    backend
        .request(
            "answer_request",
            json!({"id": card["id"], "decision": "leave"}),
        )
        .unwrap();
    assert!(desktop_cards(&mut backend).is_empty(), "put away");

    // A card the session withdraws itself, or starts on the user's word, hangs nothing either.
    let withdrawing = "bbbbbbbb-2222-3333-4444-555555555555";
    let withdrawn = handing_off(&root, withdrawing, "【交接】撤回的那张");
    assert_eq!(desktop_cards(&mut backend).len(), 1);
    append_line(
        &withdrawn,
        desktop_line(
            withdrawing,
            &at,
            "assistant",
            json!({"id": "m4", "role": "assistant", "model": "claude-opus-4-6",
            "usage": {"input_tokens": 10, "output_tokens": 5},
            "content": [{"type": "tool_use", "id": "toolu_dismiss", "name": "mcp__ccd_session__dismiss_task",
                         "input": {"task_id": "task_1", "reason": "done here"}}]}),
        ),
    );
    assert!(desktop_cards(&mut backend).is_empty(), "withdrawn");
}

/// A session whose turn ended on the owner's closing lines with `state`.
fn closing_with(root: &Path, session: &str, state: &str, wrap_up: bool) {
    closing_saying(
        root,
        session,
        state,
        "做完后回「装机合并」；还没做完回『先等等』。",
        wrap_up,
    );
}

/// A session whose turn ended on the owner's closing lines with `state` and
/// `next` as its next step.
fn closing_saying(root: &Path, session: &str, state: &str, next: &str, wrap_up: bool) {
    let at = Utc::now().to_rfc3339();
    let text = format!("改好了。\n\n**本次完成**：去掉虚线签。\n**当前状态**：〔{state}〕代码好了，差装机。\n**下一步**：{next}");
    let mut lines = vec![desktop_line(
        session,
        &at,
        "user",
        json!({"role": "user", "content": "继续做"}),
    )];
    if wrap_up {
        lines.push(desktop_line(session, &at, "assistant", json!({"id": "m1", "role": "assistant", "model": "claude-opus-4-6",
            "usage": {"input_tokens": 10, "output_tokens": 5},
            "content": [{"type": "tool_use", "id": "toolu_wrap", "name": "mcp__ccd_turn__wrap_up",
                         "input": {"recap": "差装机。", "ask": "装机合并吗？", "actions": [{"label": "装机合并"}]}}]})));
        lines.push(desktop_line(
            session,
            &at,
            "user",
            json!({"role": "user", "content": [{"type": "tool_result", "tool_use_id": "toolu_wrap",
            "content": [{"type": "text", "text": "Shown."}]}]}),
        ));
    }
    lines.push(desktop_line(
        session,
        &at,
        "assistant",
        json!({"id": "m2", "role": "assistant", "model": "claude-opus-4-6",
        "stop_reason": "end_turn", "usage": {"input_tokens": 10, "output_tokens": 5},
        "content": [{"type": "text", "text": text}]}),
    ));
    fs::write(
        root.join(format!("{session}.jsonl")),
        lines.join("\n") + "\n",
    )
    .unwrap();
}

#[test]
fn a_reply_that_waits_on_the_owner_stands_as_a_reply_card_its_next_step_answers() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let waits = "11111111-2222-3333-4444-555555555555";
    closing_with(&root, waits, "等你决定", false);
    // Ended or still going in the background: nothing for the owner to do.
    closing_with(
        &root,
        "22222222-2222-3333-4444-555555555555",
        "已结束",
        false,
    );
    closing_with(
        &root,
        "33333333-2222-3333-4444-555555555555",
        "后台进行中",
        false,
    );
    // Its own next-step box asks already: that box alone.
    let boxed = "44444444-2222-3333-4444-555555555555";
    closing_with(&root, boxed, "等你决定", true);

    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 2, "{cards:?}");
    let reply = cards
        .iter()
        .find(|card| card["sessionId"] == waits)
        .unwrap();
    assert_eq!(reply["badge"], "REPLY");
    let question = &reply["questions"][0];
    assert_eq!(
        question["question"],
        "做完后回「装机合并」；还没做完回『先等等』。"
    );
    assert!(question["header"].is_null());
    let labels = question["options"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["label"].clone())
        .collect::<Vec<_>>();
    assert_eq!(labels, ["装机合并", "先等等"]);
    assert_eq!(
        reply["detail"],
        "去掉虚线签。\n〔等你决定〕代码好了，差装机。"
    );
    let boxed_card = cards
        .iter()
        .find(|card| card["sessionId"] == boxed)
        .unwrap();
    assert!(boxed_card["badge"].is_null());

    // Answered from the sidebar: the chosen words go into the session.
    let host = std::sync::Arc::new(FakeReplies::default());
    backend.set_session_replies(Some(host.clone()));
    host.reached.lock().unwrap().insert(waits.to_string());
    let reply = desktop_cards(&mut backend)
        .into_iter()
        .find(|card| card["sessionId"] == waits)
        .unwrap();
    let key = reply["questions"][0]["answerKey"]
        .as_str()
        .unwrap()
        .to_owned();
    backend
        .request("answer_request", json!({"id": reply["id"], "decision": {"kind": "answer", "answers": {key: {"selected": ["装机合并"]}}}}))
        .unwrap();
    assert_eq!(
        host.sent.lock().unwrap().clone(),
        vec![("claude".into(), waits.into(), "装机合并".into())]
    );
}

/// A desktop tab record for `cli` under `home`.
fn desktop_tab_file(home: &Path, tab: &str, cli: &str) {
    let dir = home.join("Library/Application Support/Claude/claude-code-sessions/org/acct");
    fs::create_dir_all(&dir).unwrap();
    fs::write(
        dir.join(format!("{tab}.json")),
        json!({"sessionId": tab, "cliSessionId": cli, "isArchived": false}).to_string(),
    )
    .unwrap();
}

// A tab id no real desktop app holds: the index also reads this Mac's own.
const RULES_TAB: &str = "local_0e1e5e00-0000-4000-8000-00000000abcd";
const GO_THERE: &str =
    "到[规则更新](#local_0e1e5e00-0000-4000-8000-00000000abcd)回话。推荐回『只合并』。";

#[test]
fn a_next_step_for_a_session_with_a_card_goes_onto_that_card() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let rules = "66666666-2222-3333-4444-555555555555";
    let multi = "77777777-2222-3333-4444-555555555555";
    desktop_tab_file(home, RULES_TAB, rules);
    closing_with(&root, rules, "等你决定", true);
    closing_saying(&root, multi, "等你决定", GO_THERE, false);

    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    // The finished session has no card of its own; its step is on the other.
    assert_eq!(cards.len(), 1, "{cards:?}");
    let card = &cards[0];
    assert_eq!(card["sessionId"], rules);
    assert_eq!(card["forwardedFrom"][0]["sessionId"], multi);
    assert_eq!(card["forwardedFrom"][0]["note"], "推荐回『只合并』。");
    assert!(card["elsewhere"].is_null());
}

#[test]
fn a_next_step_for_a_session_without_a_card_points_there() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let rules = "66666666-2222-3333-4444-555555555555";
    let multi = "77777777-2222-3333-4444-555555555555";
    desktop_tab_file(home, RULES_TAB, rules);
    closing_with(&root, rules, "已结束", false);
    closing_saying(&root, multi, "等你决定", GO_THERE, false);

    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 1, "{cards:?}");
    let card = &cards[0];
    assert_eq!(card["sessionId"], multi);
    assert_eq!(card["badge"], "REPLY");
    assert_eq!(card["elsewhere"]["sessionId"], rules);
    assert_eq!(card["elsewhere"]["title"], "规则更新");
    let question = &card["questions"][0];
    // No answer offered here, the reply it names included, and the link as its title.
    assert_eq!(question["options"], json!([]));
    assert_eq!(
        question["question"],
        "到「规则更新」回话。推荐回『只合并』。"
    );
}

#[test]
fn a_next_step_for_a_session_no_longer_here_says_so() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    let multi = "77777777-2222-3333-4444-555555555555";
    closing_saying(&root, multi, "等你决定", GO_THERE, false);

    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 1, "{cards:?}");
    assert!(cards[0]["elsewhere"]["sessionId"].is_null());
    assert_eq!(cards[0]["elsewhere"]["title"], "规则更新");
}

#[test]
fn the_backlogs_stop_sends_its_words_into_a_session_with_no_question_left() {
    let temp = tempfile::tempdir().unwrap();
    let mut backend = fixture(temp.path());
    let words = json!({"id": "s-old", "source": "claude", "words": "这件事不做了，停掉"});
    // No host: nothing can carry the words, and the row stays with why.
    assert!(backend.request("tell_session", words.clone()).is_err());

    let host = std::sync::Arc::new(FakeReplies::default());
    backend.set_session_replies(Some(host.clone()));
    backend.request("tell_session", words.clone()).unwrap();
    assert_eq!(
        host.sent.lock().unwrap().as_slice(),
        &[("claude".into(), "s-old".into(), "这件事不做了，停掉".into())]
    );

    // The host's refusal comes back as the reason; empty words are refused.
    *host.refusal.lock().unwrap() = Some("process stopped".into());
    assert_eq!(
        backend.request("tell_session", words).unwrap_err(),
        "process stopped"
    );
    assert!(backend
        .request("tell_session", json!({"id": "s-old", "words": " "}))
        .is_err());
}

/// The checkpoints keep no words a session said: its cards are read again
/// from its log after a relaunch (#796).
#[test]
fn a_reply_that_waits_on_the_owner_has_its_card_again_after_a_relaunch() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    closing_with(
        &root,
        "11111111-2222-3333-4444-555555555555",
        "等你决定",
        false,
    );
    closing_with(
        &root,
        "22222222-2222-3333-4444-555555555555",
        "已结束",
        false,
    );
    let before = desktop_cards(&mut fixture(home));
    assert_eq!(before.len(), 1);
    assert_eq!(desktop_cards(&mut fixture(home)), before);

    // Of one left for more than a week the words are not looked for, however
    // long a card may wait.
    for (days, cards) in [(6, 1), (8, 0)] {
        let later = Utc::now().timestamp_millis() + days * 86_400_000;
        crate::snapshot::PINNED_CLOCK.set(Some(later));
        let mut backend = fixture(home);
        backend.requests.set_hold_ms(0);
        assert_eq!(desktop_cards(&mut backend).len(), cards, "{days} days on");
    }
}

#[test]
fn a_card_put_away_does_not_come_back_with_a_relaunch() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let root = home.join(".claude/projects/test");
    fs::create_dir_all(&root).unwrap();
    for (session, boxed) in [
        ("11111111-2222-3333-4444-555555555555", false),
        ("22222222-2222-3333-4444-555555555555", true),
        ("33333333-2222-3333-4444-555555555555", true),
    ] {
        closing_with(&root, session, "等你决定", boxed);
    }
    let mut backend = fixture(home);
    let cards = desktop_cards(&mut backend);
    assert_eq!(cards.len(), 3);
    let kept = "33333333-2222-3333-4444-555555555555";
    for card in cards.iter().filter(|card| card["sessionId"] != kept) {
        backend
            .request(
                "answer_request",
                json!({"id": card["id"], "decision": "leave"}),
            )
            .unwrap();
    }
    drop(backend);
    let again = desktop_cards(&mut fixture(home));
    assert_eq!(again.len(), 1, "{again:?}");
    assert_eq!(again[0]["sessionId"], kept);
}
