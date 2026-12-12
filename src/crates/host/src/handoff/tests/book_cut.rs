//! What `answers/book_cut.rs` does with an answer told again under its
//! message id (#669), recorded before #673 changed how it tells one: the
//! same id longer, not gone back yet, sets the first right and counts once;
//! the same id no longer, or gone back already, changes nothing; another id
//! is not the same answer.
use super::*;

const HALF: &str = "## 审查结论（初步）\n1. 首次读取失败会污染已读记录";
const WHOLE: &str = "## 审查结论（初步）\n1. 首次读取失败会污染已读记录\n其余没有问题\n审查出口：返修\n结论：需修改";

fn answered(reply: &str, message: &str) -> Value {
    json!({"type":"turn","phase":"complete","conversation":"c-new","reply":reply,
        "messageId":message,"prompt":"x","promptId":"p1","tab":1})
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
/// A review asked as prompt p1, its first half taken at 3 as answer m1.
fn half_taken(desk: &Desk, lines: &Fake) {
    *lines.asked_as.borrow_mut() = Some("p1".into());
    let handoff = opened(desk, lines);
    desk.lock().asked_as(&handoff.id, Some("p1"));
    assert!(desk.observe(&answered(HALF, "m1"), 3));
}

#[test]
fn the_same_id_longer_sets_it_right_once_and_not_after_it_went_back() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    half_taken(&desk, &lines);
    assert!(
        !desk.observe(&answered(HALF, "m1"), 4),
        "book_cut keeps the first: no longer"
    );
    assert!(desk.observe(&answered(WHOLE, "m1"), 5));
    let after = kept(&desk);
    assert_eq!((after.counted(), replies(&after)), (1, 1));
    assert_eq!(after.last_reply().unwrap().text.as_deref(), Some(WHOLE));
    desk.drive(&lines, 6);
    assert_eq!(sent_as(&lines, "reply").len(), 1);
    let longer = format!("{WHOLE}\n（又写了一句）");
    assert!(
        !desk.observe(&answered(&longer, "m1"), 7),
        "book_cut keeps what went back"
    );
    assert_eq!(
        kept(&desk).last_reply().unwrap().text.as_deref(),
        Some(WHOLE)
    );
}

#[test]
fn another_id_is_not_the_same_answer_set_right() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    half_taken(&desk, &lines);
    assert!(
        !desk.observe(&answered(WHOLE, "m2"), 4),
        "book_cut: another id sets nothing right"
    );
    let after = kept(&desk);
    assert_eq!(replies(&after), 1);
    assert_eq!(after.last_reply().unwrap().text.as_deref(), Some(HALF));
}
