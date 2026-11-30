//! Starting a handoff card's session with the host's own senders (#617),
//! for the sidebar's 开始 (`crate::handoff_start`).
use super::AgentMessages;
use std::sync::PoisonError;

impl AgentMessages {
    /// Starts a handoff card's session with the host's own senders (#617),
    /// in the folder of the session that proposed it, and follows it into
    /// the desktop app once its first turn stopped: the new session's id.
    /// Blocks while Claude Code starts it; call it off the app's lock.
    pub(crate) fn start_handoff(
        &self,
        card: &agent_hud_runtime::replies::HandoffStart,
    ) -> Result<String, String> {
        use agent_hud_runtime::delivery::{Provider, StartRequest};
        let own = self.own.as_ref().ok_or_else(crate::handoff_start::cannot)?;
        // Logged out, the session would start and stop on "please log in",
        // and nothing PostPane sends it after runs anywhere else (L-98).
        if own.starts.claude_logged_in() == Some(false) {
            return Err(agent_hud_runtime::l10n::text(
                "命令行里的 Claude Code 没有登录（终端运行 claude 后输入 /login 可以登录）",
                "Claude Code's command line is logged out (run claude in a terminal and /login)",
            ));
        }
        let snapshot = self.snapshot()?;
        let sessions = snapshot["sessions"].as_array().cloned().unwrap_or_default();
        let folder = own.starts.offered_folder(&card.folder).ok_or_else(|| {
            agent_hud_runtime::l10n::text(
                &format!("原会话的目录 {} 不能开新会话。", card.folder),
                &format!("No session can start in {}.", card.folder),
            )
        })?;
        let receipt = own
            .starts
            .start_with(
                StartRequest {
                    provider: Provider::Claude,
                    request_id: uuid::Uuid::new_v4().to_string(),
                    text: card.words.clone(),
                    folder,
                    title: None,
                    name: Some(card.title.clone()),
                    worktree: card.worktree,
                },
                &own.starts.offers_for(&sessions),
            )
            .map_err(|error| error.to_string())?;
        let session = receipt
            .session_id
            .clone()
            .filter(|_| receipt.state == "started")
            .ok_or_else(|| {
                receipt
                    .reason
                    .clone()
                    .unwrap_or_else(|| receipt.state.clone())
            })?;
        own.handoffs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .follow(&own.starts, &receipt, own.clients.waits_for(&session));
        Ok(session)
    }
}
