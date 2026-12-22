//! A local rendezvous, never a second inbox of saved answers. The caller
//! sees a delivery id first. Only a fresh call matching that offer takes
//! the words. No book lock is held while either side waits.
use super::*;
use std::time::{Duration, Instant};

#[derive(Hash, PartialEq, Eq, Clone)]
struct Address {
    id: String,
    ask: usize,
    thread: String,
    turn: String,
}

#[derive(Default)]
pub(super) struct Inbox {
    slots: Mutex<HashMap<Address, Slot>>,
    changed: Condvar,
}
// A legacy client makes a separate tool call at each boundary. Give it
// time to return, without extending a deadline on repeated polls.
const LEGACY_GAP: Duration = Duration::from_secs(12);
struct Slot {
    legacy: bool,
    until: Instant,
    listening: bool,
    letter: Option<Letter>,
}
struct Letter {
    message: Option<String>,
    answer: String,
    delivery: String,
    text: Option<String>,
    confirmation: Option<String>,
    acknowledged: bool,
    deadline: Instant,
}

fn closed() -> Value {
    json!({"status":"closed","message":"这次收信已失效或不属于当前轮。请核对接力记录，不要重发。"})
}
impl Address {
    fn new(h: &Handoff, thread: &str, turn: &str) -> Option<Self> {
        let ask = h.receive_ask(thread, turn)?;
        Some(Self {
            id: h.id.clone(),
            ask,
            thread: thread.into(),
            turn: turn.into(),
        })
    }
}

impl Desk {
    fn address(&self, id: &str, caller: &Value) -> Option<Address> {
        if caller["client"] != CODEX {
            return None;
        }
        Address::new(
            self.lock().get(id)?,
            caller["sessionId"].as_str()?,
            caller["turnId"].as_str()?,
        )
    }
    pub(super) fn receive_args(&self, id: &str, caller: &Value) -> Option<Value> {
        let address = self.address(id, caller)?;
        Some(json!({"handoffId":id,"ask":address.ask}))
    }
    pub(super) fn receive(&self, params: &Value, wait: Duration) -> Value {
        self.read_letter(params, wait, false)
    }
    pub(super) fn read_letter(&self, params: &Value, wait: Duration, legacy: bool) -> Value {
        let Some(id) = params["handoffId"].as_str() else {
            return closed();
        };
        let Some(address) = self.address(id, &params["caller"]) else {
            return closed();
        };
        if params["ask"].as_u64() != Some(address.ask as u64) {
            return closed();
        }
        let inbox = &self.inbox;
        let mut slots = inbox.slots.lock().unwrap_or_else(|p| p.into_inner());
        if params.get("claim").is_some() || params.get("ack").is_some() {
            let Some(letter) = slots
                .get_mut(&address)
                .and_then(|slot| slot.letter.as_mut())
            else {
                return closed();
            };
            if Instant::now() >= letter.deadline || letter.acknowledged {
                return closed();
            }
            if params.get("ack").is_some() {
                let expected = letter.confirmation.as_ref().unwrap_or(&letter.delivery);
                if legacy != letter.confirmation.is_some()
                    || params["ack"] != *expected
                    || letter.text.is_some()
                {
                    return closed();
                }
                letter.acknowledged = true;
                inbox.changed.notify_all();
                return json!({"status":"acknowledged"});
            }
            if params["claim"] != letter.delivery {
                return closed();
            }
            // Recheck the exact current letter, even if this call raced a close.
            let book = self.lock();
            if !book.get(id).is_some_and(|h| {
                h.last_reply().and_then(|s| s.key.as_ref()) == letter.message.as_ref()
                    && h.answer() == letter.answer
                    && h.reply_origin(&address.thread, &letter.delivery)
                        == Some(address.turn.as_str())
            }) {
                return closed();
            }
            let Some(text) = letter.text.take() else {
                return closed();
            };
            drop(book);
            let mut receipt = json!({"status":"received","delivery":letter.delivery,"reply":text});
            letter.deadline = Instant::now()
                + if legacy {
                    // The offer alone cannot acknowledge receipt. Only the call
                    // carrying the full text gives the old client its confirmation.
                    letter.confirmation = Some(uuid::Uuid::new_v4().to_string());
                    receipt["confirmation"] = json!(letter.confirmation);
                    LEGACY_GAP
                } else {
                    Duration::from_secs(2)
                };
            inbox.changed.notify_all();
            return receipt;
        }
        let now = Instant::now();
        slots.retain(|_, s| s.listening || s.letter.is_some() || s.until > now);
        // Allow a short gap between two polls. Even then the sender must
        // see an actual claim before foregoing the normal delivery route.
        let until = now
            + wait
            + if legacy {
                LEGACY_GAP
            } else {
                Duration::from_secs(6)
            };
        let slot = slots.entry(address.clone()).or_insert(Slot {
            legacy,
            until,
            listening: false,
            letter: None,
        });
        if slot.listening {
            return json!({"status":"busy","message":"原轮已经在收信，请等本次调用返回。"});
        }
        slot.legacy = legacy;
        slot.until = until;
        slot.listening = true;
        inbox.changed.notify_all();
        // The old MCP serializes calls. Let a pending claim/confirmation
        // through, even if the offer arrived during this empty poll. Keep a
        // small wait on repeat calls so a slow recipient cannot cause a spin.
        // This changes neither the lease nor what the caller may collect.
        let pending = |map: &HashMap<Address, Slot>| {
            legacy
                && map.iter().any(|(other, s)| {
                    *other != address
                        && s.legacy
                        && s.letter.as_ref().is_some_and(|letter| {
                            !letter.acknowledged && Instant::now() < letter.deadline
                        })
                })
        };
        let yielding = pending(&slots);
        let wait = if yielding {
            wait.min(Duration::from_millis(60))
        } else {
            wait
        };
        let (mut slots, _) = inbox
            .changed
            .wait_timeout_while(slots, wait, |map| {
                map.get(&address).is_some_and(|slot| slot.letter.is_none())
                    && (yielding || !pending(map))
            })
            .unwrap_or_else(|p| p.into_inner());
        let Some(slot) = slots.get_mut(&address) else {
            return closed();
        };
        slot.listening = false;
        if let Some(letter) = &slot.letter {
            if letter.text.is_none() || Instant::now() >= letter.deadline {
                return closed();
            }
            return json!({"status":"offered","delivery":letter.delivery});
        }
        drop(slots);
        if self.address(id, &params["caller"]).as_ref() != Some(&address) {
            return closed();
        }
        json!({"status":"waiting","message":"尚未收齐本轮回信，请用原参数继续调用 relay_receive，不要重送。"})
    }

    /// Called under the same durable journal entry as the queue. None
    /// means no listener took any text. Once claimed, timeouts are unknown.
    pub(super) fn offer_reply(
        &self,
        thread: &str,
        turn: &str,
        delivery: &str,
        text: &str,
        wait: Duration,
    ) -> Option<bool> {
        let (id, _) = delivery.rsplit_once("-b")?;
        let (address, message, answer) = {
            let book = self.lock();
            let h = book.get(id)?;
            if h.reply_origin(thread, delivery) != Some(turn) {
                return None;
            }
            (
                Address::new(h, thread, turn)?,
                h.last_reply()?.key.clone(),
                h.answer(),
            )
        };
        let inbox = &self.inbox;
        // Give the first poll (or a poll renewing an expired lease) one
        // bounded opportunity. No listener is invented and the durable
        // delivery is still held by the same sender. Spurious wakeups do
        // not move the deadline. Every claim rechecks the current answer.
        let slots = inbox.slots.lock().unwrap_or_else(|p| p.into_inner());
        let (mut slots, _) = inbox
            .changed
            .wait_timeout_while(slots, wait.min(Duration::from_millis(700)), |map| {
                map.get(&address)
                    .is_none_or(|s| s.letter.is_none() && s.until <= Instant::now())
            })
            .unwrap_or_else(|p| p.into_inner());
        let slot = slots.get_mut(&address)?;
        if slot.until <= Instant::now() || slot.letter.is_some() {
            return None;
        }
        slot.letter = Some(Letter {
            message,
            answer,
            delivery: delivery.into(),
            text: Some(text.to_owned()),
            confirmation: None,
            acknowledged: false,
            deadline: Instant::now() + if slot.legacy { LEGACY_GAP } else { wait },
        });
        inbox.changed.notify_all();
        loop {
            let letter = slots.get(&address)?.letter.as_ref()?;
            let left = letter.deadline.saturating_duration_since(Instant::now());
            if letter.acknowledged || left.is_zero() {
                let outcome = letter.text.is_none().then_some(letter.acknowledged);
                slots.remove(&address);
                inbox.changed.notify_all();
                return outcome;
            }
            (slots, _) = inbox
                .changed
                .wait_timeout(slots, left)
                .unwrap_or_else(|p| p.into_inner());
        }
    }
}
