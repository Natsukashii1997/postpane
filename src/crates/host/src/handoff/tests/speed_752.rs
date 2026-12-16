//! The old tool host processes calls in FIFO order. Exercise the calls
//! in that order, including the gap before the recipient confirms.
use super::*;
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};

fn task(d: &Desk, lines: &Fake, thread: &str) -> (String, Value) {
    let rule = Rule {
        doer: Some(CODEX.into()),
        origin: Some("original".into()),
        ..Default::default()
    };
    let Started::Opening { handoff, .. } = d
        .start_ruled(lines, thread, None, thread, None, "one", false, &rule, 1)
        .unwrap()
    else {
        panic!()
    };
    let id = handoff.id;
    let caller = json!({"client":"codex","sessionId":thread,"turnId":"original"});
    let mut req = d.receive_args(&id, &caller).unwrap();
    req["caller"] = caller;
    (id, req)
}
fn poll(d: &Desk, req: &Value) -> Value {
    let mut args = req.clone();
    let caller = args.as_object_mut().unwrap().remove("caller").unwrap();
    compat::hosted(d, &json!({"caller":caller,"arguments":args})).unwrap()
}

#[test]
fn an_idle_legacy_call_yields_to_another_offer_and_its_ack() {
    let (_temp, d) = desk();
    let lines = Fake::default();
    let (id, req) = task(&d, &lines, "t1");
    d.open(&lines, &id, "one", None, || 2).unwrap();
    let (_, idle) = task(&d, &lines, "t2");
    assert_eq!(
        d.read_letter(&req, Duration::ZERO, true)["status"],
        "waiting"
    );
    let text = "1. 正文\n审查出口：通过\n结论：通过";
    assert!(d.observe(&turn("complete", text), 3));
    let key = d.lock().get(&id).unwrap().prompt_for(StepKind::Back);
    let local = |packet: &Value| {
        let mut packet = packet.clone();
        packet["caller"] = req["caller"].clone();
        compat::local(&d, &packet).unwrap()
    };
    std::thread::scope(|s| {
        let send = s.spawn(|| d.offer_reply("t1", "original", &key, text, Duration::from_secs(2)));
        let offer = poll(&d, &req);
        assert_eq!(offer["status"], "offered");
        let start = Instant::now();
        assert_eq!(poll(&d, &idle)["status"], "waiting");
        let receipt = local(&offer["claim"]);
        assert_eq!(receipt["reply"], text);
        assert_eq!(poll(&d, &idle)["status"], "waiting");
        assert_eq!(local(&receipt["confirm"])["status"], "acknowledged");
        let elapsed = start.elapsed();
        assert_eq!(send.join().unwrap(), Some(true));
        assert!(
            elapsed < Duration::from_millis(900),
            "two idle calls blocked delivery for {elapsed:?}"
        );
    });
}

#[test]
fn blocked_refresh_does_not_block_the_next_original_turn() {
    let (ready, dispatched) = channel();
    let (started, blocked) = channel();
    let (release, go) = channel::<()>();
    let go = Mutex::new(go);
    let hear = crate::handoff::driver::hearing(
        |_| true,
        move || {
            let _ = ready.send(());
        },
        move || {
            let _ = started.send(());
            let _ = go.lock().unwrap().recv_timeout(Duration::from_secs(5));
        },
    );
    let limit = Duration::from_secs(2);
    hear(&Value::Null);
    dispatched.recv_timeout(limit).unwrap();
    blocked.recv_timeout(limit).unwrap();
    hear(&Value::Null);
    let second = dispatched.recv_timeout(limit);
    drop(release);
    assert!(
        second.is_ok(),
        "new dispatch waited for previous sidebar refresh"
    );
}

#[test]
fn a_fast_answer_can_meet_its_first_poll_without_authorizing_another_turn() {
    let (_temp, d) = desk();
    let lines = Fake::default();
    let (id, mut req) = task(&d, &lines, "t1");
    d.open(&lines, &id, "one", None, || 2).unwrap();
    let text = "1. 很快完成\n审查出口：通过\n结论：通过";
    assert!(d.observe(&turn("complete", text), 3));
    let key = d.lock().get(&id).unwrap().prompt_for(StepKind::Back);
    let wait = Duration::from_secs(2);
    std::thread::scope(|s| {
        let (entered, begin) = channel();
        let (sent, done) = channel();
        let (owner, delivery) = (&d, &key);
        s.spawn(move || {
            entered.send(()).unwrap();
            sent.send(owner.offer_reply("t1", "original", delivery, text, wait))
                .unwrap();
        });
        begin.recv_timeout(wait).unwrap();
        let mut wrong = req.clone();
        wrong["caller"]["turnId"] = json!("different");
        assert_eq!(d.receive(&wrong, Duration::ZERO)["status"], "closed");
        assert!(
            done.recv_timeout(Duration::from_millis(80)).is_err(),
            "fell through to the queue immediately"
        );
        let offered = d.receive(&req, wait);
        assert_eq!(offered["delivery"], key);
        req["claim"] = json!(key);
        assert_eq!(d.receive(&req, wait)["reply"], text);
        req.as_object_mut().unwrap().remove("claim");
        req["ack"] = json!(key);
        assert_eq!(d.receive(&req, wait)["status"], "acknowledged");
        assert_eq!(done.recv_timeout(wait).unwrap(), Some(true));
    });
}
