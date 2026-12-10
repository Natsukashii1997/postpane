//! #598: a review the person asked for in a conversation of their own goes
//! into it, not a new one; one another review holds, or a session reviewing
//! elsewhere, is refused; its tab is the person's and is not closed.
use super::*;
use crate::handoff::named::{conversation_named, pick, theirs};

/// A first brief from `session` into `conversation`, as `relay` starts it.
fn into(
    desk: &Desk,
    lines: &Fake,
    session: &str,
    conversation: &str,
    brief: &str,
    now: i64,
) -> Result<Started, String> {
    let rule = Rule {
        conversation: Some(conversation.to_owned()),
        ..Rule::default()
    };
    desk.start_ruled(
        lines,
        session,
        Some("/w"),
        "思维评审｜规划",
        None,
        brief,
        false,
        &rule,
        now,
    )
}

/// A turn finishing in `conversation`, answering the words last sent.
fn answered(conversation: &str, reply: &str) -> Value {
    json!({"type":"turn","phase":"complete","conversation":conversation,"reply":reply,"prompt":asked(),"tab":1})
}

#[test]
fn the_first_brief_goes_into_the_named_conversation_not_a_new_one() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let Started::Opening { handoff, project } =
        into(&desk, &lines, "s1", "c-mine", "规划全文", 1).unwrap()
    else {
        panic!("it starts as an opening one does");
    };
    assert_eq!(
        desk.open(&lines, &handoff.id, "规划全文", project.as_deref(), || 2)
            .unwrap(),
        "c-mine"
    );
    // Put on the watched list under the review's name, then sent there:
    // nothing opened.
    let sent = lines.sent.borrow().clone();
    assert_eq!(sent.len(), 2, "{sent:?}");
    assert_eq!(
        (sent[0].0.as_str(), sent[0].1.as_str()),
        ("watch", "c-mine")
    );
    assert_eq!(sent[0].2, "思维评审｜规划");
    assert_eq!((sent[1].0.as_str(), sent[1].1.as_str()), ("send", "c-mine"));
    // Named by its request, as an opening's words are (#542).
    assert!(sent[1].2.starts_with(&book::tagged(&handoff.request(), "")));
    assert_eq!(lines.requests.borrow().as_slice(), [handoff.request()]);
    let bound = desk.lock().get(&handoff.id).cloned().unwrap();
    assert_eq!(bound.status, Status::Open);
    assert_eq!(bound.chatgpt_conversation.as_deref(), Some("c-mine"));
    // Its answer is taken as any review's.
    desk.observe(
        &answered("c-mine", "看过了\n评审出口：继续深化\n结论：需修改"),
        3,
    );
    assert_eq!(desk.lock().get(&handoff.id).unwrap().phase, Phase::Replied);
    // The next brief goes on in it, named or not.
    let Started::Sent { handoff: next, .. } = desk
        .start(
            &lines,
            "s1",
            Some("/w"),
            "思维评审｜规划",
            None,
            "第二轮",
            false,
            4,
        )
        .unwrap()
    else {
        panic!("the next brief goes into the same conversation");
    };
    assert_eq!(next.id, handoff.id);
    assert_eq!(last_sent(&lines).1, "c-mine");
}

#[test]
fn a_conversation_another_review_holds_is_refused() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    // s1 reviews in c-new, opened by PostPane.
    let first = opened(&desk, &lines);
    let refused = into(&desk, &lines, "s2", "c-new", "规划", 3).unwrap_err();
    assert!(refused.contains(&first.id), "names the review: {refused}");
    // One still opening into a named conversation holds it too.
    let Started::Opening { handoff, .. } = into(&desk, &lines, "s2", "c-x", "规划", 4).unwrap()
    else {
        panic!("free");
    };
    let refused = into(&desk, &lines, "s3", "c-x", "规划", 5).unwrap_err();
    assert!(refused.contains(&handoff.id), "names the review: {refused}");
    assert_eq!(desk.lock().list.len(), 2, "nothing begun");
}

#[test]
fn a_session_reviewing_in_another_conversation_ends_that_first() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    desk.observe(&turn("complete", "还差\n审查出口：返修\n结论：需修改"), 3);
    let refused = into(&desk, &lines, "s1", "c-other", "规划", 4).unwrap_err();
    assert!(refused.contains("relay_end"), "{refused}");
    assert_eq!(
        desk.lock().get(&handoff.id).unwrap().status,
        Status::Open,
        "the review going on is left as it was"
    );
    // Naming the conversation it reviews in goes on in it.
    let Started::Sent { handoff: sent, .. } =
        into(&desk, &lines, "s1", "c-new", "第二轮", 5).unwrap()
    else {
        panic!("goes on");
    };
    assert_eq!(sent.id, handoff.id);
}

#[test]
fn the_named_conversations_tab_is_not_closed_when_it_ends() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let Started::Opening { handoff, project } =
        into(&desk, &lines, "s1", "c-mine", "规划", 1).unwrap()
    else {
        panic!("opening");
    };
    desk.open(&lines, &handoff.id, "规划", project.as_deref(), || 2)
        .unwrap();
    assert!(desk.change(|book| book.end(&handoff.id, 3)));
    desk.projection_told(&lines, 4);
    let told = lines
        .told_ended
        .borrow()
        .last()
        .cloned()
        .unwrap_or_default();
    assert!(told.conversations.is_empty(), "{told:?}");
}

#[test]
fn send_never_pressed_fails_it_and_unsure_binds_it() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    lines.send_unpressed.set(true);
    let Started::Opening { handoff, project } =
        into(&desk, &lines, "s1", "c-mine", "规划", 1).unwrap()
    else {
        panic!("opening");
    };
    assert!(desk
        .open(&lines, &handoff.id, "规划", project.as_deref(), || 2)
        .is_err());
    assert_eq!(desk.lock().get(&handoff.id).unwrap().status, Status::Failed);
    // Never known to have gone in: bound, so its answer, if one comes,
    // is not lost.
    lines.send_unpressed.set(false);
    lines.send_fails.set(true);
    let Started::Opening { handoff, project } =
        into(&desk, &lines, "s2", "c-two", "规划", 3).unwrap()
    else {
        panic!("opening");
    };
    assert_eq!(
        desk.open(&lines, &handoff.id, "规划", project.as_deref(), || 4)
            .unwrap(),
        "c-two"
    );
    assert_eq!(desk.lock().get(&handoff.id).unwrap().status, Status::Open);
}

#[test]
fn a_conversation_is_named_by_its_link_or_its_id() {
    let id = "6a2f9c1e-0b7d-8001-9f3a-1c2d3e4f5a6b";
    for text in [
        id.to_owned(),
        format!("https://chatgpt.com/c/{id}"),
        format!(" https://chatgpt.com/c/{id}?model=gpt-5#x "),
        format!("https://chatgpt.com/g/g-p-68ab-review/c/{id}"),
        format!("chatgpt.com/c/{id}/"),
        format!("https://chat.openai.com/c/{id}"),
    ] {
        assert_eq!(conversation_named(&text), Ok(Some(id.to_owned())), "{text}");
    }
    // A link that names none is refused.
    for text in [
        "https://chatgpt.com/",
        "https://chatgpt.com/g/g-p-68ab-review/project",
        "https://example.com/c/6a2f9c1e-0b7d-8001-9f3a-1c2d3e4f5a6b",
        "chatgpt.com/c/../x",
    ] {
        assert!(conversation_named(text).is_err(), "{text}");
    }
    // Anything else is a conversation's name (#600).
    for text in ["牛马之家-重构项目推进板块", "OGSM", "A/B 测试", "6a2f9c1e"] {
        assert_eq!(conversation_named(text), Ok(None), "{text}");
    }
}

/// The ChatGPT conversations PostPane knows, as its sessions list has them.
fn known() -> Vec<Value> {
    vec![
        json!({"id":"chatgpt:6b0c3b0e-76f8-83ee-b054-d9105329f794","title":"【驿窗送审 h1a227c6a1fa00~0】 牛马之家-重构项目推进板块｜规划 v4 复审","review":true}),
        json!({"id":"chatgpt:6b0c2215-33e0-83e8-a1d9-7271cb2ec375","title":"牛马之家-重构项目推进板块","review":true}),
        json!({"id":"chatgpt:6b0c1b82-ecf0-83ec-b551-1f6d49c9e509","title":"牛马之家-重构项目推进板块"}),
        json!({"id":"claude:s1","title":"牛马之家-重构项目推进板块"}),
        json!({"id":"chatgpt:6b0c227a-db8c-83e8-afae-fb7074a322d1","title":"审查重构OGSM"}),
        json!({"id":"chatgpt:6b0c210b-19ec-83ee-9362-b1831618acb6","title":"excel是我梳理的公司27年的 OGSM 的最新内容"}),
        json!({"id":"chatgpt:6b0c11ba-bc34-83ee-a3e9-eb9aeea263c1","title":"驿窗｜智能体自行结束接力 #587","review":true}),
    ]
}

#[test]
fn a_conversation_is_picked_by_its_name_the_persons_own_first() {
    let known = known();
    // Named alike, the person's own goes before the review PostPane opened.
    assert_eq!(
        pick(" 牛马之家-重构项目推进板块 ", &known).as_deref(),
        Ok("6b0c1b82-ecf0-83ec-b551-1f6d49c9e509")
    );
    // The whole name before a part of one.
    assert_eq!(
        pick("审查重构OGSM", &known).as_deref(),
        Ok("6b0c227a-db8c-83e8-afae-fb7074a322d1")
    );
    // A review PostPane opened, when it is the only one so named.
    assert_eq!(
        pick("驿窗｜智能体自行结束接力 #587", &known).as_deref(),
        Ok("6b0c11ba-bc34-83ee-a3e9-eb9aeea263c1")
    );
    // Part of two names: not guessed; both are offered by their links.
    let both = pick("ogsm", &known).unwrap_err();
    assert!(
        both.contains("chatgpt.com/c/6b0c227a-db8c-83e8-afae-fb7074a322d1"),
        "{both}"
    );
    assert!(
        both.contains("chatgpt.com/c/6b0c210b-19ec-83ee-9362-b1831618acb6"),
        "{both}"
    );
    // None so named.
    let none = pick("没有这个对话", &known).unwrap_err();
    assert!(!none.contains("chatgpt.com/c/"), "{none}");
}

#[test]
fn a_conversation_the_person_named_stays_theirs_once_watched() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let Started::Opening { handoff, project } = into(
        &desk,
        &lines,
        "s1",
        "6b0c1b82-ecf0-83ec-b551-1f6d49c9e509",
        "规划",
        1,
    )
    .unwrap() else {
        panic!("opening");
    };
    desk.open(&lines, &handoff.id, "规划", project.as_deref(), || 2)
        .unwrap();
    // Watched now, the sessions list counts it a review, as the one
    // PostPane opened under the same name.
    let mut known = known();
    known[2]["review"] = json!(true);
    assert!(
        pick("牛马之家-重构项目推进板块", &known).is_err(),
        "two reviews alike"
    );
    theirs(&desk.lock(), &mut known);
    assert_eq!(
        pick("牛马之家-重构项目推进板块", &known).as_deref(),
        Ok("6b0c1b82-ecf0-83ec-b551-1f6d49c9e509")
    );
}

/// A review that went into the person's conversation, answered and ended.
fn named_and_ended(desk: &Desk, lines: &Fake, rule: Rule, title: &str) -> Handoff {
    let Started::Opening { handoff, project } = desk
        .start_ruled(
            lines,
            "s1",
            Some("/w"),
            title,
            None,
            "规划",
            false,
            &rule,
            1,
        )
        .unwrap()
    else {
        panic!("opening");
    };
    desk.open(lines, &handoff.id, "规划", project.as_deref(), || 2)
        .unwrap();
    desk.observe(&answered("c-mine", "还差\n审查出口：返修\n结论：需修改"), 3);
    assert!(desk.change(|book| book.end(&handoff.id, 4)));
    desk.lock().get(&handoff.id).cloned().unwrap()
}

#[test]
fn a_new_handoff_of_the_same_review_goes_on_in_the_conversation_named() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let rule = Rule {
        conversation: Some("c-mine".into()),
        ..Rule::default()
    };
    named_and_ended(&desk, &lines, rule, "思维评审｜规划");
    // The same session hands the same review over again, naming nothing
    // (past its cap, or ended meanwhile): into the same conversation.
    let Started::Opening { handoff, project } = desk
        .start(
            &lines,
            "s1",
            Some("/w"),
            "思维评审｜规划",
            None,
            "v6",
            false,
            5,
        )
        .unwrap()
    else {
        panic!("a new handoff");
    };
    assert_eq!(handoff.named.as_deref(), Some("c-mine"));
    assert_eq!(
        desk.open(&lines, &handoff.id, "v6", project.as_deref(), || 6)
            .unwrap(),
        "c-mine"
    );
    assert!(desk.change(|book| book.end(&handoff.id, 7)));
    // Another review of the session opens a conversation of its own.
    let Started::Opening { handoff, .. } = desk
        .start(
            &lines,
            "s1",
            Some("/w"),
            "思维评审｜别的",
            None,
            "另一件",
            false,
            7,
        )
        .unwrap()
    else {
        panic!("a new handoff");
    };
    assert_eq!(handoff.named, None);
}

#[test]
fn a_review_chain_goes_on_in_the_conversation_named_from_another_session() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let rule = Rule {
        conversation: Some("c-mine".into()),
        risk: Some("L2".into()),
        ..Rule::default()
    };
    let first = named_and_ended(&desk, &lines, rule, "修登录");
    let chain = first
        .gate
        .chain
        .clone()
        .expect("an engineering review has a chain");
    let rule = Rule {
        chain: Some(chain),
        ..Rule::default()
    };
    let Started::Opening { handoff, .. } = desk
        .start_ruled(
            &lines,
            "s2",
            Some("/w"),
            "修登录",
            None,
            "拆单续审",
            false,
            &rule,
            5,
        )
        .unwrap()
    else {
        panic!("a new handoff on the chain");
    };
    assert_eq!(handoff.named.as_deref(), Some("c-mine"));
}

/// A 思维评审 in `cwd` from `session` into the person's conversation,
/// answered and ended.
fn thinking_named(desk: &Desk, lines: &Fake, session: &str, cwd: &str) {
    let rule = Rule {
        conversation: Some("c-mine".into()),
        ..Rule::default()
    };
    let Started::Opening { handoff, project } = desk
        .start_ruled(
            lines,
            session,
            Some(cwd),
            "思维评审｜规划",
            None,
            "规划",
            false,
            &rule,
            1,
        )
        .unwrap()
    else {
        panic!("opening");
    };
    desk.open(lines, &handoff.id, "规划", project.as_deref(), || 2)
        .unwrap();
    desk.observe(
        &answered("c-mine", "还差\n评审出口：继续深化\n结论：需修改"),
        3,
    );
    assert!(desk.change(|book| book.end(&handoff.id, 4)));
}

/// What a new handoff of `title` from `session` in `cwd` goes into.
fn named_next(desk: &Desk, lines: &Fake, session: &str, cwd: &str, title: &str) -> Option<String> {
    let Started::Opening { handoff, .. } = desk
        .start(lines, session, Some(cwd), title, None, "续审", false, 5)
        .unwrap()
    else {
        panic!("a new handoff");
    };
    handoff.named
}

#[test]
fn a_thinking_review_goes_on_in_the_conversation_named_from_another_session() {
    // #604: a 思维评审 has no chain; another session of the same project
    // (a handover's, a worktree's, the session's id changed) goes on in it.
    let (_temp, desk) = desk();
    let lines = Fake::default();
    thinking_named(&desk, &lines, "s1", "/p/niuma");
    assert_eq!(
        named_next(
            &desk,
            &lines,
            "s2",
            "/p/niuma/.claude/worktrees/x",
            "思维评审｜规划"
        )
        .as_deref(),
        Some("c-mine")
    );
}

#[test]
fn a_thinking_review_of_another_project_or_name_opens_its_own() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    thinking_named(&desk, &lines, "s1", "/p/niuma");
    assert_eq!(
        named_next(&desk, &lines, "s2", "/p/other", "思维评审｜规划"),
        None
    );
    assert_eq!(
        named_next(&desk, &lines, "s3", "/p/niuma", "思维评审｜别的"),
        None
    );
}

#[test]
fn a_project_is_its_folder_whatever_worktree() {
    use crate::handoff::named::project_of;
    assert_eq!(project_of("/p/niuma/.claude/worktrees/x"), "/p/niuma");
    assert_eq!(project_of("/p/niuma/.claude/worktrees/x/sub"), "/p/niuma");
    assert_eq!(project_of("/p/niuma/"), "/p/niuma");
    assert_eq!(project_of("/p/niuma"), "/p/niuma");
}

#[test]
fn a_project_is_found_by_its_git_folder_from_any_subfolder() {
    // TR159-P2-05: a session started in `<project>/src` is the project's too.
    use crate::handoff::named::project_of;
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("niuma");
    std::fs::create_dir_all(root.join(".git")).unwrap();
    std::fs::create_dir_all(root.join("src/deep")).unwrap();
    let root_s = root.to_string_lossy().into_owned();
    assert_eq!(project_of(&format!("{root_s}/src/deep")), root_s);
    assert_eq!(
        project_of(&format!("{root_s}/.claude/worktrees/x/src")),
        root_s
    );
    assert_eq!(project_of(&root_s), root_s);
}

#[test]
fn a_thinking_review_from_a_subfolder_goes_into_the_conversation_named() {
    // TR159-P2-05 and its round 2 ask: the new handoff's words really go
    // into the conversation named, nothing opened.
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("niuma");
    std::fs::create_dir_all(root.join(".git")).unwrap();
    std::fs::create_dir_all(root.join("src")).unwrap();
    let root_s = root.to_string_lossy().into_owned();
    let (_temp, desk) = desk();
    let lines = Fake::default();
    thinking_named(&desk, &lines, "s1", &root_s);
    let Started::Opening { handoff, project } = desk
        .start(
            &lines,
            "s2",
            Some(&format!("{root_s}/src")),
            "思维评审｜规划",
            None,
            "续审",
            false,
            5,
        )
        .unwrap()
    else {
        panic!("a new handoff");
    };
    assert_eq!(handoff.named.as_deref(), Some("c-mine"));
    let opens = || lines.sent.borrow().iter().filter(|s| s.0 == "open").count();
    let before = opens();
    assert_eq!(
        desk.open(&lines, &handoff.id, "续审", project.as_deref(), || 6)
            .unwrap(),
        "c-mine"
    );
    let last = last_sent(&lines);
    assert_eq!((last.0.as_str(), last.1.as_str()), ("send", "c-mine"));
    assert_eq!(opens(), before, "nothing opened");
}

/// #544 gap 44: the first words into the person's conversation never known
/// to have gone in were taken as gone in: nothing looked for them, and an
/// answer could pass. As a review's now: stopped, told, looked for.
mod unsure {
    use super::*;
    use crate::handoff::book::{FIND_AFTER_MS, FIND_EVERY_MS, FIND_MOST};

    const PASS: &str = "看过了\n评审出口：收敛\n结论：通过";

    /// A handoff bound to `c-mine` at 2, its words not known to be there.
    fn begun(desk: &Desk, lines: &Fake) -> Handoff {
        let Started::Opening { handoff, project } =
            into(desk, lines, "s1", "c-mine", "规划全文", 1).unwrap()
        else {
            panic!()
        };
        lines.send_fails.set(true);
        desk.open(lines, &handoff.id, "规划全文", project.as_deref(), || 2)
            .unwrap();
        lines.send_fails.set(false);
        desk.lock().get(&handoff.id).cloned().unwrap()
    }
    fn at(desk: &Desk, id: &str) -> Handoff {
        desk.lock().get(id).cloned().unwrap()
    }
    fn asks(handoff: &Handoff) -> usize {
        let asks = handoff.steps.iter();
        asks.filter(|s| s.kind == StepKind::Ask).count()
    }

    #[test]
    fn they_stop_the_round_trip_are_told_of_and_found_there() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        assert_eq!(handoff.chatgpt_conversation.as_deref(), Some("c-mine"));
        assert!(!handoff.auto && handoff.unsure());
        assert_eq!(asks(&handoff), 1, "on the card once");
        assert!(desk.tell(&lines, 3));
        // Looked for as a review's, and found: it went in after all.
        let request = handoff.request();
        desk.find_unsure(&lines, 2 + FIND_AFTER_MS - 1);
        assert!(sent_as(&lines, "find").is_empty(), "not yet");
        desk.find_unsure(&lines, 2 + FIND_AFTER_MS);
        assert_eq!(sent_as(&lines, "find").len(), 1);
        let there = json!({"type":"found","conversation":"c-mine","request":request,"outcome":"there","promptId":"p1"});
        assert!(desk.observe(&there, 50_000));
        let found = at(&desk, &handoff.id);
        assert!(found.auto && !found.unsure(), "{:?}", found.halt);
        assert_eq!(found.last_asked().unwrap().asked_id.as_deref(), Some("p1"));
        assert_eq!(asks(&found), 1, "on the card once");
        assert!(desk.tell(&lines, 50_001), "set right");
        // Its answer may pass now.
        let mut answer = answered("c-mine", PASS);
        answer["promptId"] = json!("p1");
        desk.observe(&answer, 60_000);
        assert!(!at(&desk, &handoff.id).unsure());
    }

    #[test]
    fn an_answer_before_they_are_found_counts_and_cannot_pass() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        desk.observe(&answered("c-mine", PASS), 10);
        desk.drive(&lines, 11);
        let after = at(&desk, &handoff.id);
        assert!(after.last_reply().is_some(), "taken");
        assert!(after.unsure() && after.live(), "not ended as passed");
        assert_eq!(asks(&after), 1, "on the card once");
    }

    #[test]
    fn word_of_them_come_late_sets_it_right() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        let late = json!({"type":"sent","ok":true,"requestId":handoff.request(),"promptId":"p1"});
        assert!(desk.observe(&late, 40));
        let known = at(&desk, &handoff.id);
        assert!(known.auto && !known.unsure());
        assert_eq!(known.last_asked().unwrap().asked_id.as_deref(), Some("p1"));
        assert!(!desk.observe(&late, 41), "once");
    }

    #[test]
    fn never_found_they_go_to_the_person() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        let mut now = 2 + FIND_AFTER_MS;
        for _ in 0..FIND_MOST {
            desk.find_unsure(&lines, now);
            now += FIND_EVERY_MS;
        }
        desk.lose_unfound(now);
        let lost = at(&desk, &handoff.id);
        assert!(lost.unsure() && !lost.auto);
        assert!(lost.gate.pending.as_ref().unwrap().lost);
    }

    /// What is kept in `data` now, put in `copy`: what a quit now leaves.
    fn kept_then(data: &std::path::Path, copy: &std::path::Path) {
        let (from, to) = (data.join("chatgpt"), copy.join("chatgpt"));
        std::fs::create_dir_all(&to).unwrap();
        for file in std::fs::read_dir(from).unwrap().map(Result::unwrap) {
            if file.file_type().unwrap().is_file() {
                std::fs::copy(file.path(), to.join(file.file_name())).unwrap();
            }
        }
    }

    /// Review of #667, P1-02: the app quits while the first words go. What
    /// is on disk then says they were going, so the next run looks for them
    /// and does not take the opening as failed, to be sent again.
    #[test]
    fn a_quit_while_they_go_leaves_them_to_be_looked_for() {
        let (temp, desk) = desk();
        let (data, copy) = (temp.path().join("data"), temp.path().join("then"));
        let mut lines = Fake::default();
        let (from, to) = (data, copy.clone());
        lines.on_send = Some(Box::new(move || kept_then(&from, &to)));
        let handoff = begun(&desk, &lines);
        lines.on_send = None;
        let again = Desk::new(Some(copy));
        let then = at(&again, &handoff.id);
        assert_eq!(then.status, Status::Open, "{:?}", then.error);
        assert_eq!(then.chatgpt_conversation.as_deref(), Some("c-mine"));
        assert!(then.unsure() && !then.auto);
        assert_eq!(asks(&then), 1, "on the card once");
        // Out since before the quit, not since the restart (P2-02).
        again.find_unsure(&lines, then.phase_at);
        assert_eq!(sent_as(&lines, "find").len(), 1);
        let there = json!({"type":"found","conversation":"c-mine","request":handoff.request(),"outcome":"there","promptId":"p1"});
        assert!(again.observe(&there, then.phase_at + FIND_AFTER_MS + 1));
        let found = at(&again, &handoff.id);
        assert!(found.auto && !found.unsure(), "{:?}", found.halt);
    }

    /// Round 2 P1-02: the extension's word they went in comes before
    /// sending returns. The handoff is bound as that is kept, so a quit
    /// right then does not leave a failed opening to send them again.
    #[test]
    fn word_before_it_is_bound_binds_it() {
        let (temp, desk) = desk();
        let (data, copy) = (temp.path().join("data"), temp.path().join("then"));
        let desk = std::rc::Rc::new(desk);
        let mut lines = Fake::default();
        let (hears, to) = (desk.clone(), copy.clone());
        lines.on_send = Some(Box::new(move || {
            let request = hears.lock().list.last().unwrap().request();
            let word = json!({"type":"sent","ok":true,"requestId":request,"promptId":"p1"});
            assert!(hears.observe(&word, 2));
            kept_then(&data, &to);
        }));
        // Its send gives up all the same: nothing is unsure, nothing stops.
        let handoff = begun(&desk, &lines);
        for desk in [&*desk, &Desk::new(Some(copy))] {
            let then = at(desk, &handoff.id);
            assert_eq!(then.status, Status::Open, "{:?}", then.error);
            assert_eq!(then.chatgpt_conversation.as_deref(), Some("c-mine"));
            assert!(then.auto && !then.unsure(), "{:?}", then.halt);
            assert_eq!(then.last_asked().unwrap().asked_id.as_deref(), Some("p1"));
            assert_eq!(asks(&then), 1, "on the card once");
        }
    }

    /// Found long after they went, their answer is waited for from then, as
    /// a review's: the round trip turned on again does not stop at once.
    #[test]
    fn found_late_their_answer_is_waited_for_from_then() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        let late = 45 * 60_000;
        desk.find_unsure(&lines, late);
        let there = json!({"type":"found","conversation":"c-mine","request":handoff.request(),"outcome":"there","promptId":"p1"});
        assert!(desk.observe(&there, late));
        desk.change(|book| book.overdue(late + 1, "没回信", "没领"));
        let found = at(&desk, &handoff.id);
        assert!(found.auto, "{:?}", found.halt);
    }

    /// Known to have gone in, or send never pressed: nothing stays unsure.
    #[test]
    fn they_stay_unsure_only_when_not_known() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        for (session, conversation, unpressed) in [("s1", "c-in", false), ("s2", "c-out", true)] {
            lines.send_unpressed.set(unpressed);
            let Started::Opening { handoff, project } =
                into(&desk, &lines, session, conversation, "规划全文", 1).unwrap()
            else {
                panic!()
            };
            let opened = desk.open(&lines, &handoff.id, "规划全文", project.as_deref(), || 2);
            assert_eq!(opened.is_err(), unpressed);
            assert!(!at(&desk, &handoff.id).unsure());
        }
    }

    /// Review of #667, P2-01: ChatGPT beginning to write does not put the
    /// first look off.
    #[test]
    fn the_wait_for_the_first_look_runs_from_when_they_went() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        begun(&desk, &lines);
        let start = json!({"type":"turn","phase":"start","conversation":"c-mine"});
        assert!(desk.observe(&start, 30_000));
        desk.find_unsure(&lines, 2 + FIND_AFTER_MS);
        assert_eq!(sent_as(&lines, "find").len(), 1);
    }

    /// Review of #667, P1-01: as a review's (P1-12), an answer before word
    /// of them never passes; word after it goes on the card. It is not
    /// stuck so: the next review known to have gone in clears it, and its
    /// answer may pass.
    #[test]
    fn answered_before_they_are_known_the_next_review_goes_on() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        desk.observe(&answered("c-mine", PASS), 10);
        let late = json!({"type":"sent","ok":true,"requestId":handoff.request(),"promptId":"p1"});
        desk.observe(&late, 11);
        let noted = at(&desk, &handoff.id);
        assert!(noted.unsure() && noted.live(), "still cannot pass");
        assert_eq!(
            noted.steps.last().unwrap().text.as_deref(),
            Some(guard::confirmed_late().as_str())
        );
        *lines.asked_as.borrow_mut() = Some("p2".into());
        let next = into(&desk, &lines, "s1", "c-mine", "再看一遍", 20).unwrap();
        assert!(matches!(next, Started::Sent { .. }));
        let after = at(&desk, &handoff.id);
        assert!(!after.unsure() && after.auto, "{:?}", after.halt);
    }

    /// An ask to mend kept as old versions did (`booked`, in the review's
    /// place) is still not looked for.
    #[test]
    fn an_old_kept_mending_is_not_looked_for() {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        let handoff = begun(&desk, &lines);
        desk.change(|book| {
            let kept = book.list.iter_mut().find(|h| h.id == handoff.id).unwrap();
            kept.gate.pending.as_mut().unwrap().request = format!("{}~format3", kept.id);
        });
        desk.find_unsure(&lines, 2 + 10 * FIND_AFTER_MS);
        assert!(sent_as(&lines, "find").is_empty());
    }
}
