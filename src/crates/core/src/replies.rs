//! A host's way to send words into a client's session as its user's next
//! message, as a click on the client's own question sends them. The client's
//! descriptor says it takes them, through what, and which setting turns
//! answering on (`Agent::replies`): for Claude Code, Agent HUD's plugin
//! (`agent_hud_platform::claude_plugin::ClaudeReplies`; agent-hud-native-open
//! `ClaudeDesktopAsks.Reply`) and `settings.claudeAnswers`. Core decides which
//! questions it can answer and with which words; the host only carries them.
//! Without a host, those questions are answered in the client's own window.

pub use agent_hud_agents::replies::{AnswerFix, Unreachable};

pub trait SessionReplies: Send + Sync {
    /// Whether words left now would reach the session `session` of `source`;
    /// Err gives the reason they would not, in the app's language
    /// (`l10n::text`), and the step that would change it. Asked at every
    /// collection pass for each question that waits, so it must be cheap and
    /// must never wait on the host's own data.
    fn reaches(&self, source: &str, session: &str) -> Result<(), Unreachable>;
    /// Leaves `words` for that session as its user's next message. Err with
    /// the reason, in the app's language, when they could not be left.
    fn reply(&self, source: &str, session: &str, words: &str) -> Result<(), String>;
}

/// A host's way to start the session a Claude handoff card proposed, when
/// the owner presses 开始 on its card (#617). The Claude desktop app refuses
/// a start from a turn the host's plugin began, so the card's own session
/// cannot start it; the host starts it itself, in the background.
pub trait HandoffStarts: Send + Sync {
    /// Starts `card`'s session. Returns at once: the start runs on the host's
    /// own thread and tells the card's session how it went. Err only when it
    /// cannot even begin, with the reason in the app's language.
    fn start(&self, card: HandoffStart) -> Result<(), String>;
}

/// A handoff card's session to start: where and with what words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandoffStart {
    /// The session that proposed the card, told how the start went.
    pub session: String,
    /// The proposing session's folder, where the new one opens.
    pub folder: String,
    /// The card's title, the new session's name.
    pub title: String,
    /// The new session's first message.
    pub words: String,
    /// Whether it works in a git worktree of its own.
    pub worktree: bool,
}
