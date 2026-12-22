use super::*;
use std::{rc::Rc, time::Duration};
const FIRST: &str = "1. 短版\n审查出口：通过\n结论：通过";
const WHOLE: &str = "1. 短版\n补全以后仍需修改\n审查出口：返修\n结论：需修改";
fn message(text: &str) -> Value {
    let mut m = turn("complete", text);
    m["messageId"] = json!("answer");
    m
}
fn prepare(desk: &Desk, lines: &Fake) -> String {
    let rule = Rule {
        doer: Some(CODEX.into()),
        origin: Some("original".into()),
        ..Default::default()
    };
    let Started::Opening { handoff, .. } = desk
        .start_ruled(lines, "t1", None, "review", None, "one", false, &rule, 1)
        .unwrap()
    else {
        panic!()
    };
    desk.open(lines, &handoff.id, "one", None, || 2).unwrap();
    assert!(desk.observe(&message(FIRST), 3));
    assert_eq!(
        desk.lock().get(&handoff.id).unwrap().next(),
        Some(Next::Pass)
    );
    handoff.id
}
#[test]
fn revision_748_update_after_offer_invalidates_claim_and_has_a_distinct_stable_id() {
    let (_tmp, d) = desk();
    let lines = Fake::default();
    let id = prepare(&d, &lines);
    let args = json!({"handoffId":id,"ask":1,"caller":{"sessionId":"t1","client":"codex","turnId":"original"}});
    let first = d.lock().get(&id).unwrap().prompt_for(StepKind::Back);
    assert_eq!(d.receive(&args, Duration::ZERO)["status"], "waiting");
    std::thread::scope(|s| {
        let send =
            s.spawn(|| d.offer_reply("t1", "original", &first, FIRST, Duration::from_millis(600)));
        assert_eq!(d.receive(&args, Duration::from_secs(1))["delivery"], first);
        assert!(d.observe(&message(WHOLE), 4));
        let mut claim = args.clone();
        claim["claim"] = json!(first);
        assert!(d.receive(&claim, Duration::ZERO).get("reply").is_none());
        assert_eq!(send.join().unwrap(), None);
    });
    let h = d.lock().get(&id).unwrap().clone();
    let second = h.prompt_for(StepKind::Back);
    assert_ne!(first, second);
    assert_eq!(h.reply_origin("t1", &first), None);
    assert_eq!(h.reply_origin("t1", &second), Some("original"));
    let restarted: Handoff = serde_json::from_value(json!(h)).unwrap();
    assert_eq!(restarted.prompt_for(StepKind::Back), second);
    assert!(d.drive(&lines, 5));
    assert!(!d.drive(&lines, 6));
    assert_eq!(sent_as(&lines, "codex").len(), 1);
    assert!(sent_as(&lines, "codex")[0].1.contains(WHOLE));
    assert_eq!(last_back(&d, 6).0, second);
}
#[test]
fn revision_748_a_previous_return_cannot_close_a_corrected_answer() {
    let (_tmp, d) = desk();
    let d = Rc::new(d);
    let copy = d.clone();
    let once = std::cell::Cell::new(false);
    let lines = Fake {
        on_reply: Some(Box::new(move || {
            if !once.replace(true) {
                assert!(copy.observe(&message(WHOLE), 4));
            }
        })),
        ..Default::default()
    };
    let id = prepare(&d, &lines);
    d.drive(&lines, 5);
    let h = d.lock().get(&id).unwrap().clone();
    assert!(h.live());
    assert_eq!(h.next(), Some(Next::Back));
    assert!(d.drive(&lines, 6));
    assert!(!d.drive(&lines, 7));
    assert_eq!(
        sent_as(&lines, "codex")
            .iter()
            .filter(|(_, body)| body.contains(WHOLE))
            .count(),
        1
    );
    assert_eq!(d.lock().get(&id).unwrap().counted(), 1);
}
#[test]
fn revision_748_failed_attempt_never_queues_superseded_words() {
    let (_tmp, d) = desk();
    let d = Rc::new(d);
    let copy = d.clone();
    let lines = Fake {
        on_reply: Some(Box::new(move || {
            copy.observe(&message(WHOLE), 4);
        })),
        ..Default::default()
    };
    lines.reply_fails.set(1);
    let id = prepare(&d, &lines);
    d.drive(&lines, 5);
    assert!(sent_as(&lines, "codex").is_empty());
    assert!(d.lock().get(&id).unwrap().live());
    assert!(d.drive(&lines, 6));
    assert_eq!(sent_as(&lines, "codex").len(), 1);
    assert!(sent_as(&lines, "codex")[0].1.contains(WHOLE));
}

#[test]
fn revision_748_lost_confirmation_is_never_a_pass_or_a_second_send() {
    for held in [false, true] {
        let (_temp, d) = desk();
        let lines = Fake::default();
        lines.formal_result.set(Some(Posted::Uncertain));
        let id = prepare(&d, &lines);
        if held {
            assert!(d.lock().stop(&id, "paused", false, 4));
            assert!(d.observe(&message(WHOLE), 5));
        }
        assert!(d.drive(&lines, 6));
        assert!(!d.drive(&lines, 7));
        let h = d.lock().get(&id).unwrap().clone();
        assert!(h.live() && !h.auto && h.back_unknown());
        assert_eq!(h.phase, Phase::Replied);
        assert!(h
            .steps
            .iter()
            .all(|s| s.kind != StepKind::Back && s.delivery.is_none()));
        assert!(h
            .steps
            .iter()
            .any(|s| s.kind == StepKind::Fail && s.prompt.is_some()));
        assert!(d.act(&lines, &id, "back", 8).is_err());
        let reloaded: Handoff = serde_json::from_value(json!(h)).unwrap();
        assert!(reloaded.next().is_none() && !reloaded.held_answer() && reloaded.back_unknown());
        assert_eq!(sent_as(&lines, "codex").len(), 1);
        if !held {
            assert!(d.observe(&message(WHOLE), 9));
            d.drive(&lines, 10);
            assert_eq!(sent_as(&lines, "codex").len(), 1);
        }
    }
}

#[test]
fn revision_748_taken_is_not_an_execution_and_a_real_steer_is_distinct() {
    for (state, expected) in [
        (Delivery::Taken, "taken"),
        (Delivery::Started, "started"),
        (Delivery::Waiting, "waiting"),
    ] {
        let (_temp, d) = desk();
        let lines = Fake::default();
        lines.formal_result.set(Some(Posted::Confirmed(state)));
        let id = prepare(&d, &lines);
        assert!(d.drive(&lines, 4));
        assert_eq!(last_back(&d, 5).1, expected);
        let h = d.lock().get(&id).unwrap().clone();
        if state == Delivery::Taken {
            assert!(h
                .steps
                .last()
                .unwrap()
                .text
                .as_deref()
                .unwrap()
                .contains(&l10n::text("领取", "collected")));
        }
        assert_eq!(sent_as(&lines, "codex").len(), 1);
    }
}

#[test]
fn revision_748_held_and_manual_cannot_attach_old_words_to_the_new_id() {
    let (_tmp, d) = desk();
    let lines = Fake::default();
    let id = prepare(&d, &lines);
    let h = d.lock().get(&id).unwrap().clone();
    assert!(d.observe(&message(WHOLE), 4));
    for auto in [false, true] {
        assert!(!matches!(
            d.hand_back(&lines, &h, StepKind::Back, FIRST, auto, !auto, 5),
            Ok(true)
        ));
    }
    assert!(sent_as(&lines, "codex").is_empty());
    assert!(d.drive(&lines, 6));
    assert_eq!(sent_as(&lines, "codex").len(), 1);
}

#[test]
fn revision_748_receipts_prove_different_things() {
    use agent_hud_runtime::delivery::DeliveryState::*;
    for (state, owner, proof) in [
        (
            Steered,
            Some("relay_receive"),
            Posted::Confirmed(Delivery::Taken),
        ),
        (Steered, None, Posted::Confirmed(Delivery::Started)),
        (Queued, None, Posted::Queued(23)),
        (Waiting, None, Posted::Confirmed(Delivery::Waiting)),
        (Uncertain, None, Posted::Uncertain),
        (Uncertain, Some("relay_receive"), Posted::Uncertain),
    ] {
        assert_eq!(codex_out::posted(state, 23, owner, None), Ok(proof));
    }
}
