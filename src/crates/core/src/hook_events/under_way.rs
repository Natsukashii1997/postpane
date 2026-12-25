//! What a turn its client reported under way is taken for as time passes and
//! no more is told of it.
use super::{heartbeat, HookEvent};
use agent_hud_agents::chatgpt::AGENT as CHATGPT;
use chrono::{DateTime, Days, Local};

/// The least time a chat's turn is to be checked, however late in its day it
/// began: as long as one the ChatGPT app holds.
const TO_BE_CHECKED: i64 = 30 * 60_000;

/// When the turn `event` tells of is no longer taken to go on, and when it is
/// let go of. In between no one here can tell: the extension sees an answer
/// end only while its page is open, so the person's own chat is to be checked
/// (「待核对」) for the rest of its day (#796). A review is its relay's to
/// follow, and any other client renews its word: nothing in between.
pub(super) fn due(event: &HookEvent) -> [i64; 2] {
    let quiet = event.at_ms.saturating_add(heartbeat(&event.source));
    let own_chat = event.source == CHATGPT.id && event.data["review"] != true;
    let gone = if own_chat {
        day_end(event.at_ms).max(quiet + TO_BE_CHECKED)
    } else {
        quiet
    };
    [quiet, gone]
}

/// The state at `now` of a turn last told to be in `state`.
pub(super) fn as_of(state: &'static str, event: &HookEvent, now: i64) -> &'static str {
    match due(event) {
        [quiet, _] if now < quiet => state,
        [_, gone] if now < gone => "unverified",
        _ => "idle",
    }
}

/// The midnight after `at` by this computer's clock, as the sidebar's day ends.
fn day_end(at: i64) -> i64 {
    DateTime::from_timestamp_millis(at)
        .and_then(|at| {
            let next = at.with_timezone(&Local).date_naive() + Days::new(1);
            let midnight = next.and_hms_opt(0, 0, 0)?;
            midnight.and_local_timezone(Local).earliest()
        })
        .map_or(at, |midnight| midnight.timestamp_millis())
}
