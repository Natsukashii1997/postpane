//! A Codex thread as the doer.
use super::*;

// #255 (L-14): the session ended once its turn was over, so its plugin
// no longer checks in. Sending is refused twice; the words still wait in
// its queue, which the plugin takes from when the session is opened.
/// #280: a review Codex handed over gets ChatGPT's words back in its
/// own thread, through Codex's queue, never Agent HUD's Claude plugin.
#[test]
fn words_back_to_a_codex_doer_go_into_its_thread() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let rule = Rule {
        doer: Some(CODEX.to_owned()),
        ..Rule::default()
    };
    let Started::Opening { handoff, project } = desk
        .start_ruled(
            &lines,
            "t1",
            None,
            "修登录",
            None,
            "改动如下",
            false,
            &rule,
            1,
        )
        .unwrap()
    else {
        panic!("a first brief opens a conversation");
    };
    desk.open(&lines, &handoff.id, "改动如下", project.as_deref(), || 2)
        .unwrap();
    assert_eq!(
        desk.lock().get(&handoff.id).unwrap().doer.as_deref(),
        Some(CODEX)
    );
    desk.observe(
        &turn("complete", "1. 少一项\n审查出口：返修\n结论：需修改"),
        4,
    );
    assert!(desk.drive(&lines, 5));
    let sent = lines.sent.borrow();
    let back = sent
        .iter()
        .find(|(kind, ..)| kind != "open" && kind != "send");
    let (kind, session, text) = back.expect("words went back");
    assert_eq!((kind.as_str(), session.as_str()), ("codex", "t1"));
    assert!(text.contains("少一项"));
}

/// #282: the letters of a review Codex handed over fly between ChatGPT
/// and Codex's mark, Codex standing where Claude stands.
#[test]
fn letters_fly_between_chatgpt_and_codex_for_a_codex_doer() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = codex_opened(&desk, &lines, None);
    let sent = desk.tosses();
    assert_eq!(
        (sent[0].from.as_str(), sent[0].to.as_str()),
        ("codex", "chatgpt")
    );
    assert!(sent[0].from_left);
    assert_eq!(sent[0].lane, format!("relay:{}:codex", handoff.id));
    desk.observe(
        &turn("complete", "1. 少一项\n审查出口：返修\n结论：需修改"),
        4,
    );
    let back = desk.tosses();
    assert_eq!(
        (back[0].from.as_str(), back[0].to.as_str()),
        ("chatgpt", "codex")
    );
}

/// #282: the timeline says Codex where a Codex review's words go back.
#[test]
fn a_codex_reviews_timeline_names_codex() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = codex_opened(&desk, &lines, Some("L1"));
    desk.observe(
        &turn("complete", "1. 要改方案\n审查出口：决策升级\n结论：需修改"),
        4,
    );
    assert!(desk.drive(&lines, 5));
    let said = serde_json::to_string(&desk.projection(5)).unwrap();
    let up = by_doer(&escalated(), Some(CODEX));
    assert!(said.contains(&up), "{said}");
    assert!(!said.contains("Claude"), "{said}");
    // A Claude review's words stay as they were.
    assert_eq!(by_doer(&escalated(), None), escalated());
    assert_eq!(
        desk.lock().get(&handoff.id).unwrap().doer.as_deref(),
        Some(CODEX)
    );
}

/// #283: words back to a Codex thread are followed by what they said,
/// which its rollout shows a turn begun with once Codex started on them.
#[test]
fn words_back_to_a_codex_thread_are_followed_by_their_words() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = codex_opened(&desk, &lines, None);
    desk.observe(
        &turn("complete", "1. 少一项\n审查出口：返修\n结论：需修改"),
        4,
    );
    assert!(desk.drive(&lines, 5));
    let (prompt, delivery) = last_back(&desk, 5);
    assert_eq!(delivery, "waiting");
    let said = desk
        .lock()
        .get(&handoff.id)
        .unwrap()
        .steps
        .iter()
        .rev()
        .find(|s| s.kind == StepKind::Back)
        .and_then(|s| s.text.clone())
        .unwrap();
    assert!(said.contains("少一项"));
    left_by(&lines, &prompt, "started", None);
    assert!(desk.track(&lines, 6));
    assert_eq!(lines.words.borrow().last(), Some(&said));
    assert_eq!(last_back(&desk, 6).1, "started");
}

/// A review started without naming its doer stays Claude Code's.
#[test]
fn a_review_with_no_doer_named_is_claude_codes() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    assert_eq!(desk.lock().get(&handoff.id).unwrap().doer, None);
    desk.observe(&turn("complete", "审查出口：返修\n结论：需修改"), 4);
    assert!(desk.drive(&lines, 5));
    assert_eq!(replies(&lines), 1);
}

/// #175 with #280: only a Claude Code session runs in the background; a
/// Codex thread that cannot take the words now keeps them in its queue.
#[test]
fn a_codex_doer_is_never_run_as_a_claude_session() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    lines.stopped.set(true);
    lines.reply_fails.set(2);
    let rule = Rule {
        doer: Some(CODEX.to_owned()),
        ..Rule::default()
    };
    let Started::Opening { handoff, project } = desk
        .start_ruled(
            &lines,
            "t1",
            None,
            "修登录",
            None,
            "改动如下",
            false,
            &rule,
            1,
        )
        .unwrap()
    else {
        panic!("a first brief opens a conversation");
    };
    desk.open(&lines, &handoff.id, "改动如下", project.as_deref(), || 2)
        .unwrap();
    desk.observe(
        &turn("complete", "1. 少一项\n审查出口：返修\n结论：需修改"),
        4,
    );
    assert!(desk.drive(&lines, 5));
    assert!(sent_as(&lines, "wake").is_empty());
    assert_eq!(sent_as(&lines, "codex").len(), 1, "queued for Codex");
    assert_eq!(desk.projection(5)[0]["queuedAt"], 5);
    let later = 5 + book::WAKE_AFTER_MS;
    assert!(!desk.wake_queued(&lines, later));
    assert!(sent_as(&lines, "withdraw").is_empty());
    assert!(sent_as(&lines, "wake").is_empty());
}

#[test]
fn earlier_codex_reply_consumed_after_close_updates_only_its_own_receipt_748() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let id = codex_opened(&desk, &lines, None).id;
    {
        let mut book = desk.lock();
        assert!(book.replied("c-new", "first", Some("m1"), 3));
        assert!(book.returned(&id, StepKind::Back, "first", "p1", true, 4));
        assert!(book.asked(&id, None, "next", 5));
        assert!(book.replied("c-new", "second", Some("m2"), 6));
        assert!(book.returned(&id, StepKind::Back, "second", "p2", true, 7));
        assert!(book.passed(&id, "done", 8));
    }
    left_by(&lines, "p1", "started", None);
    left_by(&lines, "p2", "waiting", None);
    assert!(desk.track(&lines, 9));
    let book = desk.lock();
    let h = book.get(&id).unwrap();
    let states: Vec<_> = h.steps.iter().filter_map(|s| s.delivery).collect();
    assert_eq!(states, [Delivery::Started, Delivery::Waiting]);
    assert_eq!((h.phase, h.updated_at), (Phase::Ended, 8));
    assert!(lines.sent.borrow().iter().all(|(k, ..)| k != CODEX));
}

#[test]
fn only_a_formal_answer_can_follow_its_own_calling_turn_748() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    desk.set_review_limit(5).unwrap();
    let start = |brief: &str, origin: Option<&str>, now| {
        desk.start_ruled(
            &lines,
            "t1",
            None,
            "fixture",
            None,
            brief,
            false,
            &Rule {
                doer: Some(CODEX.into()),
                origin: origin.map(str::to_owned),
                ..Default::default()
            },
            now,
        )
        .unwrap()
    };
    let Started::Opening { handoff, project } = start("one", Some("turn-a"), 1) else {
        panic!()
    };
    let id = &handoff.id;
    desk.open(&lines, id, "one", project.as_deref(), || 2)
        .unwrap();
    let get = || desk.lock().get(id).unwrap().clone();
    assert!(get()
        .reply_origin("t1", &get().prompt_for(StepKind::Back))
        .is_none());
    desk.observe(&turn("complete", "第一项\n审查出口：返修\n结论：需修改"), 3);
    let first = get();
    let prompt = first.prompt_for(StepKind::Back);
    assert_eq!(first.reply_origin("t1", &prompt), Some("turn-a"));
    assert_eq!(first.reply_origin("other", &prompt), None);
    assert_eq!(
        first.reply_origin("t1", &first.prompt_for(StepKind::Again)),
        None
    );
    assert_eq!(first.reply_origin("t1", &format!("{id}-n1")), None);
    let wire = serde_json::to_string(&first).unwrap();
    assert!(!wire.contains("turn-a"));
    let restarted: Handoff = serde_json::from_str(&wire).unwrap();
    assert_eq!(restarted.reply_origin("t1", &prompt), None);
    assert!(desk.drive(&lines, 4));
    start("two", Some("turn-b"), 5);
    assert!(matches!(
        start("two", Some("wrong"), 6),
        Started::Sent { repeated: true, .. }
    ));
    assert_eq!(get().reply_origin("t1", &prompt), None);
    desk.observe(&turn("complete", "第二项\n审查出口：返修\n结论：需修改"), 7);
    let second = get();
    let second_id = second.prompt_for(StepKind::Back);
    assert_ne!(second_id, prompt);
    assert_eq!(second.reply_origin("t1", &prompt), None);
    assert_eq!(second.reply_origin("t1", &second_id), Some("turn-b"));
    assert!(desk.drive(&lines, 8));
    start("three", None, 9);
    desk.observe(
        &turn("complete", "第三项\n审查出口：返修\n结论：需修改"),
        10,
    );
    let third = get();
    assert_eq!(
        third.reply_origin("t1", &third.prompt_for(StepKind::Back)),
        None
    );
}
