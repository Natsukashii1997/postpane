//! The transport can fall back inside the first attempt.
use super::*;

fn review(d: &Desk, lines: &Fake) -> String {
    let rule = Rule {
        doer: Some(CODEX.into()),
        origin: Some("original".into()),
        ..Default::default()
    };
    let Started::Opening { handoff, .. } = d
        .start_ruled(lines, "t1", None, "review", None, "one", false, &rule, 1)
        .unwrap()
    else {
        panic!()
    };
    d.open(lines, &handoff.id, "one", None, || 2).unwrap();
    assert!(d.observe(
        &turn("complete", "1. 修改\n审查出口：返修\n结论：需修改"),
        3
    ));
    handoff.id
}

#[test]
fn internal_fallback_expires_once_without_redelivery() {
    let (_temp, d) = desk();
    let lines = Fake::default();
    let id = review(&d, &lines);
    assert!(d.drive(&lines, 5));
    let (prompt, state) = last_back(&d, 6);
    assert_eq!(state, "waiting");
    let deadline = 5 + book::QUEUE_WAIT_MS;
    assert!(d.projection(deadline)[0]["halt"].is_null());
    assert_eq!(
        d.projection(deadline + 1)[0]["halt"],
        by_doer(&no_wake(), Some(CODEX))
    );
    left_by(&lines, &prompt, "started", None);
    assert!(d.track(&lines, deadline + 2));
    assert!(!d.lock().get(&id).unwrap().auto);
    assert!(!d.drive(&lines, deadline + 3));
    assert_eq!(sent_as(&lines, "codex").len(), 1);
}

#[test]
fn receipt_time_survives_restart_and_does_not_move_the_turn_matching_floor() {
    let (temp, d) = desk();
    let lines = Fake::default();
    let id = review(&d, &lines);
    lines.formal_result.set(Some(Posted::Queued(501)));
    assert!(d.drive(&lines, 5));
    let (prompt, _) = last_back(&d, 6);
    let book = d.lock();
    let h = book.get(&id).unwrap();
    assert_eq!(
        h.steps
            .iter()
            .find(|s| s.prompt.as_ref() == Some(&prompt))
            .unwrap()
            .at,
        5
    );
    assert_eq!(h.queued_at, Some(501));
    drop(book);
    let restarted = Desk::new(Some(temp.path().join("data")));
    let deadline = 501 + book::QUEUE_WAIT_MS;
    assert!(restarted.projection(deadline)[0]["halt"].is_null());
    left_by(&lines, &prompt, "started", None);
    assert!(restarted.track(&lines, deadline + 1));
    assert!(restarted.projection(deadline + 1)[0]["halt"].is_null());
    assert_eq!(restarted.lock().get(&id).unwrap().queued_at, None);
}

#[test]
fn forced_fallback_with_a_receipt_already_taken_must_not_arm_a_timer() {
    for state in [Delivery::Taken, Delivery::Started] {
        let (_temp, d) = desk();
        let lines = Fake::default();
        let id = review(&d, &lines);
        lines.reply_fails.set(2);
        lines.formal_result.set(Some(Posted::Confirmed(state)));
        assert!(d.drive(&lines, 5));
        assert_eq!(d.lock().get(&id).unwrap().queued_at, None);
        assert!(d.projection(book::QUEUE_WAIT_MS + 6)[0]["halt"].is_null());
    }
}

#[test]
fn manual_return_uses_the_actual_queue_receipt_and_cannot_repeat_it() {
    let (_temp, d) = desk();
    let lines = Fake::default();
    let id = review(&d, &lines);
    let h = d.lock().get(&id).unwrap().clone();
    lines.formal_result.set(Some(Posted::Queued(201)));
    let post = |at| {
        d.hand_back(&lines, &h, StepKind::Back, "full", false, true, at)
            .unwrap()
    };
    assert!(post(10));
    assert!(!post(300));
    assert_eq!(d.lock().get(&id).unwrap().queued_at, Some(201));
    assert_eq!(sent_as(&lines, "codex").len(), 1);
}

#[test]
fn a_new_letter_does_not_inherit_a_timer_or_lose_its_own_to_a_late_receipt() {
    let (_temp, d) = desk();
    let lines = Fake::default();
    let id = review(&d, &lines);
    let mut b = d.lock();
    assert!(b.returned(&id, StepKind::Back, "first", "first", true, 10));
    assert!(b.queued(&id, 20));
    let now = 20 + book::QUEUE_WAIT_MS - 1;
    assert!(b.returned(&id, StepKind::Again, "second", "second", true, now));
    assert_eq!(b.get(&id).unwrap().queued_at, None);
    assert!(b.queued(&id, now));
    assert!(b.delivery(&id, "first", Delivery::Started, now + 2));
    assert_eq!(b.get(&id).unwrap().queued_at, Some(now));
}
