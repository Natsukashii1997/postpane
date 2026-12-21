use super::*;
use std::time::Duration;

fn caller() -> Value {
    json!({"client":"codex","sessionId":"t1","turnId":"original"})
}
fn start(d: &Desk, lines: &Fake) -> String {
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
    handoff.id
}
fn poll(d: &Desk, args: &Value) -> Value {
    let mut p = args.clone();
    p["caller"] = caller();
    assert!(compat::reserved(&p));
    compat::local(d, &p).unwrap()
}

#[test]
fn old_catalog_and_live_discovery_share_one_original_turn_and_explicit_receipt() {
    let (_tmp, d) = desk();
    let lines = Fake::default();
    let id = start(&d, &lines);
    let args = d.receive_args(&id, &caller()).unwrap();
    let packet = compat::packet(&args);
    assert_eq!(poll(&d, &packet)["status"], "waiting");
    let dynamic = json!({"name":"relay_receive","arguments":args,"caller":caller()});
    assert_eq!(compat::hosted(&d, &dynamic).unwrap()["status"], "waiting");
    let text = "第一行\n正文未截断。\n审查出口：通过\n结论：通过";
    assert!(d.observe(&turn("complete", text), 3));
    let key = d.lock().get(&id).unwrap().prompt_for(StepKind::Back);
    std::thread::scope(|s| {
        let send = s.spawn(|| d.offer_reply("t1", "original", &key, text, Duration::from_secs(2)));
        let mut offer = Value::Null;
        for _ in 0..40 {
            offer = poll(&d, &packet);
            if offer["status"] == "offered" {
                break;
            }
        }
        assert_eq!(offer["status"], "offered");
        assert_eq!(offer["delivery"], key);
        assert!(offer.get("reply").is_none());
        let claim = &offer["claim"];
        for (k, v) in [
            ("sessionId", "t2"),
            ("turnId", "later"),
            ("client", "claude"),
        ] {
            let mut foreign = claim.clone();
            foreign["caller"] = caller();
            foreign["caller"][k] = json!(v);
            assert_eq!(compat::local(&d, &foreign).unwrap()["status"], "closed");
        }
        std::thread::sleep(Duration::from_millis(2100));
        let receipt = poll(&d, claim);
        assert_eq!(receipt["status"], "received");
        assert_eq!(receipt["reply"], text);
        assert_eq!(poll(&d, claim)["status"], "closed");
        assert!(!send.is_finished());
        std::thread::sleep(Duration::from_millis(2100));
        let guessed = compat::packet(&json!({"handoffId":id,"ask":1,"ack":key}));
        assert_eq!(poll(&d, &guessed)["status"], "closed");
        let ack = &receipt["confirm"];
        let mut wrong = ack.clone();
        wrong["caller"] = caller();
        wrong["caller"]["turnId"] = json!("another");
        assert_eq!(compat::local(&d, &wrong).unwrap()["status"], "closed");
        assert_eq!(poll(&d, ack)["status"], "acknowledged");
        assert_eq!(send.join().unwrap(), Some(true));
        assert_eq!(poll(&d, ack)["status"], "closed");
    });
}

#[test]
fn discovery_keeps_other_tools_and_never_accepts_nested_authority() {
    let tools = compat::list(json!({"tools":[{"name":"keep_me"}]}));
    let tools = compat::list(tools);
    assert_eq!(tools["tools"].as_array().unwrap().len(), 2);
    assert_eq!(tools["tools"][0]["name"], "keep_me");
    let r = &tools["tools"][1];
    assert_eq!(r["name"], "relay_receive");
    assert_eq!(r["readOnly"], false);
    assert_eq!(r["inputSchema"]["additionalProperties"], false);
    let (_tmp, d) = desk();
    let id = start(&d, &Fake::default());
    let mut args = d.receive_args(&id, &caller()).unwrap();
    args["caller"] = caller();
    assert!(compat::hosted(&d, &json!({"name":"relay_receive","arguments":args})).is_err());
    args.as_object_mut().unwrap().remove("caller");
    args["ask"] = json!(2);
    assert_eq!(
        compat::hosted(
            &d,
            &json!({"name":"relay_receive","arguments":args,"caller":caller()})
        )
        .unwrap()["status"],
        "closed"
    );
}

#[test]
fn reserved_packets_cannot_degrade_to_reviews_or_shadow_normal_titles() {
    let (_tmp, d) = desk();
    let packet = compat::packet(&json!({"handoffId":"h1","ask":1}));
    let p = packet["title"].as_str().unwrap();
    assert!(!compat::reserved(&json!({"title":"正常工程审查"})));
    let lines = Fake::default();
    for (risk, brief) in [(Some("L0"), "one"), (None, " ")] {
        let rule = Rule {
            risk: risk.map(str::to_owned),
            ..Default::default()
        };
        assert!(d
            .start_ruled(&lines, "t1", None, p, None, brief, false, &rule, 1)
            .is_err());
    }
    for (key, val) in [
        ("brief", "not blank"),
        ("risk", "L3"),
        ("launch", "L1"),
        ("title", "postpane:relay_receive:bad"),
    ] {
        let mut bad = packet.clone();
        bad[key] = json!(val);
        assert!(compat::reserved(&bad));
        assert!(compat::local(&d, &bad).is_err());
    }
    assert!(lines.sent.borrow().is_empty());
}

#[test]
fn cancelled_wait_or_offer_never_claims_the_answer() {
    let (_tmp, d) = desk();
    let id = start(&d, &Fake::default());
    let packet = compat::packet(&d.receive_args(&id, &caller()).unwrap());
    let text = "完成\n审查出口：通过\n结论：通过";
    assert!(d.observe(&turn("complete", text), 3));
    let key = d.lock().get(&id).unwrap().prompt_for(StepKind::Back);
    assert_eq!(poll(&d, &packet)["status"], "waiting");
    assert_eq!(
        d.offer_reply("t1", "original", &key, text, Duration::from_secs(2)),
        None
    );
}

#[test]
fn a_slow_receiver_does_not_reserve_other_handoffs_or_allow_two_workers() {
    let jobs = background::Jobs::default();
    let active = jobs.reserve("one").unwrap();
    std::thread::scope(|scope| {
        let (finish, wait) = std::sync::mpsc::channel();
        let worker = scope.spawn(move || {
            let mut active = active;
            wait.recv_timeout(Duration::from_secs(3)).unwrap();
            assert!(active.finish());
        });
        assert!(jobs.reserve("one").is_none());
        assert!(jobs.reserve("two").is_some());
        finish.send(()).unwrap();
        worker.join().unwrap();
    });
    let mut next = jobs.reserve("one").unwrap();
    assert!(!next.finish());
}

#[test]
fn abandoned_legacy_claim_is_uncertain_even_with_a_native_ack() {
    let (_tmp, d) = desk();
    let id = start(&d, &Fake::default());
    let args = d.receive_args(&id, &caller()).unwrap();
    let packet = compat::packet(&args);
    let text = "完整回信\n审查出口：通过\n结论：通过";
    assert!(d.observe(&turn("complete", text), 3));
    let key = d.lock().get(&id).unwrap().prompt_for(StepKind::Back);
    assert_eq!(poll(&d, &packet)["status"], "waiting");
    std::thread::scope(|s| {
        let send = s.spawn(|| d.offer_reply("t1", "original", &key, text, Duration::from_secs(2)));
        let mut offer = poll(&d, &packet);
        for _ in 0..8 {
            if offer["status"] != "waiting" {
                break;
            }
            offer = poll(&d, &packet);
        }
        let receipt = poll(&d, &offer["claim"]);
        assert_eq!(receipt["reply"], text);
        let mut forged = args.clone();
        forged["caller"] = caller();
        forged["ack"] = json!(key);
        assert_eq!(d.receive(&forged, Duration::ZERO)["status"], "closed");
        assert_eq!(send.join().unwrap(), Some(false));
        assert_eq!(poll(&d, &receipt["confirm"])["status"], "closed");
        assert_eq!(poll(&d, &offer["claim"])["status"], "closed");
    });
}

#[test]
fn opening_754_fifth_page_check_at_91s_keeps_original_receiver() {
    use agent_hud_runtime::chatgpt::OPEN_TIME;
    let (_tmp, d) = desk();
    let opened_at = 91_000;
    let lines = Fake {
        open_fails: Duration::from_millis(opened_at) >= OPEN_TIME,
        ..Default::default()
    };
    let rule = Rule {
        doer: Some(CODEX.into()),
        origin: Some("original".into()),
        ..Default::default()
    };
    let Started::Opening { handoff, .. } = d
        .start_ruled(&lines, "t1", None, "review", None, "one", false, &rule, 1)
        .unwrap()
    else {
        panic!()
    };
    let id = &handoff.id;
    let args = d.receive_args(id, &caller()).unwrap();
    let mut receive = args.clone();
    receive["caller"] = caller();
    assert_eq!(d.receive(&receive, Duration::ZERO)["status"], "waiting");
    assert!(!d.lock().expire(opened_at as i64, "超时"));
    d.open(&lines, id, "one", None, || 1 + opened_at as i64)
        .unwrap();
    assert_eq!(d.receive_args(id, &caller()), Some(args));
    assert_eq!(d.receive(&receive, Duration::ZERO)["status"], "waiting");
    assert!(d.observe(&turn("complete", "verified reply"), opened_at as i64 + 2));
    assert_eq!(d.receive(&receive, Duration::ZERO)["status"], "waiting");
    assert!(OPEN_TIME.as_millis() < book::OPEN_TIMEOUT_MS as u128);
}
