// The durable attempt must exist before returning a byte to a local listener.
use super::*;
use std::sync::atomic::AtomicBool;

#[derive(Default)]
struct Route {
    changed: AtomicBool,
    steers: AtomicUsize,
    queues: AtomicUsize,
}
impl CodexTransport for Route {
    fn steer_reply(
        &self,
        _: &Path,
        _: &SessionTarget,
        request: &SendRequest,
        _: Duration,
    ) -> Result<Receipt> {
        assert_eq!(request.expected_turn_id.as_deref(), Some("turn-one"));
        self.steers.fetch_add(1, Ordering::SeqCst);
        self.changed.store(true, Ordering::SeqCst);
        Err(Failure::Rejected("turn ended".into()))
    }
    fn deliver(
        &self,
        data: &Path,
        target: &SessionTarget,
        request: &SendRequest,
        timeout: Duration,
    ) -> Result<Receipt> {
        assert_eq!(request.operation, Operation::Enqueue);
        self.queues.fetch_add(1, Ordering::SeqCst);
        let mut receipt = FakeCodex {
            calls: Arc::new(AtomicUsize::default()),
            uncertain: false,
        }
        .deliver(data, target, request, timeout)?;
        receipt.state = DeliveryState::Queued;
        Ok(receipt)
    }
}
impl Route {
    fn open(self: &Arc<Self>, fixture: &Fixture) -> LocalClients {
        LocalClients::with_transport(
            fixture.paths(),
            vec![SessionTarget {
                session_id: THREAD.into(),
                ..target(Provider::Codex)
            }],
            self.clone(),
            Duration::from_secs(1),
        )
        .unwrap()
    }
    fn current(&self) -> bool {
        !self.changed.load(Ordering::SeqCst)
    }
}

fn reply() -> SendRequest {
    SendRequest {
        session_id: THREAD.into(),
        operation: Operation::Enqueue,
        ..request(Provider::Codex)
    }
}

#[test]
fn receive_748_replaced_before_attempt_cannot_claim_or_queue() {
    for origin in [None, Some("turn-one")] {
        let fixture = Fixture::new();
        let route = Arc::new(Route::default());
        let svc = route.open(&fixture);
        let result = svc.offer_current_codex_reply(reply(), origin, || panic!("offered"), || false);
        assert_eq!(route.queues.load(Ordering::SeqCst), 0);
        assert_eq!(route.steers.load(Ordering::SeqCst), 0);
        assert!(matches!(result, Err(Failure::Rejected(_))));
        assert!(svc
            .receipt(Provider::Codex, THREAD, REQUEST)
            .unwrap()
            .is_none());
    }
}

#[test]
fn receive_748_replaced_after_journal_cannot_start_delivery() {
    for origin in [None, Some("turn-one")] {
        let fixture = Fixture::new();
        let route = Arc::new(Route::default());
        let svc = route.open(&fixture);
        let pending = || {
            route
                .open(&fixture)
                .receipt(Provider::Codex, THREAD, REQUEST)
                .unwrap()
                .is_none()
        };
        let receipt = svc
            .offer_current_codex_reply(reply(), origin, || panic!("offered"), pending)
            .unwrap();
        assert_eq!(route.queues.load(Ordering::SeqCst), 0);
        assert_eq!(route.steers.load(Ordering::SeqCst), 0);
        assert_eq!(receipt.state, DeliveryState::Failed);
    }
}

#[test]
fn receive_748_replaced_after_offer_does_not_steer() {
    replaced_while_sending(true);
}

#[test]
fn receive_748_replaced_after_steer_refusal_does_not_queue() {
    replaced_while_sending(false);
}

fn replaced_while_sending(during_offer: bool) {
    let fixture = Fixture::new();
    let route = Arc::new(Route::default());
    let receipt = route
        .open(&fixture)
        .offer_current_codex_reply(
            reply(),
            Some("turn-one"),
            || {
                route.changed.store(during_offer, Ordering::SeqCst);
                None
            },
            || route.current(),
        )
        .unwrap();
    assert_eq!(
        route.steers.load(Ordering::SeqCst),
        usize::from(!during_offer)
    );
    assert_eq!(route.queues.load(Ordering::SeqCst), 0);
    assert_eq!(receipt.state, DeliveryState::Failed);
    assert_eq!(
        route.open(&fixture).send(reply()).unwrap().state,
        DeliveryState::Failed
    );
    assert_eq!(route.queues.load(Ordering::SeqCst), 0);
}

#[test]
fn receive_748_replacement_after_claim_keeps_the_claimed_receipt() {
    for (ack, expected) in [
        (true, DeliveryState::Steered),
        (false, DeliveryState::Uncertain),
    ] {
        let fixture = Fixture::new();
        let route = Arc::new(Route::default());
        let receipt = route
            .open(&fixture)
            .offer_current_codex_reply(
                reply(),
                Some("turn-one"),
                || {
                    route.changed.store(true, Ordering::SeqCst);
                    Some(ack)
                },
                || route.current(),
            )
            .unwrap();
        assert_eq!(receipt.state, expected);
        if ack {
            assert_eq!(receipt.owner_client_id.as_deref(), Some("relay_receive"));
            assert_eq!(receipt.turn_id.as_deref(), Some("turn-one"));
        }
        let replay = route
            .open(&fixture)
            .offer_current_codex_reply(reply(), None, || panic!("second claim"), || route.current())
            .unwrap();
        assert_eq!(replay.state, expected);
        assert_eq!(route.queues.load(Ordering::SeqCst), 0);
        assert_eq!(route.steers.load(Ordering::SeqCst), 0);
    }
}

#[test]
fn receive_748_no_origin_only_queues_the_current_reply_once() {
    let fixture = Fixture::new();
    let route = Arc::new(Route::default());
    for _ in 0..2 {
        let receipt = route
            .open(&fixture)
            .offer_current_codex_reply(
                reply(),
                None,
                || panic!("no original turn"),
                || route.current(),
            )
            .unwrap();
        assert_eq!(receipt.state, DeliveryState::Queued);
    }
    assert_eq!(route.queues.load(Ordering::SeqCst), 1);
    assert_eq!(route.steers.load(Ordering::SeqCst), 0);
}

#[test]
fn receive_748_an_invalidated_offer_cannot_become_a_queue_retry() {
    let fixture = Fixture::new();
    let route = Arc::new(Route::default());
    let valid = std::cell::Cell::new(true);
    let outcome = route
        .open(&fixture)
        .offer_current_codex_reply(
            reply(),
            Some("turn-one"),
            || {
                valid.set(false);
                None
            },
            || valid.replace(true),
        )
        .unwrap();
    assert_eq!(route.steers.load(Ordering::SeqCst), 0);
    assert_eq!(route.queues.load(Ordering::SeqCst), 0);
    assert_eq!(outcome.state, DeliveryState::Failed);
}

#[test]
fn receive_748_an_unbound_reply_cannot_queue_on_a_different_thread() {
    let fixture = Fixture::new();
    let route = Arc::new(Route::default());
    let svc = LocalClients::with_transport(
        fixture.paths(),
        vec![target(Provider::Codex)],
        route.clone(),
        Duration::from_secs(1),
    )
    .unwrap();
    let mut req = reply();
    req.session_id = SESSION.into();
    let result = svc.offer_current_codex_reply(req, None, || None, || true);
    assert_eq!(route.queues.load(Ordering::SeqCst), 0);
    assert!(matches!(result, Err(Failure::InvalidInput(_))));
}

#[test]
fn receive_748_local_claim_and_lost_ack_both_survive_retry_as_one_delivery() {
    for (ack, state) in [
        (true, DeliveryState::Steered),
        (false, DeliveryState::Uncertain),
    ] {
        let fixture = Fixture::new();
        let mut req = request(Provider::Codex);
        req.session_id = THREAD.into();
        req.operation = Operation::Enqueue;
        let service = || {
            LocalClients::new(
                fixture.paths(),
                vec![SessionTarget {
                    session_id: THREAD.into(),
                    ..target(Provider::Codex)
                }],
            )
            .unwrap()
        };
        let receipt = service()
            .offer_codex_reply(req.clone(), "turn-one", || {
                assert_eq!(
                    service()
                        .receipt(Provider::Codex, THREAD, REQUEST)
                        .unwrap()
                        .unwrap()
                        .state,
                    DeliveryState::Uncertain
                );
                Some(ack)
            })
            .unwrap();
        assert_eq!(receipt.state, state);
        assert_eq!(
            service()
                .offer_codex_reply(req.clone(), "turn-two", || panic!("second claim"))
                .unwrap()
                .state,
            state
        );
        assert_eq!(service().send(req).unwrap().state, state);
    }
}
