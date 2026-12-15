//! #542: the extension is told which conversations and handoffs ended, to
//! close their tabs; the snapshot that ends a handoff (24 hours idle) tells
//! it at once (review P2-03), and a failed one is told once ended, though it
//! never had a conversation (review P1-01).
use super::*;
use crate::handoff::book::IDLE_END_MS;

/// What the extension was last told ended: conversations and handoffs.
fn last(lines: &Fake) -> (Vec<String>, Vec<String>) {
    let ended = lines
        .told_ended
        .borrow()
        .last()
        .cloned()
        .unwrap_or_default();
    (ended.conversations, ended.handoffs)
}

#[test]
fn the_snapshot_that_ends_an_idle_handoff_tells_its_tab_to_close() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    {
        let mut book = desk.lock();
        let kept = book.list.iter_mut().find(|h| h.id == handoff.id).unwrap();
        kept.phase = Phase::Replied;
        kept.phase_at = 2;
        kept.updated_at = 2;
    }
    desk.projection_told(&lines, 3);
    assert_eq!(last(&lines), (vec![], vec![]), "open still");
    // Not told first by anything else that ends idle ones.
    desk.projection_told(&lines, 3 + IDLE_END_MS);
    assert_eq!(last(&lines), (vec!["c-new".into()], vec![handoff.id]));
}

#[test]
fn a_failed_handoff_ended_by_the_person_tells_its_tab_to_close() {
    let (_temp, desk) = desk();
    let lines = Fake {
        open_fails: true,
        ..Fake::default()
    };
    let Started::Opening { handoff, project } = desk
        .start(
            &lines,
            "s1",
            Some("/w"),
            "修登录",
            None,
            "改动如下",
            false,
            1,
        )
        .unwrap()
    else {
        panic!("a first brief opens a conversation");
    };
    assert!(desk
        .open(&lines, &handoff.id, "改动如下", project.as_deref(), || 2)
        .is_err());
    desk.projection_told(&lines, 3);
    assert_eq!(last(&lines), (vec![], vec![]), "failed: kept to look at");
    assert!(desk.lock().end(&handoff.id, 4));
    desk.projection_told(&lines, 5);
    assert_eq!(last(&lines), (vec![], vec![handoff.id]), "no conversation");
}

#[test]
fn recovery_734_check_only_the_confirmed_prompt_while_still_waiting() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    let waiting = |now| {
        desk.projection_told(&lines, now);
        lines.told_ended.borrow().last().unwrap().awaiting.clone()
    };
    assert!(waiting(3).is_empty());
    assert!(desk.lock().asked_as(&handoff.id, Some("p1")));
    assert_eq!(waiting(4), [("c-new".to_owned(), "p1".to_owned())]);
    assert!(desk.lock().replied("c-new", "ok", Some("m1"), 5));
    assert!(waiting(6).is_empty());
    assert!(desk.lock().asked(&handoff.id, None, "more", 7));
    assert!(waiting(8).is_empty());
    assert!(desk.lock().asked_as(&handoff.id, Some("p2")));
    assert_eq!(waiting(9), [("c-new".to_owned(), "p2".to_owned())]);
    assert!(desk.lock().stop(&handoff.id, "pause", false, 10));
    assert!(waiting(11).is_empty());
    assert!(desk.lock().end(&handoff.id, 12));
    assert!(waiting(13).is_empty());
}
