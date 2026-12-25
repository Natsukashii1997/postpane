//! What the HUD shows, decided once for every window, the menu bar and MCP:
//! the panel's saved layout and the rules an agent's draft must meet
//! (`presentation`), what each agent's Bot does (`bots`) and the vendor rows a
//! HUD strip draws (`vendors`), and which waiting sessions are 「待核对」
//! (`stale`). Nothing here opens a window or names an
//! operating system; the host (`agent-hud-host`) puts it on screen.
pub mod bots;
pub mod presentation;
pub mod stale;
pub mod vendors;

/// The sessions the sidebar shows, the person's own: Core says on each other
/// one why it stays off (`offSidebar`, #796). As src/packages/hud/src/
/// own-sessions.ts does.
pub(crate) fn own_sessions(
    snapshot: &serde_json::Value,
) -> impl Iterator<Item = &serde_json::Value> {
    snapshot["sessions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|session| session["offSidebar"].is_null())
}
