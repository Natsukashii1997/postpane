//! #669 (2026-12-11, handoff h1a2655f290108): ChatGPT paused over its review,
//! its stop button gone for a moment, and the 379 characters there were taken
//! as the answer. Asked to mend its last lines, it broke off what it was
//! writing (two P1s) and said 「P0 0，P1 0」. An answer with no last lines is
//! read in a page loaded again before anything is asked for it.
use super::*;

const HALF: &str = "受审版本已核实。本轮按五个风险方向审查。";
const WHOLE: &str =
    "受审版本已核实。本轮按五个风险方向审查。\n1. 会打断请求\n审查出口：返修\n结论：需修改";
const S: i64 = 1000;

fn answered(reply: &str, message: &str) -> Value {
    json!({"type":"turn","phase":"complete","conversation":"c-new","reply":reply,
        "messageId":message,"prompt":asked(),"tab":1})
}
fn read(outcome: &str) -> Value {
    json!({"type":"reread","conversation":"c-new","outcome":outcome,"anew":true,"reloaded":true})
}
fn kept(desk: &Desk) -> Handoff {
    desk.lock().list.last().cloned().unwrap()
}
fn formats(lines: &Fake) -> usize {
    let requests = lines.requests.borrow();
    requests.iter().filter(|r| r.contains("~format")).count()
}
/// A review whose answer came at 3 s with no last lines, and its page asked
/// for at 18 s.
fn taken(desk: &Desk, lines: &Fake) -> Handoff {
    lines.reads_anew.set(true);
    let handoff = opened(desk, lines);
    assert!(desk.observe(&answered(HALF, "m1"), 3 * S));
    desk.drive(lines, 3 * S);
    desk.drive(lines, 17 * S);
    assert!(sent_as(lines, "anew").is_empty(), "a moment first");
    desk.drive(lines, 18 * S);
    desk.drive(lines, 19 * S);
    assert_eq!(sent_as(lines, "anew").len(), 1, "once");
    assert_eq!(formats(lines), 0, "nothing is asked of ChatGPT meanwhile");
    handoff
}

#[test]
fn a_half_chatgpt_is_at_still_is_no_answer_and_is_waited_on() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    taken(&desk, &lines);
    assert!(desk.observe(&read("streaming"), 20 * S));
    let after = kept(&desk);
    assert_eq!(after.phase, Phase::Working);
    assert!(after.auto);
    assert_eq!(after.counted(), 0, "no review yet");
    let note = after.steps.last().unwrap().text.clone().unwrap_or_default();
    assert!(note.contains(&HALF.chars().count().to_string()), "{note}");
    desk.drive(&lines, 200 * S);
    assert_eq!(formats(&lines), 0);
    // Written to its end: the same message, whole, and one review.
    assert!(desk.observe(&answered(WHOLE, "m1"), 300 * S));
    desk.drive(&lines, 301 * S);
    assert_eq!(formats(&lines), 0);
    let after = kept(&desk);
    assert_eq!((after.counted(), after.phase), (1, Phase::Returned));
    assert!(last_reply_to_claude(&lines).contains("会打断请求"));
}

#[test]
fn one_chatgpt_broke_off_ends_the_wait_saying_so_and_a_retry_still_counts() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    taken(&desk, &lines);
    assert!(desk.observe(&read("failed"), 20 * S));
    assert_eq!(kept(&desk).counted(), 0);
    assert!(desk.late(21 * S), "at once, not in half an hour");
    let after = kept(&desk);
    assert!(!after.auto);
    let halt = after.halt.clone().unwrap_or_default();
    assert!(
        halt.contains("出错停下") || halt.contains("ran into an error"),
        "{halt}"
    );
    assert!(desk.tell(&lines, 22 * S));
    let told = last_reply_to_claude(&lines);
    assert!(told.contains("没写完") && told.contains("重试"), "{told}");
    // Nothing more is read for it by itself.
    let reads = sent_as(&lines, "reread").len();
    desk.reread(&lines, 400 * S);
    assert_eq!(sent_as(&lines, "reread").len(), reads);
    // The person pressed Retry: another message, taken as any late answer.
    assert!(desk.observe(&answered(WHOLE, "m2"), 500 * S));
    desk.drive(&lines, 501 * S);
    assert!(last_reply_to_claude(&lines).contains("会打断请求"));
}

#[test]
fn one_whole_as_it_stands_is_mended() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    taken(&desk, &lines);
    // Told again by the page, the very same, then that it was.
    assert!(!desk.observe(&answered(HALF, "m1"), 20 * S));
    desk.observe(&read("told"), 20 * S);
    desk.drive(&lines, 21 * S);
    assert_eq!(formats(&lines), 1);
    assert_eq!(kept(&desk).counted(), 1);
}

#[test]
fn one_that_cannot_be_read_anew_is_mended_after_three_tries() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    taken(&desk, &lines);
    let mut now = 18 * S;
    for tries in 2..=3 {
        desk.observe(&read("stale"), now + S);
        now += 120 * S;
        desk.drive(&lines, now);
        assert_eq!(sent_as(&lines, "anew").len(), tries);
        assert_eq!(formats(&lines), 0);
    }
    desk.drive(&lines, now + 120 * S);
    assert_eq!(formats(&lines), 1);
}

#[test]
fn a_half_in_after_the_round_trip_stopped_is_not_handed_back() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    lines.reads_anew.set(true);
    opened(&desk, &lines);
    let late = 5 + book::REPLY_WAIT_MS;
    assert!(desk.late(late));
    assert!(desk.observe(&answered(HALF, "m1"), late + S));
    desk.drive(&lines, late + S);
    desk.drive(&lines, late + 16 * S);
    assert_eq!(sent_as(&lines, "anew").len(), 1);
    assert!(sent_as(&lines, "reply").is_empty());
    assert!(desk.observe(&read("streaming"), late + 17 * S));
    assert!(desk.observe(&answered(WHOLE, "m1"), late + 99 * S));
    desk.drive(&lines, late + 100 * S);
    assert!(last_reply_to_claude(&lines).contains("会打断请求"));
}

// Review PP670-P1-04: with the round trip paused, the broken-off answer was
// taken back and nobody was told.
#[test]
fn one_broken_off_while_the_person_paused_is_told_of_once() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    lines.reads_anew.set(true);
    let handoff = opened(&desk, &lines);
    assert!(desk.act(&lines, &handoff.id, "pause", 3 * S).is_ok());
    assert!(desk.observe(&answered(HALF, "m1"), 4 * S));
    desk.drive(&lines, 4 * S);
    desk.drive(&lines, 19 * S);
    assert_eq!(sent_as(&lines, "anew").len(), 1);
    assert!(desk.observe(&read("failed"), 20 * S));
    assert!(desk.tell(&lines, 21 * S));
    let told = last_reply_to_claude(&lines);
    assert!(told.contains("没写完") && told.contains("重试"), "{told}");
    assert!(!told.contains(HALF), "the half is not handed back: {told}");
    assert!(!desk.observe(&read("failed"), 22 * S));
    assert!(!desk.tell(&lines, 23 * S), "once");
    let after = kept(&desk);
    assert!(!after.auto && after.paused_by_person(), "still paused");
    assert_eq!(after.counted(), 0);
}

// Review PP670-P2-02: told with no message id, another answer of the same
// length is not taken for the one checked before.
#[test]
fn answers_without_an_id_are_checked_each_by_itself() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    lines.reads_anew.set(true);
    opened(&desk, &lines);
    let no_id = |reply: &str| {
        let mut turn = answered(reply, "");
        turn["messageId"] = Value::Null;
        turn
    };
    assert!(desk.observe(&no_id(HALF), 3 * S));
    desk.drive(&lines, 3 * S);
    desk.drive(&lines, 18 * S);
    desk.observe(&read("told"), 19 * S);
    desk.drive(&lines, 20 * S);
    assert_eq!(formats(&lines), 1);
    assert!(desk.observe(&no_id("审查出口：返修\n结论：需修改"), 21 * S));
    desk.drive(&lines, 22 * S);
    let id = kept(&desk).id;
    let ask = desk.start(&lines, "s1", None, "修登录", None, "第二轮", false, 23 * S);
    assert!(ask.is_ok(), "{ask:?}");
    let same: String = HALF.chars().rev().collect();
    assert!(desk.observe(&no_id(&same), 24 * S));
    desk.drive(&lines, 25 * S);
    assert_eq!(formats(&lines), 1, "checked first");
    desk.drive(&lines, 40 * S);
    assert_eq!(sent_as(&lines, "anew").len(), 2, "{id}");
}

#[test]
fn recovery_734_renew_same_prompt_even_if_the_intermediate_list_was_missed() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    lines.reads_anew.set(true);
    let handoff = opened(&desk, &lines);
    assert!(desk.lock().asked_as(&handoff.id, Some("p1")));
    let snapshot = |at| {
        desk.projection_told(&lines, at);
        lines.told_ended.borrow().last().unwrap().clone()
    };
    let before = snapshot(2 * S);
    assert!(!before.awaiting.is_empty());
    let mut msg = answered(HALF, "m1");
    msg["promptId"] = json!("p1");
    assert!(desk.observe(&msg, 3 * S));
    desk.drive(&lines, 3 * S);
    desk.drive(&lines, 18 * S);
    assert!(desk.observe(&read("streaming"), 20 * S));
    let after = snapshot(21 * S);
    assert_eq!(before.awaiting, after.awaiting);
    assert_ne!(
        before, after,
        "the page dropped its wait on provisional completion"
    );
    assert_eq!(after, snapshot(22 * S));
}
