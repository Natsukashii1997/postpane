//! #598: a review the person asked for in a conversation of their own goes
//! into it, not a new one; one another review holds, or a session reviewing
//! elsewhere, is refused; its tab is the person's and is not closed.
use super::*;
use crate::handoff::named::conversation_named;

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
        assert_eq!(conversation_named(&text).as_deref(), Ok(id), "{text}");
    }
    for text in [
        "",
        "https://chatgpt.com/",
        "https://chatgpt.com/g/g-p-68ab-review/project",
        "https://example.com/c/6a2f9c1e",
        "c/../../x",
        "有空格 的",
    ] {
        assert!(conversation_named(text).is_err(), "{text}");
    }
}
