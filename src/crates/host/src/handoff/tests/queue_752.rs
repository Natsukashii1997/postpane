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
