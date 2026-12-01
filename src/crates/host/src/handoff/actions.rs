use super::*;

impl Desk {
    /// The handoff card's buttons: `back` (转回 Claude, with ChatGPT's
    /// answer), `again` (再审一轮: Claude hands its changes over again),
    /// `end` (结束接力) and `retry` (a failed opening). What to open, for a retry.
    pub(crate) fn act(
        &self,
        lines: &dyn Lines,
        id: &str,
        action: &str,
        now: i64,
    ) -> Result<Acted, String> {
        let handoff = self
            .lock()
            .get(id)
            .cloned()
            .ok_or_else(|| l10n::text("找不到这次接力", "No such handoff"))?;
        match action {
            "back" | "again" => {
                if !handoff.live() {
                    return Err(l10n::text("这次接力已经结束", "This handoff has ended"));
                }
                // A pass goes back as the auto round trip sends it: checked
                // against the pull request's commit, and ended only when it
                // holds (P1-09).
                if action == "back" && handoff.next() == Some(Next::Pass) {
                    // Done, or done meanwhile by another way; else say it
                    // did not go (L3 P2-09).
                    let still = || self.lock().get(id).and_then(Handoff::next) == Some(Next::Pass);
                    return if self.auto_back(lines, id, Next::Pass, now) || !still() {
                        Ok(Acted::Done)
                    } else {
                        Err(guard::back_not_done())
                    };
                }
                let (kind, text) = if action == "back" {
                    let reply = handoff
                        .last_reply()
                        .and_then(|step| step.text.clone())
                        .ok_or_else(|| {
                            l10n::text("ChatGPT 还没回信", "ChatGPT has not answered yet")
                        })?;
                    (
                        StepKind::Back,
                        self.back_words(lines, &handoff, &reply, false).0,
                    )
                } else {
                    let round = handoff.counted() + 1;
                    let text = if handoff.thinking() {
                        thinking_again_text(round)
                    } else {
                        again_text(round)
                    };
                    (StepKind::Again, text)
                };
                self.hand_back(lines, &handoff, kind, &text, false, true, now)?;
                Ok(Acted::Done)
            }
            "pause" => {
                let stopped = self.change_saved_if(
                    |book| book.stop(id, &paused(), false, now),
                    |stopped| *stopped,
                    guard::not_saved,
                )?;
                if !stopped {
                    return Err(l10n::text(
                        "自动往返已经停了",
                        "The auto round trip is already off",
                    ));
                }
                Ok(Acted::Done)
            }
            "resume" => {
                // Every round used: an answer can only stop it again (#194).
                if handoff.spent() {
                    let text = no_rounds_left(handoff.budget());
                    return Err(by_doer(&text, handoff.doer.as_deref()));
                }
                if !self.change_saved_if(
                    |book| book.resume(id, now),
                    |resumed| *resumed,
                    guard::not_saved,
                )? {
                    return Err(l10n::text(
                        "自动往返已经开着，或接力已结束",
                        "The auto round trip is on already, or the handoff ended",
                    ));
                }
                self.drive(lines, now);
                Ok(Acted::Done)
            }
            "end" => {
                // Not while words are on their way: they would land in an
                // ended handoff.
                let _sending = self.claim(id)?;
                self.change_saved_if(|book| book.end(id, now), |ended| *ended, guard::not_saved)?;
                Ok(Acted::Done)
            }
            "retry" => {
                if !lines.connected() {
                    return Err(not_connected());
                }
                let brief = self
                    .change_saved_if(
                        |book| book.retry(id, now),
                        Option::is_some,
                        guard::not_saved,
                    )?
                    .ok_or_else(|| {
                        l10n::text("这次接力不能重试", "This handoff cannot be retried")
                    })?;
                Ok(Acted::Open {
                    brief,
                    project: self.project(),
                })
            }
            _ => Err("Unknown handoff action".into()),
        }
    }
}
