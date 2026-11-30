//! No launchd here: the daily self-check is not scheduled, and nothing tells
//! how long the person has been away.
pub(super) fn idle_seconds() -> Option<f64> {
    None
}
pub(super) fn notify(_title: &str, _text: &str) {}
