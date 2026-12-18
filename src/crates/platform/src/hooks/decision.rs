//! The decision channel shared by the Unix and Windows callback transports.
use agent_hud_core::requests::{Requests, Ticket};
use serde_json::Value;
use std::{
    sync::mpsc::{RecvTimeoutError, TryRecvError},
    time::Duration,
};

type Read = Result<Option<Value>, RecvTimeoutError>;

pub(super) fn poll(requests: &Requests, ticket: &Ticket) -> Read {
    match ticket.response.recv_timeout(Duration::from_millis(100)) {
        Err(RecvTimeoutError::Timeout) => after_timeout(requests, ticket, super::now_ms()),
        response => response,
    }
}

fn after_timeout(requests: &Requests, ticket: &Ticket, now: i64) -> Read {
    // Removing the card and sending its decision are two separate steps.
    // The same channel carries answers, cancellation and expiry. Let the
    // request store settle expiry under its lock, respecting any extension.
    if requests
        .deadline(&ticket.id)
        .is_some_and(|deadline| now >= deadline)
    {
        requests.expire(now);
    }
    ticket.response.try_recv().map_err(|error| match error {
        TryRecvError::Empty => RecvTimeoutError::Timeout,
        TryRecvError::Disconnected => RecvTimeoutError::Disconnected,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::mpsc;

    fn pending() -> (Requests, Ticket) {
        let requests = Requests::default();
        requests.set_hold_ms(60_000);
        let payload = json!({
            "session_id":"test", "hook_event_name":"PermissionRequest",
            "tool_name":"Bash", "tool_input":{"command":"echo test"}, "cwd":"/"
        });
        let request = agent_hud_agents::parse_request("claude", &payload)
            .unwrap()
            .unwrap();
        let ticket = requests.register(request, 1);
        assert_eq!(
            ticket.response.recv_timeout(Duration::ZERO),
            Err(RecvTimeoutError::Timeout)
        );
        (requests, ticket)
    }

    #[test]
    fn decision_arriving_between_a_poll_and_the_deadline_check_wins() {
        let (requests, ticket) = pending();
        requests
            .answer(&ticket.id, &json!({"kind":"allow"}), 5)
            .unwrap();
        assert_eq!(requests.deadline(&ticket.id), None);
        let response = after_timeout(&requests, &ticket, 6)
            .unwrap()
            .expect("decision");
        assert_eq!(
            response["hookSpecificOutput"]["decision"]["behavior"],
            "allow"
        );
        assert!(ticket.response.try_recv().is_err());
    }

    #[test]
    fn a_removed_card_with_an_in_flight_response_is_not_an_empty_answer() {
        let (tx, response) = mpsc::channel();
        let ticket = Ticket {
            id: "in transit".into(),
            response,
            deadline_ms: 100,
        };
        let requests = Requests::default();
        assert_eq!(
            after_timeout(&requests, &ticket, 101),
            Err(RecvTimeoutError::Timeout)
        );
        let answer = json!({"decision":"decline"});
        tx.send(Some(answer.clone())).unwrap();
        assert_eq!(poll(&requests, &ticket), Ok(Some(answer)));
    }

    #[test]
    fn an_extended_deadline_keeps_waiting_and_a_real_expiry_returns_no_decision() {
        let (requests, ticket) = pending();
        requests.set_hold_ms(120_000);
        assert_eq!(
            after_timeout(&requests, &ticket, 60_001),
            Err(RecvTimeoutError::Timeout)
        );
        assert_eq!(after_timeout(&requests, &ticket, 120_001), Ok(None));
        assert!(requests
            .answer(&ticket.id, &json!({"kind":"allow"}), 120_002)
            .is_err());
    }

    #[test]
    fn explicit_cancellation_after_a_timeout_still_hands_back() {
        let (requests, ticket) = pending();
        requests.cancel(&ticket.id);
        assert_eq!(after_timeout(&requests, &ticket, 6), Ok(None));
    }
}
