//! When the extension's connection came and went, written to `postpane.log`
//! (#676): an answer that could not be read back is told apart afterwards,
//! ChatGPT's own silence or Chrome gone.
use super::{now_ms, State};

/// Ends the connection, if one is open; what was asked over it goes unanswered.
pub(super) fn hang_up(state: &mut State) -> bool {
    let open = state.connection.take();
    if let Some(old) = &open {
        old.peer.close();
    }
    state.pending.clear();
    open.is_some()
}
/// The extension went: its reader stopped, or a write to it failed.
pub(super) fn gone(state: &mut State) {
    hang_up(state);
    state.presence.went(now_ms());
}
/// PostPane quits: the extension did not go, and no other is taken.
pub(super) fn quit(state: &mut State) {
    state.presence.quitting = true;
    hang_up(state);
}

#[derive(Default)]
pub(super) struct Presence {
    pub quitting: bool,
    /// When it last came or went (ms); None before the first connection.
    since: Option<i64>,
    #[cfg(test)]
    pub said: Vec<String>,
}
impl Presence {
    /// A connection was made at `now`, `replaced` when it took the place of
    /// one still open.
    pub fn came(&mut self, now: i64, replaced: bool) {
        let what = match self.turn(now) {
            None => "connected".into(),
            Some(age) if replaced => format!("connected, in place of a connection {age} s old"),
            Some(away) => format!("connected, after {away} s away"),
        };
        self.say(what);
    }
    /// The connection ended at `now`.
    pub fn went(&mut self, now: i64) {
        let on = self.turn(now).unwrap_or_default();
        self.say(format!("gone, after {on} s connected"));
    }
    /// Seconds since it last came or went, which is now `now`.
    fn turn(&mut self, now: i64) -> Option<i64> {
        let last = self.since.replace(now)?;
        Some((now - last).max(0) / 1000)
    }
    fn say(&mut self, what: String) {
        let line = format!("The ChatGPT extension is {what}");
        agent_hud_core::note!("{line}");
        #[cfg(test)]
        self.said.push(line);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_coming_and_going_says_how_long_it_had_been() {
        let mut presence = Presence::default();
        presence.came(1_000, false);
        presence.went(66_000);
        presence.came(1_866_000, false);
        // Another in its place: never away, and the time counts anew.
        presence.came(1_876_000, true);
        presence.went(1_879_000);
        // A clock set back is no time at all.
        presence.came(1_000, false);
        assert_eq!(
            presence.said,
            [
                "The ChatGPT extension is connected",
                "The ChatGPT extension is gone, after 65 s connected",
                "The ChatGPT extension is connected, after 1800 s away",
                "The ChatGPT extension is connected, in place of a connection 10 s old",
                "The ChatGPT extension is gone, after 3 s connected",
                "The ChatGPT extension is connected, after 0 s away",
            ]
        );
    }
}
