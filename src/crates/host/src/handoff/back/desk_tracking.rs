//! Delivery receipts are reconciled independently of whether a handoff is still open.
use super::*;

impl Desk {
    /// Follow the newest letter every time. Codex may start older queued
    /// letters after the review ends. Reconcile those too, without reading
    /// every older transcript on each sidebar refresh.
    pub(crate) fn track(&self, lines: &dyn Lines, now: i64) -> bool {
        let older = {
            let mut last = self
                .older_receipts_at
                .lock()
                .unwrap_or_else(|p| p.into_inner());
            let due = last.is_none_or(|at| now < at || now.saturating_sub(at) >= 30_000);
            if due {
                *last = Some(now);
            }
            due
        };
        let pending = self
            .lock()
            .list
            .iter()
            .filter(|h| h.live() || now - h.updated_at < FAILED_SHOWN_MS)
            .flat_map(|h| {
                let all = older && h.doer.as_deref() == Some(CODEX);
                h.steps
                    .iter()
                    .rev()
                    .filter(|s| matches!(s.kind, StepKind::Back | StepKind::Again))
                    .take(if all { usize::MAX } else { 1 })
                    .filter_map(move |step| {
                        let delivery = step
                            .delivery
                            .filter(|d| matches!(d, Delivery::Waiting | Delivery::Taken))?;
                        Some((
                            h.id.clone(),
                            (
                                h.doer.clone().unwrap_or_else(|| CLAUDE.into()),
                                h.claude_session.clone(),
                            ),
                            (step.prompt.clone()?, step.text.clone().unwrap_or_default()),
                            delivery,
                        ))
                    })
            })
            .collect::<Vec<_>>();
        let mut changed = false;
        for (id, (doer, session), (prompt, words), was) in pending {
            let Some((state, reason)) = lines.left(&doer, &session, &prompt, &words) else {
                continue;
            };
            let delivery = match state.as_str() {
                "taken" => Delivery::Taken,
                "started" => Delivery::Started,
                "refused" => Delivery::Refused,
                "expired" => Delivery::Expired,
                "cancelled" => Delivery::Cancelled,
                _ => continue,
            };
            if delivery == was {
                continue;
            }
            // Given up after the handoff ended (an end's answer queued,
            // #316): the card says the session never had it.
            let ended = !self.lock().get(&id).is_some_and(Handoff::live);
            let reason = if ended {
                end_undelivered(&state)
            } else {
                undelivered(&state, reason.as_deref())
            };
            let reason = by_doer(&reason, Some(&doer));
            changed |= self.change(|book| {
                if delivery.gave_up() {
                    book.undelivered(&id, &prompt, delivery, &reason, now)
                } else {
                    book.delivery(&id, &prompt, delivery, now)
                }
            });
        }
        changed
    }
}
