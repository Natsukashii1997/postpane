//! A read again that found the answer in ChatGPT but not drawn (#457): on
//! 2026-11-20 #439's answer stayed in a tab whose window was off screen, and
//! the handoff waited out its 30 minutes with nothing said. What each read
//! found goes in `turns.jsonl`; reads in a row that find the answer there,
//! not drawn, stop the auto round trip and leave it to the person, saying
//! that opening the tab takes it in. So do reads that find the page behind:
//! an earlier round's prompt its newest (#699).
use super::Desk;
use crate::handoff::book::LIMITED_READ;
use agent_hud_runtime::l10n;
use serde_json::{json, Value};

/// How many reads in a row must find the answer undrawn, or the page
/// lacking what PostPane reads (#548), two minutes apart
/// (`reread::AGAIN_MS`): one may catch a tab put in front a moment late, or
/// a page still drawing its history.
pub(super) const UNDRAWN_TIMES: u32 = 2;

impl Desk {
    /// The extension read a conversation again and says what it found
    /// (`outcome`) and how its tab stood. Whether a handoff stopped.
    pub(super) fn heard_reread(&self, message: &Value, now: i64) -> bool {
        let missing = missing(message);
        let mut line = json!({
            "at": now,
            "conversation": message["conversation"],
            "phase": "reread",
            "outcome": message["outcome"],
            "hidden": message["hidden"],
            "active": message["active"],
            "minimized": message["minimized"],
            "fronted": message["fronted"],
            "reloaded": message["reloaded"],
        });
        if message["anew"] == true {
            line["anew"] = Value::Bool(true);
        }
        if !missing.is_empty() {
            line["missing"] = json!(missing);
        }
        // Not loaded again, the page says why (#702): the log tells it.
        if let Some(why) = message["heldBy"].as_str() {
            line["heldBy"] = json!(why);
            agent_hud_runtime::note!(
                "ChatGPT page of {} was not loaded again to read: {why}",
                message["conversation"].as_str().unwrap_or("?")
            );
        }
        let conversation = message["conversation"].as_str().unwrap_or("");
        let Some((id, expected)) = self.lock().for_conversation(conversation).map(|h| {
            (
                h.id.clone(),
                h.last_asked().and_then(|step| step.asked_id.clone()),
            )
        }) else {
            self.append_turn(&line);
            return false;
        };
        let reported = message["outcome"].as_str();
        let prompt = message["promptId"].as_str().filter(|id| !id.is_empty());
        // Another prompt's stop button is neither proof of progress nor
        // evidence our words vanished. An undrawn prompt still gets time.
        let unrelated = reported == Some("streaming")
            && expected.as_deref().zip(prompt).is_some_and(|(a, b)| a != b);
        let observed = if unrelated { Some("waiting") } else { reported };
        if unrelated {
            line["otherPrompt"] = json!(true);
        }
        self.append_turn(&line);
        let outcome = observed.unwrap_or("");
        let taken_back = message["anew"] == true && self.heard_checked(&id, outcome, now);
        let newest = prompt.filter(|_| reported != Some("streaming"));
        // An earlier prompt of the handoff's newest on the page, its answer
        // told, the last words gone in: theirs is not drawn (#699, a tab in a
        // minimized window drew only up to an earlier round). Only told: a
        // page waiting, or one ChatGPT broke off, says otherwise (round 1
        // P1-01).
        let behind = newest.is_some_and(|newest| self.lock().doubt(&id, newest));
        let outcome = if behind && outcome == "told" {
            "undrawn"
        } else {
            outcome
        };
        // Kept apart from a page merely not loaded: the stop says so (#737).
        let limited = observed == Some("unloaded") && message["heldBy"] == LIMITED_READ;
        let read = if limited {
            Some(LIMITED_READ)
        } else {
            observed
        };
        let changed = self.change(|book| book.reread_result(&id, read, now));
        let changed = changed || taken_back;
        // The same outcome, read after read: one may be passing.
        let times = {
            let mut rows = self.undrawn.lock().unwrap_or_else(|p| p.into_inner());
            if !matches!(outcome, "undrawn" | "changed") {
                rows.remove(&id);
                return changed;
            }
            let row = rows
                .entry(id.clone())
                .or_insert_with(|| (outcome.to_owned(), 0));
            if row.0 != outcome {
                *row = (outcome.to_owned(), 0);
            }
            row.1 += 1;
            row.1
        };
        if times < UNDRAWN_TIMES {
            return changed;
        }
        self.undrawn
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&id);
        if outcome == "changed" {
            let reason = changed_halt(&missing);
            return self.change(|book| book.page_changed(&id, &reason, now)) || changed;
        }
        self.change(|book| book.stop_undrawn(&id, &undrawn_halt(), now)) || changed
    }
}

/// What the page check found missing (#548): its codes, as many as make
/// sense to tell.
fn missing(message: &Value) -> Vec<String> {
    message["missing"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|code| code.as_str())
        .filter(|code| code.len() <= 32)
        .take(8)
        .map(str::to_owned)
        .collect()
}

/// Why the round trip stopped: the page lacks what PostPane reads (#548),
/// named as the person sees it.
pub(super) fn changed_halt(missing: &[String]) -> String {
    let names: Vec<&str> = missing
        .iter()
        .map(|code| crate::chatgpt::page_part(code))
        .collect();
    l10n::text(
        &format!(
            "ChatGPT 页面改版：驿窗认不出{}，读不到回信，自动往返停下，交还常浩；要先修驿窗的 Chrome 插件",
            names.join("、")
        ),
        &format!(
            "The ChatGPT page changed: PostPane cannot find {}, so it cannot read the answer; left to you: PostPane's Chrome extension needs fixing",
            missing.join(", ")
        ),
    )
}

/// Why the round trip stopped: the answer is there, its tab drew nothing.
pub(super) fn undrawn_halt() -> String {
    l10n::text(
        "ChatGPT 已答完，但标签页没画出回信，自动往返停下，交还常浩；点开那个 ChatGPT 标签页就能收回",
        "ChatGPT has answered, but its tab drew nothing; left to you: open that ChatGPT tab to take it in",
    )
}
