//! Taking back words left in a plugin's folder (#721): a withdrawal is left
//! beside them, and only the plugin's word that it cancelled them makes them
//! withdrawn (#721 review P1-04).
use super::*;
use std::time::{Duration, Instant};

/// How long a send waits for the plugins to confirm its withdrawals: they
/// look at their folders every second.
#[cfg(not(test))]
const CONFIRM: Duration = Duration::from_secs(3);
#[cfg(test)]
const CONFIRM: Duration = Duration::from_millis(400);

pub(crate) fn say(zh: bool, chinese: &str, english: &str) -> String {
    if zh { chinese } else { english }.to_owned()
}

impl Messaging {
    /// Leaves a withdrawal beside a message waiting in its plugin's folder;
    /// what became of it when one cannot be left.
    pub(crate) fn ask_withdrawal(
        &self,
        id: &str,
    ) -> std::result::Result<(), (&'static str, Option<String>)> {
        let Some(message) = self.journal.find(id) else {
            return Err(("unknown", None));
        };
        let left = self.clients.cancel(
            provider(&message.to.client),
            &message.to.session_id,
            &message.request_id,
        );
        match left {
            Ok(receipt) => match receipt.state {
                DeliveryState::CancelRequested | DeliveryState::Cancelled => Ok(()),
                state => Err(match delivered(state) {
                    "taken" | "started" => ("delivered", None),
                    "refused" | "expired" => ("notDelivered", receipt.reason.map(|r| plain(&r))),
                    _ => ("unknown", receipt.reason.map(|r| plain(&r))),
                }),
            },
            // The plugin took the words while this was asked: they went in.
            Err(delivery::Failure::Unsupported(reason)) => Err(("delivered", Some(plain(&reason)))),
            // No file to read, or none could be written: nobody can say.
            Err(error) => Err(("unknown", Some(plain(&error.to_string())))),
        }
    }

    /// Waits for the plugins to answer the withdrawals left for `ids`, and
    /// says what became of each: withdrawn only on the plugin's word.
    pub(crate) fn await_withdrawals(
        &self,
        ids: &[String],
        zh: bool,
    ) -> std::collections::BTreeMap<String, (&'static str, Option<String>)> {
        let mut told = std::collections::BTreeMap::new();
        let deadline = Instant::now() + CONFIRM;
        loop {
            let open = ids
                .iter()
                .filter(|id| !told.contains_key(*id))
                .cloned()
                .collect::<Vec<_>>();
            for id in open {
                let Some(message) = self.journal.find(&id) else {
                    continue;
                };
                let read = self.clients.receipt(
                    provider(&message.to.client),
                    &message.to.session_id,
                    &message.request_id,
                );
                let outcome = match read.ok().flatten().map(|receipt| receipt.state) {
                    Some(DeliveryState::Cancelled) => ("withdrawn", None),
                    Some(DeliveryState::Taken | DeliveryState::Started) => ("delivered", None),
                    Some(
                        DeliveryState::Refused | DeliveryState::Expired | DeliveryState::Failed,
                    ) => ("notDelivered", None),
                    _ => continue,
                };
                told.insert(id, outcome);
            }
            if told.len() == ids.len() || Instant::now() >= deadline {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        for id in ids {
            told.entry(id.clone()).or_insert_with(|| {
                ("unknown", Some(say(zh, "撤回请求已经留下，插件还没确认：它可能稍后被撤回，也可能已经送进去。", "A withdrawal was left but its plugin has not confirmed it: it may still be taken back, or it may have gone in.")))
            });
        }
        told
    }

    pub(crate) fn mark_withdrawn(&mut self, id: &str, why: &str) {
        if let Some(mut message) = self.journal.find(id).cloned() {
            (message.state, message.reason) = ("withdrawn".into(), Some(why.to_owned()));
            self.journal.replace(message);
        }
    }
}
