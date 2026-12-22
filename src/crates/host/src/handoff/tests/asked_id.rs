//! #410 (2026-11-19): an answer is held to the words a handoff sent by the
//! prompt they went in as, ChatGPT's id for it, not by how the page draws
//! them. A long brief ChatGPT made an attachment drew no words, and its
//! answer waited unclaimed (19:27 「#348 解冲突定向复核」).
use super::super::prompt::prompt_unread;
use super::*;

const ATTACHED: &str = "粘贴的文本 (1)(1).txt文档";

/// A brief long enough for ChatGPT to make an attachment of.
fn long_brief() -> String {
    format!(
        "驿窗｜#348 解冲突定向复核（L1）\n{}",
        "合并后复核 belongs.rs 的解冲突。".repeat(80)
    )
}

/// A handoff opened with `brief`, the page showing it went in as `asked`.
fn opened_with(desk: &Desk, lines: &Fake, brief: &str, asked: Option<&str>) -> Handoff {
    *lines.asked_as.borrow_mut() = asked.map(str::to_owned);
    let Started::Opening { handoff, project } = desk
        .start(
            lines,
            "s1",
            Some("/w"),
            "解冲突复核",
            Some("只读复核"),
            brief,
            false,
            1,
        )
        .unwrap()
    else {
        panic!("a first brief opens a conversation");
    };
    desk.open(lines, &handoff.id, brief, project.as_deref(), || 2)
        .unwrap();
    handoff
}

/// A finished turn answering `prompt`, ChatGPT's `prompt_id` for it.
fn answered(prompt: &str, prompt_id: Option<&str>, reply: &str, message: &str) -> Value {
    json!({"type":"turn","phase":"complete","conversation":"c-new","reply":reply,
        "messageId":message,"prompt":prompt,"promptId":prompt_id})
}

fn phase(desk: &Desk, id: &str) -> Phase {
    desk.lock().get(id).unwrap().phase
}

#[test]
fn an_answer_is_held_to_the_prompt_its_words_went_in_as() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, &long_brief(), Some("p1"));
    let kept = desk.lock().get(&handoff.id).cloned().unwrap();
    assert_eq!(kept.last_asked().unwrap().asked_id.as_deref(), Some("p1"));
    // The page shows only the attachment: the id is enough.
    desk.observe(
        &answered(ATTACHED, Some("p1"), "审查出口：返修\n结论：需修改", "m1"),
        3,
    );
    assert_eq!(phase(&desk, &handoff.id), Phase::Replied);
}

#[test]
fn an_answer_to_another_prompt_is_not_taken_even_with_the_same_words() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, "改动如下", Some("p1"));
    // The person sent the very same words again in that conversation.
    desk.observe(&answered("改动如下", Some("p2"), "我的回答", "m9"), 3);
    assert_eq!(phase(&desk, &handoff.id), Phase::Delivered);
    // The extension of before names no id: held to the words as before.
    desk.observe(
        &answered("改动如下", None, "审查出口：返修\n结论：需修改", "m1"),
        4,
    );
    assert_eq!(phase(&desk, &handoff.id), Phase::Replied);
}

#[test]
fn the_next_round_is_held_to_its_own_prompt() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, "改动如下", Some("p1"));
    desk.observe(
        &answered("改动如下", Some("p1"), "审查出口：返修\n结论：需修改", "m1"),
        3,
    );
    desk.act(&lines, &handoff.id, "back", 4).unwrap();
    *lines.asked_as.borrow_mut() = Some("p2".into());
    desk.start(
        &lines,
        "s1",
        Some("/w"),
        "解冲突复核",
        Some("改完"),
        "第 2 轮",
        false,
        5,
    )
    .unwrap();
    // A late copy of round one's answer, by its prompt, is not round two's.
    desk.observe(&answered("改动如下", Some("p1"), "旧回信", "m1b"), 6);
    assert_eq!(phase(&desk, &handoff.id), Phase::Delivered);
    desk.observe(
        &answered(ATTACHED, Some("p2"), "审查出口：返修\n结论：需修改", "m2"),
        7,
    );
    assert_eq!(phase(&desk, &handoff.id), Phase::Replied);
}

#[test]
fn words_sent_after_the_wait_gave_up_keep_the_prompt_the_extension_names_later() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, "改动如下", Some("p1"));
    desk.observe(
        &answered("改动如下", Some("p1"), "审查出口：返修\n结论：需修改", "m1"),
        3,
    );
    desk.act(&lines, &handoff.id, "back", 3).unwrap();
    lines.send_fails.set(true);
    let brief = long_brief();
    assert!(desk
        .start(&lines, "s1", None, "t", None, &brief, false, 4)
        .is_err());
    let request = lines.requests.borrow().last().unwrap().clone();
    desk.observe(
        &json!({"type":"sent","requestId":request,"ok":true,"promptId":"p5"}),
        5,
    );
    let kept = desk.lock().get(&handoff.id).cloned().unwrap();
    assert_eq!(kept.last_asked().unwrap().asked_id.as_deref(), Some("p5"));
    desk.observe(
        &answered(ATTACHED, Some("p5"), "审查出口：返修\n结论：需修改", "m5"),
        6,
    );
    assert_eq!(phase(&desk, &handoff.id), Phase::Replied);
}

/// #579, #647 (owner, 2026-12-22): with no id known, a prompt the page shows
/// only as an attachment says nothing of whose it is, long words or short.
#[test]
fn words_with_no_prompt_known_never_count_an_attachment() {
    for brief in [long_brief().as_str(), "改动如下"] {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let handoff = opened_with(&desk, &lines, brief, None);
        for (at, id) in [(3, Some("p1")), (4, None)] {
            desk.observe(
                &answered(ATTACHED, id, "审查出口：通过\n结论：通过", "m1"),
                at,
            );
            assert_eq!(phase(&desk, &handoff.id), Phase::Delivered);
        }
        // Nor any other prompt of the person's.
        desk.observe(&answered("粘贴的文本 讲讲这个", None, "我的回答", "m8"), 5);
        assert_eq!(phase(&desk, &handoff.id), Phase::Delivered);
        // The very words, drawn as sent, are still its own.
        desk.observe(
            &answered(brief, None, "审查出口：返修\n结论：需修改", "m2"),
            6,
        );
        assert_eq!(phase(&desk, &handoff.id), Phase::Replied);
    }
}

/// #647: a later round not known to have gone in takes no older answer whose
/// prompt is an attachment; once its prompt is known, that one's alone.
#[test]
fn a_round_not_confirmed_takes_no_older_attachment() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, "改动如下", Some("p1"));
    desk.observe(
        &answered("改动如下", Some("p1"), "审查出口：返修\n结论：需修改", "m1"),
        3,
    );
    desk.act(&lines, &handoff.id, "back", 3).unwrap();
    lines.send_fails.set(true);
    assert!(desk
        .start(&lines, "s1", None, "t", None, &long_brief(), false, 4)
        .is_err());
    let rounds = || {
        let book = desk.lock();
        let kept = book.get(&handoff.id).unwrap();
        kept.steps
            .iter()
            .filter(|s| s.kind == StepKind::Reply)
            .count()
    };
    desk.observe(
        &answered(ATTACHED, Some("p0"), "审查出口：通过\n结论：通过", "m0"),
        5,
    );
    assert_eq!(rounds(), 1, "an older answer is not this round's");
    let request = lines.requests.borrow().last().unwrap().clone();
    desk.observe(
        &json!({"type":"sent","requestId":request,"ok":true,"promptId":"p2"}),
        6,
    );
    desk.observe(
        &answered(ATTACHED, Some("p2"), "审查出口：返修\n结论：需修改", "m2"),
        7,
    );
    assert_eq!(rounds(), 2, "its own is, by its prompt");
}

/// The owner's 「#348 解冲突定向复核」 (`h1a1f38f8b6200`), replayed: a long
/// first brief went in with no id known, ChatGPT answered in 9 minutes, the
/// round trip stopped at 30. Read again, an answer whose prompt shows only
/// as an attachment is left to the owner since #579: it stays stopped.
#[test]
fn the_owners_stuck_review_is_left_to_the_owner_when_no_prompt_is_known() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, &long_brief(), None);
    desk.observe(
        &json!({"type":"turn","phase":"start","conversation":"c-new","prompt":ATTACHED}),
        3,
    );
    let answer = json!({"type":"turn","phase":"complete","conversation":"c-new",
        "reply":"1. 解冲突成立\n审查出口：通过\n结论：通过",
        "messageId":"1eec6d53","prompt":ATTACHED,"promptId":"6482f36e"});
    // Answered in 9 minutes: said so then, not as no answer at 30 (#773
    // review P2-01), and told once however often it is read.
    let at = 9 * 60_000;
    assert!(desk.observe(&answer, at));
    assert!(desk.tell(&lines, at + 1));
    assert!(!desk.observe(&answer, at + 2));
    assert!(!desk.tell(&lines, at + 3));
    assert!(!desk.late(at + book::REPLY_WAIT_MS + 1));
    let kept = desk.lock().get(&handoff.id).cloned().unwrap();
    assert!(kept.last_reply().is_none(), "not taken as its answer");
    assert!(!kept.auto && kept.live(), "stopped, open for the owner");
    assert!(kept.halt.unwrap().starts_with(&prompt_unread()));
    let told = sent_as(&lines, "reply");
    assert_eq!(told.len(), 1);
    assert!(
        told[0].1.contains("请常浩打开") && !told[0].1.contains("没回信"),
        "{}",
        told[0].1
    );
}

/// #773 review P3-01: sent with an id, answered with none.
#[test]
fn an_attachment_with_no_id_is_not_an_answer_to_words_with_one() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened_with(&desk, &lines, &long_brief(), Some("p1"));
    desk.observe(
        &answered(ATTACHED, None, "审查出口：通过\n结论：通过", "m1"),
        3,
    );
    let kept = desk.lock().get(&handoff.id).cloned().unwrap();
    assert_eq!((kept.phase, kept.auto), (Phase::Delivered, false));
}

/// An attachment of the person's own stops nothing: another id says so, or
/// words too short for ChatGPT to make one of.
#[test]
fn an_attachment_known_to_be_another_prompt_stops_nothing() {
    for (brief, asked, id) in [
        (long_brief(), Some("p1"), Some("p9")),
        ("改动如下".to_owned(), None, Some("p9")),
    ] {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let handoff = opened_with(&desk, &lines, &brief, asked);
        assert!(!desk.observe(&answered(ATTACHED, id, "自己的回答", "m1"), 3));
        assert!(desk.lock().get(&handoff.id).unwrap().auto);
    }
}

/// #544: the words are held to only when the page names no prompt
/// (`desk_belongs`). Whether a finished turn came with ChatGPT's id is
/// written down, never the id, so a few days of lines show whether that
/// fallback is ever used.
#[test]
fn whether_a_finished_turn_named_its_prompt_is_logged_but_not_the_id() {
    let (temp, desk) = desk_of(5);
    let lines = Fake::default();
    opened_with(&desk, &lines, "简短送审", Some("p1"));
    desk.observe(
        &json!({"type":"turn","phase":"start","conversation":"c-new","promptId":"p1"}),
        3,
    );
    desk.observe(&answered("别的话", None, "随便聊聊", "m0"), 4);
    desk.observe(
        &answered("简短送审", Some("p1"), "审查出口：返修\n结论：需修改", "m1"),
        5,
    );
    let log = std::fs::read_to_string(turns_path(&temp.path().join("data"))).unwrap();
    assert!(!log.contains("\"p1\""), "the id itself is not kept: {log}");
    let known: Vec<(String, Value)> = log
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .map(|l| {
            (
                l["phase"].as_str().unwrap().to_owned(),
                l["promptIdKnown"].clone(),
            )
        })
        .collect();
    assert_eq!(
        known,
        [
            ("start".to_owned(), Value::Null),
            ("complete".to_owned(), Value::Bool(false)),
            ("complete".to_owned(), Value::Bool(true)),
        ]
    );
}
