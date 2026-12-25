//! The cards of the questions Codex threads ask while they work on (#796).
use super::*;
use agent_hud_agents::codex::{asks, AGENT as CODEX};

impl AgentHudCore {
    /// Puts the questions the person's own Codex threads wait on among the
    /// requests, in place of the ones asked before. They are read from the
    /// threads' logs and answered in Codex, whose app takes no answer from
    /// outside. A question its own channel shows keeps that card alone.
    pub(crate) fn sync_codex_asks(&mut self, now: i64) {
        let mut active = HashMap::new();
        if self.enabled.get(CODEX.id).copied().unwrap_or(true) {
            let own = self.claude_desktop.own();
            let standing = self
                .asking_logs()
                .into_iter()
                .filter(|log| log.source == CODEX.id && own.off(log).is_none())
                // Of a turn left behind, as by an app that quit, no one takes
                // the answer: its session is 「待核对」, by its log alone.
                .filter(|log| log.live.goes_on(now, CODEX.id))
                .flat_map(|log| {
                    let asks = log.live.activity.iter().flat_map(|activity| &activity.asks);
                    asks.map(move |ask| (log, ask))
                })
                .map(|(log, ask)| {
                    let id = format!(
                        "codex-ask:{}",
                        crate::grok_cache::hash(&[&log.id, &ask.call.id])
                    );
                    let mut left = ask.left.clone();
                    left.retain(|at| !self.requests.asked(&asks::key(&ask.call.id, *at), &id));
                    let file = log.origin_path.as_ref().unwrap_or(&log.path);
                    // The words are read once for each card.
                    let shown = self.openai_desktop.asks.get(&id);
                    let card = shown
                        .is_none_or(|(shown, _)| *shown != left)
                        .then(|| asks::card(file, ask, &left, &log.id, log.cwd.as_deref()));
                    (id, left, card)
                })
                .collect::<Vec<_>>();
            for (id, left, card) in standing {
                let kept = self.openai_desktop.asks.remove(&id);
                let ticket = match card {
                    None => kept.map(|(_, ticket)| ticket),
                    // None left to list, or its line no longer reads.
                    Some(None) => None,
                    Some(Some(card)) => self
                        .requests
                        .register_native(id.clone(), card.clone(), now)
                        .or_else(|| {
                            // Shown already, or put away.
                            self.requests.refresh_native(&id, card);
                            kept.map(|(_, ticket)| ticket)
                        }),
                };
                match ticket {
                    Some(ticket) => drop(active.insert(id, (left, ticket))),
                    None => self.requests.settle_native(&id),
                }
            }
        }
        for id in self.openai_desktop.asks.keys() {
            self.requests.settle_native(id);
        }
        self.openai_desktop.asks = active;
    }
}
