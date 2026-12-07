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

/// Words sent into a named conversation and never known to have gone in
/// (#444 review round 5, P1-03), the listener not behind: bound, kept
/// unsure, and an engineering review's passing answer to them ends nothing
/// (a thinking review never passes, so it would prove nothing here).
#[test]
fn unsure_named_send_stays_open_after_a_passing_answer() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    lines.send_fails.set(true);
    let rule = Rule {
        conversation: Some("c-mine".to_owned()),
        ..Rule::default()
    };
    let Started::Opening { handoff, project } = desk
        .start_ruled(
            &lines,
            "s1",
            Some("/w"),
            "修登录",
            None,
            "改动如下",
            false,
            &rule,
            1,
        )
        .unwrap()
    else {
        panic!("opening");
    };
    assert_eq!(
        desk.open(&lines, &handoff.id, "改动如下", project.as_deref(), || 2)
            .unwrap(),
        "c-mine"
    );
    let bound = desk.lock().get(&handoff.id).cloned().unwrap();
    assert_eq!(bound.chatgpt_conversation.as_deref(), Some("c-mine"));
    let pending = bound.gate.pending.as_ref().expect("pending send");
    assert!(!pending.answered);
    assert_eq!(
        bound.steps.last().and_then(|step| step.cause),
        Some(crate::handoff::book::Cause::Unconfirmed)
    );

    lines.send_fails.set(false);
    desk.observe(&answered("c-mine", "已检查\n审查出口：通过\n结论：通过"), 3);
    desk.drive(&lines, 4);
    assert_eq!(desk.lock().get(&handoff.id).unwrap().status, Status::Open);
}

#[test]
fn listener_panic_blocks_named_followup_with_restart_instruction() {
    use super::super::driver::hearing;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    let (_temp, desk) = desk();
    let lines = Fake::default();
    let Started::Opening { handoff, project } =
        into(&desk, &lines, "s1", "c-mine", "规划", 1).unwrap()
    else {
        panic!("opening");
    };
    desk.open(&lines, &handoff.id, "规划", project.as_deref(), || 2)
        .unwrap();
    lines.sent.borrow_mut().clear();

    let (panicked, panics) = channel();
    let hear = hearing(
        desk.listener_progress(),
        move |_| {
            panicked.send(()).unwrap();
            panic!("listener cannot record this message");
        },
        || {},
        || {},
    );
    hear(&json!({"type":"turn","phase":"start","conversation":"c-mine"}));
    panics.recv_timeout(Duration::from_secs(2)).unwrap();
    assert!(!desk.listener_progress().wait(Duration::from_secs(2)));

    let refused = into(&desk, &lines, "s1", "c-mine", "第二轮", 3).unwrap_err();
    assert_eq!(refused, guard::listener_broken());
    assert!(
        lines.sent.borrow().is_empty(),
        "{:#?}",
        *lines.sent.borrow()
    );
    drop(hear);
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

/// Earlier word from the extension still being booked when the first brief
/// went into the named conversation (#444 review P1-01): it went in all the
/// same, and no late word would bind it, so it is bound, not failed, and
/// left to the person as never known to have gone in; its answer is taken.
#[test]
fn a_first_brief_into_a_named_conversation_binds_when_earlier_word_is_still_booked() {
    use super::super::driver::hearing;
    use std::sync::mpsc::channel;
    use std::sync::Mutex;
    use std::time::Duration;
    let (_temp, desk) = desk();
    let mut lines = Fake::default();
    let (entered, enters) = channel();
    let (go, release) = channel::<()>();
    let release = Mutex::new(release);
    let hear = hearing(
        desk.listener_progress(),
        move |_| {
            entered.send(()).unwrap();
            release.lock().unwrap().recv().unwrap();
            false
        },
        || {},
        || {},
    );
    // Heard as the words go (#444 review round 7): before, the one gate
    // would refuse them.
    let first = std::cell::Cell::new(true);
    lines.on_send = Some(Box::new(move || {
        if first.replace(false) {
            hear(&json!({"type":"turn","phase":"stopped","conversation":"c-other"}));
            enters
                .recv_timeout(Duration::from_secs(2))
                .expect("the earlier word is being booked");
        }
    }));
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
    let bound = desk.lock().get(&handoff.id).cloned().unwrap();
    assert_eq!(bound.status, Status::Open);
    assert_eq!(bound.chatgpt_conversation.as_deref(), Some("c-mine"));
    assert_eq!(
        bound.steps.last().and_then(|s| s.cause),
        Some(crate::handoff::book::Cause::Unconfirmed)
    );
    go.send(()).unwrap();
    desk.observe(
        &answered("c-mine", "看过了\n评审出口：继续深化\n结论：需修改"),
        3,
    );
    assert_eq!(desk.lock().get(&handoff.id).unwrap().phase, Phase::Replied);
}

/// The same timeout in an engineering review (#444 review rounds 2–3,
/// P1-03): an older answer in the named conversation booked only after the
/// binding, even one that passes, is not this round's, though it answers
/// the very same words typed there before, with or without a prompt id: the
/// words are kept unsure, named by their request. It ends nothing, though
/// driven; the answer to these words is taken, and cannot pass.
#[test]
fn an_older_passing_answer_booked_after_the_binding_does_not_end_the_review() {
    use super::super::driver::hearing;
    use std::sync::mpsc::channel;
    use std::sync::Mutex;
    use std::time::Duration;
    let (_temp, desk) = desk();
    let mut lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p-new".into());
    let (entered, enters) = channel();
    let (go, release) = channel::<()>();
    let release = Mutex::new(release);
    let hear = hearing(
        desk.listener_progress(),
        move |_| {
            entered.send(()).unwrap();
            release.lock().unwrap().recv().unwrap();
            false
        },
        || {},
        || {},
    );
    // Heard as the words go (#444 review round 7): before, the one gate
    // would refuse them.
    let first = std::cell::Cell::new(true);
    lines.on_send = Some(Box::new(move || {
        if first.replace(false) {
            hear(&json!({"type":"turn","phase":"stopped","conversation":"c-other"}));
            enters
                .recv_timeout(Duration::from_secs(2))
                .expect("the earlier word is being booked");
        }
    }));
    let rule = Rule {
        conversation: Some("c-mine".to_owned()),
        ..Rule::default()
    };
    let Started::Opening { handoff, project } = desk
        .start_ruled(
            &lines,
            "s1",
            Some("/w"),
            "修登录",
            None,
            "改动如下",
            false,
            &rule,
            1,
        )
        .unwrap()
    else {
        panic!("it starts as an opening one does");
    };
    desk.open(&lines, &handoff.id, "改动如下", project.as_deref(), || 2)
        .unwrap();
    go.send(()).unwrap();
    // Kept unsure, and not looked for as a later review's words are (#646).
    let unsure = desk.lock().get(&handoff.id).unwrap().gate.pending.clone();
    assert!(unsure.is_some_and(|p| p.booked && !p.answered));
    assert!(desk.lock().to_find(i64::MAX / 2).is_empty());
    let passing = "没问题\n审查出口：通过\n结论：通过";
    // An answer to the person's own words before, known by its prompt id,
    // and one to words of theirs with no id: neither is this round's.
    let older = [
        json!({"type":"turn","phase":"complete","conversation":"c-mine","reply":passing,"prompt":"改动如下","promptId":"p-old","messageId":"m1","tab":1}),
        json!({"type":"turn","phase":"complete","conversation":"c-mine","reply":passing,"prompt":"我之前自己问的一句话","messageId":"m2","tab":1}),
        json!({"type":"turn","phase":"complete","conversation":"c-mine","reply":passing,"prompt":"改动如下","messageId":"m4","tab":1}),
    ];
    for turn in &older {
        desk.observe(turn, 3);
        desk.drive(&lines, 4);
        let held = desk.lock().get(&handoff.id).cloned().unwrap();
        assert_eq!(held.status, Status::Open, "{turn}");
        assert_ne!(held.phase, Phase::Replied, "{turn}");
    }
    desk.observe(
        &json!({"type":"turn","phase":"complete","conversation":"c-mine","reply":passing,"prompt":asked(),"promptId":"p-new","messageId":"m3","tab":1}),
        5,
    );
    desk.drive(&lines, 6);
    let answered = desk.lock().get(&handoff.id).cloned().unwrap();
    // Taken, and handed back to the session; not ended as a pass.
    assert!(answered.steps.iter().any(|s| s.kind == StepKind::Reply));
    assert_eq!(answered.phase, Phase::Returned);
    assert_eq!(
        answered.status,
        Status::Open,
        "words never known to have gone in cannot pass"
    );
}
