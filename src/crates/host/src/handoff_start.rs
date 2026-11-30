//! The sidebar's 开始 on a Claude handoff card (#617): the host starts the
//! session the card proposed itself, in the background, and tells the card's
//! session how it went. The Claude desktop app refuses a start from a turn
//! the host's plugin began, so 「开始」 sent into the card's session, as the
//! sidebar did first (#292), never started one.
use crate::messages::AgentMessages;
use agent_hud_runtime::{
    l10n,
    replies::{HandoffStart, HandoffStarts, SessionReplies},
};
use std::{
    sync::{Arc, Weak},
    time::{Duration, Instant},
};

/// Why a handoff card's session can't be started from the sidebar.
pub(crate) fn cannot() -> String {
    l10n::text(
        "驿窗不能替你开新会话，请到 Claude 里点交接卡开始。",
        "Agent HUD can't start the session; start the handoff card in Claude.",
    )
}

/// Gives the core the host's way to start handoff cards' sessions (#617),
/// telling their sessions through `replies`; none without agent messages.
pub(crate) fn connect(backend: &mut crate::Backend, replies: &Arc<dyn SessionReplies>) {
    let starts = backend.messages.as_ref().map(|messages| {
        Arc::new(HandoffStarter {
            messages: Arc::downgrade(messages),
            replies: replies.clone(),
        }) as Arc<dyn HandoffStarts>
    });
    backend.runtime.set_handoff_starts(starts);
}

/// Starts handoff cards' sessions with the host's own senders, and tells the
/// card's session through `replies`.
pub(crate) struct HandoffStarter {
    pub(crate) messages: Weak<AgentMessages>,
    pub(crate) replies: Arc<dyn SessionReplies>,
}

impl HandoffStarts for HandoffStarter {
    fn start(&self, card: HandoffStart) -> Result<(), String> {
        let messages = self.messages.upgrade().ok_or_else(cannot)?;
        let replies = self.replies.clone();
        std::thread::Builder::new()
            .name("agenthud-handoff-start".into())
            .spawn(move || {
                let started_session = messages.start_handoff(&card);
                let words = match &started_session {
                    Ok(session) => started(&card, session),
                    Err(reason) => {
                        agent_hud_runtime::note!(
                            "Handoff card {:?} of session {}: start failed: {reason}",
                            card.title,
                            card.session
                        );
                        failed(&card, &reason)
                    }
                };
                if let Err(error) = replies.reply("claude", &card.session, &words) {
                    agent_hud_runtime::note!(
                        "Handoff card {:?}: telling session {} failed: {error}",
                        card.title,
                        card.session
                    );
                }
                if let Ok(session) = started_session {
                    again_if_logged_out(&messages, replies.as_ref(), &session);
                }
            })
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
}

/// How long a handoff's session is watched for its move into the desktop app.
const MOVE_WAIT: Duration = Duration::from_secs(180);

/// The command line PostPane starts Claude Code with may be logged out
/// (L-75) while the desktop app is not: the session's first turn then gets
/// only "please log in", and it moves into the desktop app at once. Once it
/// moved, its first words are asked for again there, so it starts working
/// with no one typing 「继续」 (#617).
fn again_if_logged_out(messages: &AgentMessages, replies: &dyn SessionReplies, session: &str) {
    let began = Instant::now();
    while began.elapsed() < MOVE_WAIT {
        std::thread::sleep(Duration::from_secs(2));
        let (moved, logged_out) = messages.handoff_state(session);
        if !moved {
            continue;
        }
        if logged_out {
            if let Err(error) = replies.reply("claude", session, AGAIN) {
                agent_hud_runtime::note!("Handoff session {session}: asking again failed: {error}");
            }
        }
        return;
    }
}

/// What a handoff's session is told when its first turn stopped on log-in.
pub(crate) const AGAIN: &str = "【驿窗】上一轮没跑起来：驿窗是用命令行里的 Claude 开的这个会话，\
     那边没登录；现在会话已在 Claude 桌面应用里，请照上面第一条消息开始做。";

/// What the card's session is told once its session started: put the card
/// away, so it is not started twice.
pub(crate) fn started(card: &HandoffStart, session: &str) -> String {
    format!(
        "【驿窗】常浩在驿窗侧栏点了交接卡「{title}」的「开始」，驿窗已在后台开出新会话 {session}，\
         第一轮停下后会出现在 Claude 桌面应用里。这张卡已经开过：请调用 dismiss_task 撤掉它，\
         不要再调用 start_session 开第二次；然后用一句话告诉常浩已在后台开始、卡已撤掉。",
        title = card.title
    )
}

/// What the card's session is told when its session could not start: the
/// card stays, to be started in Claude.
pub(crate) fn failed(card: &HandoffStart, reason: &str) -> String {
    format!(
        "【驿窗】常浩在驿窗侧栏点了交接卡「{title}」的「开始」，但驿窗没能在后台开出新会话：{reason}。\
         这张卡还留着，不要自己调用 start_session；请用一句话告诉常浩没开成和原因，\
         并请他在 Claude 桌面应用里点这张卡开始。",
        title = card.title
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card() -> HandoffStart {
        HandoffStart {
            session: "s-1".into(),
            folder: "/work/niuma-home".into(),
            title: "【交接】门 A".into(),
            words: "接着做门 A。".into(),
            worktree: false,
        }
    }

    #[test]
    fn the_cards_session_is_told_to_put_the_card_away_or_why_it_stays() {
        let told = started(&card(), "abc-123");
        assert!(told.contains("「【交接】门 A」"));
        assert!(told.contains("abc-123"));
        assert!(told.contains("dismiss_task"));
        assert!(told.contains("不要再调用 start_session"));
        let told = failed(&card(), "Claude Code refused to start a background session");
        assert!(told.contains("没能在后台开出新会话：Claude Code refused"));
        assert!(told.contains("这张卡还留着"));
        assert!(!told.contains("dismiss_task"));
    }
}
