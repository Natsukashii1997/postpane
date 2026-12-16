// The durable attempt must exist before returning a byte to a local listener.
use super::*;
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
