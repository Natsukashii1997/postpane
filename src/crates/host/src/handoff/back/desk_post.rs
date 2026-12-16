//! One Codex reply, including retries, manual return and a paused handoff.
//! A receipt for one version cannot advance the next version's review.
use super::*;

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Posted {
    Confirmed(Delivery),
    Uncertain,
    Changed,
}
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Route {
    Original,
    Manual,
    Queue,
}

impl Desk {
    pub(super) fn current_back(&self, h: &Handoff) -> bool {
        self.lock()
            .get(&h.id)
            .is_some_and(|live| live.same_back(h) && !live.back_unknown())
    }
    pub(super) fn post_codex(
        &self,
        lines: &dyn Lines,
        h: &Handoff,
        text: &str,
        auto: bool,
        twice: bool,
    ) -> Result<(Posted, bool), String> {
        let id = h.prompt_for(StepKind::Back);
        let normal = if auto { Route::Original } else { Route::Manual };
        let routes = if twice {
            vec![normal, normal, Route::Queue]
        } else {
            vec![normal, Route::Queue]
        };
        for route in routes {
            if route != Route::Queue && lines.reaches(CODEX, &h.claude_session).is_err() {
                continue;
            }
            if !self.current_back(h) {
                return Ok((Posted::Changed, false));
            }
            let result = lines.formal(h, &id, text, route);
            if matches!(result, Ok(Posted::Uncertain)) {
                return Ok((Posted::Uncertain, false));
            }
            if !self.current_back(h) {
                return Ok((Posted::Changed, false));
            }
            match result {
                Ok(proof) => return Ok((proof, route == Route::Queue)),
                Err(Unsent::Again) => return Ok((Posted::Uncertain, false)),
                Err(Unsent::Failed(e)) if route == Route::Queue => return Err(e),
                Err(Unsent::Failed(_)) => (),
            }
        }
        unreachable!()
    }
    pub(super) fn finish_codex(
        &self,
        h: &Handoff,
        text: &str,
        auto: bool,
        now: i64,
        result: (Posted, bool),
        then: impl FnOnce(&mut Book, Sent) -> bool,
    ) -> Result<bool, String> {
        let (proof, queued) = result;
        if proof == Posted::Changed {
            return Ok(false);
        }
        let prompt = h.prompt_for(StepKind::Back);
        let save = |book: &mut Book| {
            let Posted::Confirmed(state) = proof else {
                return book.uncertain_back(&h.id, &prompt, now);
            };
            book.recorded_back(h, text, &prompt, auto, state, now)
                && (!queued || book.queued(&h.id, now))
                && then(
                    book,
                    match state {
                        Delivery::Taken => Sent::Received,
                        Delivery::Waiting => Sent::Queued,
                        _ => Sent::Back,
                    },
                )
        };
        if !auto {
            self.change_saved_after_send(save, guard::not_saved_after_send)
        } else {
            Ok(self.change(save))
        }
    }
}
