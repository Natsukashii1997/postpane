//! Starting the session a Claude handoff card proposed (#617): the
//! sidebar's 开始 has the host start it, since the Claude desktop app refuses
//! a start from a turn the host's plugin began (#292).
use crate::*;
use agent_hud_agents::claude::AGENT as CLAUDE;

impl crate::AgentHudCore {
    /// The host starts the session the handoff card `view` proposed (#617),
    /// with the words read again from the card's call line; Err leaves the
    /// card waiting with why.
    pub(crate) fn start_handoff(&self, view: &Value) -> Result<(), String> {
        if let Some(off) = self.claude_answers_off() {
            return Err(off.note);
        }
        let starts = self
            .claude_desktop
            .starts
            .as_ref()
            .ok_or_else(cannot_start)?;
        let session = view["sessionId"].as_str().unwrap_or_default();
        let call = view["questions"][0]["id"].as_str().unwrap_or_default();
        let unread = || {
            crate::l10n::text(
                "读不到这张交接卡的内容，请到 Claude 里点它开始。",
                "This handoff card can't be read; start it in Claude.",
            )
        };
        let (log, ask) = self
            .logs
            .values()
            .filter(|log| log.source == CLAUDE.id && log.id == session && !log.gone)
            .find_map(|log| {
                let ask = log.live.activity.as_ref()?.handoff.as_ref()?;
                (ask.id == call).then_some((log, ask))
            })
            .ok_or_else(unread)?;
        let file = log.origin_path.as_ref().unwrap_or(&log.path);
        let brief =
            agent_hud_agents::claude::handoff_brief::handoff_brief(file, ask).ok_or_else(unread)?;
        let folder = log
            .cwd
            .clone()
            .or_else(|| view["cwd"].as_str().map(str::to_owned))
            .ok_or_else(unread)?;
        starts.start(crate::replies::HandoffStart {
            session: session.to_owned(),
            folder,
            title: brief.title,
            words: brief.words,
            worktree: brief.worktree,
        })
    }

    /// The host's way to start a handoff card's session (#617); None leaves
    /// handoff cards to be started in Claude's own window.
    pub fn set_handoff_starts(
        &mut self,
        starts: Option<std::sync::Arc<dyn crate::replies::HandoffStarts>>,
    ) {
        self.claude_desktop.starts = starts;
    }
}

/// Why a handoff card can only be started in Claude's own window.
pub(crate) fn cannot_start() -> String {
    crate::l10n::text(
        "驿窗不能替你开新会话，请到 Claude 里点交接卡开始。",
        "Agent HUD can't start the session; start the handoff card in Claude.",
    )
}
