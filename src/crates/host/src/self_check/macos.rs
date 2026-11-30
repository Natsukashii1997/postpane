//! macOS: how long since the person last typed, clicked or moved the mouse,
//! and a notification in Notification Center.
use std::process::Command;

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
}
/// `kCGEventSourceStateCombinedSessionState`.
const SESSION: i32 = 0;
/// `kCGAnyInputEventType`.
const ANY_INPUT: u32 = u32::MAX;

/// Seconds since the last input in this login session.
pub(super) fn idle_seconds() -> Option<f64> {
    // SAFETY: a plain query of the window server, with constant arguments.
    let idle = unsafe { CGEventSourceSecondsSinceLastEventType(SESSION, ANY_INPUT) };
    idle.is_finite().then_some(idle)
}

/// Shows `text` under `title`; a failure is noted, not raised.
pub(super) fn notify(title: &str, text: &str) {
    let quote = |s: &str| s.replace('\\', "\\\\").replace('"', "\\\"");
    let script = format!(
        "display notification \"{}\" with title \"{}\"",
        quote(text),
        quote(title)
    );
    if let Err(error) = Command::new("/usr/bin/osascript")
        .args(["-e", &script])
        .status()
    {
        agent_hud_runtime::note!("The self-check's notification could not be shown: {error}");
    }
}
