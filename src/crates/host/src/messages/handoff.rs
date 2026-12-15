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
    ) -> Result<Started, String> {
        use agent_hud_runtime::delivery::{Provider, StartRequest};
        let own = self.own.as_ref().ok_or_else(crate::handoff_start::cannot)?;
        // Logged out, the session would start and stop on "please log in",
        // and words sent after it moved into the desktop app run on that same
        // command line again (L-98); the background runs' own check (#622).
        if crate::claude_wake::ready().is_err() {
            return Err(signed_out_message());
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
        let session = match outcome(&receipt)? {
            Started::Yes(session) => session,
            unsure => return Ok(unsure),
        };
        own.handoffs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .follow(&own.starts, &receipt, own.clients.waits_for(&session));
        Ok(Started::Yes(session))
    }
}

/// How a handoff card's start went: started, or perhaps started without
/// confirming (its outcome could not be saved, or the client did not say),
/// which must not be told as not started: the card would be started twice
/// (#721 review round 2).
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Started {
    Yes(String),
    Unsure(String),
}

/// The start `receipt` tells of, or why it did not start.
pub(crate) fn outcome(
    receipt: &agent_hud_runtime::delivery::StartReceipt,
) -> Result<Started, String> {
    let reason = || {
        receipt
            .reason
            .clone()
            .unwrap_or_else(|| receipt.state.clone())
    };
    match (receipt.state.as_str(), receipt.session_id.clone()) {
        ("started", Some(session)) => Ok(Started::Yes(session)),
        // Its session is known: it started, only its outcome was not saved.
        ("uncertain", Some(session)) => Ok(Started::Yes(session)),
        ("uncertain", None) => Ok(Started::Unsure(reason())),
        _ => Err(start_failure(reason())),
    }
}

fn signed_out_message() -> String {
    agent_hud_runtime::l10n::text(
        "本机 Claude Code 命令行没登录（或登录已过期）；在终端带上代理跑 claude auth login 重新登录（不带代理时浏览器显示成功、命令行仍没登上）",
        "Claude Code's command line on this Mac is signed out; run claude auth login in a terminal",
    )
}

fn start_failure(reason: String) -> String {
    if crate::claude_wake::signed_out(&reason) {
        signed_out_message()
    } else {
        reason
    }
}

#[cfg(test)]
mod signed_out_tests {
    use super::{outcome, start_failure, Started};
    use agent_hud_runtime::delivery::{Provider, StartReceipt};

    #[test]
    fn a_start_that_may_have_happened_is_told_as_unsure_not_as_failed() {
        let receipt = |state: &str, session: Option<&str>| StartReceipt {
            provider: Provider::Claude,
            request_id: "r".into(),
            session_id: session.map(str::to_owned),
            thread_id: None,
            state: state.into(),
            reason: Some("The start's outcome could not be saved".into()),
            job_id: None,
            handoff_pending: false,
        };
        assert_eq!(
            outcome(&receipt("started", Some("s1"))),
            Ok(Started::Yes("s1".into()))
        );
        assert!(matches!(
            outcome(&receipt("uncertain", None)),
            Ok(Started::Unsure(_))
        ));
        // Its session is known: it started, only its outcome was not saved
        // (#721 review round 3, R3-P2-02). Followed like any other.
        assert_eq!(
            outcome(&receipt("uncertain", Some("s2"))),
            Ok(Started::Yes("s2".into()))
        );
        assert!(outcome(&receipt("rejected", None)).is_err());
    }

    #[test]
    fn an_expired_login_during_start_gets_the_handoff_card_instruction() {
        let told = start_failure("Login expired · Please run /login".into());
        assert!(told.contains("claude auth login in a terminal"));
        assert!(!told.contains("automatic round trip stopped"));
    }
}
