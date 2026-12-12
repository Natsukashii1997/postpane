//! #673 (#670 review PP670-P2-02): ChatGPT's page names no message id for
//! an answer. The same answer told again is not another review, and its
//! first half, told again whole, is set right and still counts once: the
//! answer is known by the prompt it answers and how it begins. One that
//! cannot be told apart is not taken.
use super::*;

const HALF: &str = "## 审查结论（初步）\n1. 首次读取失败会污染已读记录";
const WHOLE: &str = "## 审查结论（初步）\n1. 首次读取失败会污染已读记录\n其余没有问题\n审查出口：返修\n结论：需修改";

/// A finished turn with no message id, answering prompt `prompt_id`.
fn answered(reply: &str, prompt_id: &str) -> Value {
    json!({"type":"turn","phase":"complete","conversation":"c-new","reply":reply,
        "prompt":"x","promptId":prompt_id,"tab":1})
}
fn kept(desk: &Desk) -> Handoff {
    desk.lock().list.last().cloned().unwrap()
}
fn replies(handoff: &Handoff) -> usize {
    handoff
        .steps
        .iter()
        .filter(|s| s.kind == StepKind::Reply)
        .count()
}

/// A review asked as prompt p1, its first half taken at 3 with no id, and
/// the ask to mend its last lines gone as prompt p2 at 4.
fn halved(desk: &Desk, lines: &Fake) -> Handoff {
    *lines.asked_as.borrow_mut() = Some("p1".into());
    let handoff = opened(desk, lines);
    desk.lock().asked_as(&handoff.id, Some("p1"));
    assert!(desk.observe(&answered(HALF, "p1"), 3));
    *lines.asked_as.borrow_mut() = Some("p2".into());
    assert!(desk.drive(lines, 4));
    let handoff = kept(desk);
    assert_eq!(handoff.phase, Phase::Delivered);
    handoff
}

#[test]
fn the_same_answer_longer_with_no_id_sets_the_half_right_and_counts_once() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    assert!(desk.observe(&answered(WHOLE, "p1"), 5));
    let after = kept(&desk);
    assert_eq!(after.counted(), 1, "one review");
    assert_eq!(replies(&after), 1);
    let reply = after.last_reply().unwrap();
    assert_eq!(reply.text.as_deref(), Some(WHOLE));
    assert_eq!(reply.verdict, Some(book::Verdict::Revise));
    desk.drive(&lines, 6);
    let back = sent_as(&lines, "reply");
    assert_eq!(back.len(), 1);
    assert!(back[0].1.contains("其余没有问题"), "{}", back[0].1);
    // Told again, or its half again: nothing more.
    assert!(!desk.observe(&answered(WHOLE, "p1"), 7));
    assert!(!desk.observe(&answered(HALF, "p1"), 8));
    assert_eq!(replies(&kept(&desk)), 1);
}

#[test]
fn the_same_answer_again_with_no_id_is_not_another_review() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p1".into());
    let handoff = opened(&desk, &lines);
    desk.lock().asked_as(&handoff.id, Some("p1"));
    assert!(desk.observe(&answered(WHOLE, "p1"), 3));
    assert!(!desk.observe(&answered(WHOLE, "p1"), 4));
    assert!(!desk.observe(&answered(HALF, "p1"), 5), "its start again");
    desk.drive(&lines, 6);
    assert!(!desk.observe(&answered(WHOLE, "p1"), 7), "gone back");
    let after = kept(&desk);
    assert_eq!((after.counted(), replies(&after)), (1, 1));
    assert_eq!(sent_as(&lines, "reply").len(), 1);
}

#[test]
fn an_answer_to_the_same_prompt_that_begins_otherwise_is_not_taken() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    let other = "## 另一份审查\n审查出口：通过\n结论：通过";
    assert!(!desk.observe(&answered(other, "p1"), 5));
    let after = kept(&desk);
    assert_eq!(replies(&after), 1);
    assert_eq!(after.last_reply().unwrap().text.as_deref(), Some(HALF));
    // Not known to answer the same prompt: not set right either.
    assert!(!desk.observe(
        &json!({"type":"turn","phase":"complete",
        "conversation":"c-new","reply":WHOLE,"prompt":"x","tab":1}),
        6
    ));
    assert_eq!(
        kept(&desk).last_reply().unwrap().text.as_deref(),
        Some(HALF)
    );
}

#[test]
fn an_answer_with_no_prompt_id_that_begins_otherwise_is_not_taken() {
    // #673 review PP673-P2-03: no mending asked, the page names neither id.
    let (_temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p1".into());
    let handoff = opened(&desk, &lines);
    desk.lock().asked_as(&handoff.id, Some("p1"));
    assert!(desk.observe(&answered(WHOLE, "p1"), 3));
    // Its prompt as the page shows the words sent, so only the book's own
    // checks could turn it away.
    let other = json!({"type":"turn","phase":"complete","conversation":"c-new",
        "reply":"## 另一份审查\n审查出口：通过\n结论：通过","prompt":asked(),"tab":1});
    assert!(asked().is_some());
    assert!(!desk.observe(&other, 4));
    let after = kept(&desk);
    assert_eq!((after.counted(), replies(&after)), (1, 1));
    assert_eq!(after.last_reply().unwrap().text.as_deref(), Some(WHOLE));
}
