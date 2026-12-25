//! Claude's desktop app on AgentHudCore: the questions it asks in its own
//! window, as cards, and how their answers go back.
use crate::*;
use agent_hud_agents::claude::{transcript::*, AGENT as CLAUDE, REPLIES};
use agent_hud_agents::replies::{AnswerFix, Unreachable};
use agent_hud_agents::transcript::live::DesktopAsk;

mod put_away;
mod replies;

impl crate::AgentHudCore {
    /// Gives each desktop question that would show a card, and that a
    /// checkpoint gave back without its words, its words again from its
    /// call's line, once: one whose line cannot be read is not tried again
    /// until the log changes, and has no card while its session still waits.
    pub(crate) fn reword_desktop_asks(&mut self, now: i64) {
        let unworded = self
            .logs
            .values()
            .filter(|log| log.source == CLAUDE.id && !log.gone)
            .flat_map(|log| {
                // A question, and a handoff card (#245).
                let activity = log.live.activity.as_ref();
                [
                    activity.and_then(|activity| activity.desktop_ask.as_ref()),
                    activity.and_then(|activity| activity.handoff.as_ref()),
                ]
                .into_iter()
                .flatten()
                .map(move |ask| (log, ask))
            })
            // Read again for as long as the box can be shown (#184).
            .filter(|(_, ask)| {
                !ask.is_worded() && ask.offset.is_some() && self.requests.still_held(ask.at, now)
            })
            .map(|(log, ask)| {
                (
                    log.path.clone(),
                    log.origin_path.clone().unwrap_or_else(|| log.path.clone()),
                    ask.clone(),
                )
            })
            .collect::<Vec<_>>();
        fn asked<'a>(head: &'a mut crate::LogHead, id: &str) -> Option<&'a mut DesktopAsk> {
            let activity = head.live.activity.as_mut()?;
            if activity.handoff.as_ref().is_some_and(|kept| kept.id == id) {
                return activity.handoff.as_mut();
            }
            activity.desktop_ask.as_mut().filter(|kept| kept.id == id)
        }
        for (key, file, ask) in unworded {
            let worded = reworded_desktop_ask(&file, &ask);
            let Some(head) = self.logs.get_mut(&key) else {
                continue;
            };
            match worded {
                Some(worded) => {
                    let mut read = head.clone();
                    if let Some(kept) = asked(&mut read, &ask.id) {
                        *kept = worded;
                    }
                    head.keep_words(&read);
                }
                None => {
                    if let Some(kept) = asked(head, &ask.id) {
                        kept.offset = None;
                    }
                }
            }
        }
    }
}

impl crate::AgentHudCore {
    /// Why Claude's questions are not answered here: the user turned off
    /// "Answer questions" on the Claude Code plugin's row in Settings.
    pub(crate) fn claude_answers_off(&self) -> Option<Unreachable> {
        (self.settings[REPLIES.setting] == false).then(|| {
            Unreachable::new(
                crate::l10n::text(
                    "在 Agent HUD 里回答 Claude 的提问已关闭（设置 → 智能体插件）。",
                    "Answering Claude's questions in Agent HUD is off (Settings → Agent plugins).",
                ),
                Some(AnswerFix::TurnOnAnswers),
            )
        })
    }

    /// Whether a card for `ask` in the session `session` can take its answer
    /// here; Err gives why it can only be answered in the app. An offer's
    /// buttons are the app's own actions, which no words stand for; a box
    /// needs answering on and a host that reaches its session. A handoff card
    /// needs answering on and a host that starts sessions: the sidebar's 开始
    /// has the host start the card's session itself (#617; the card's own
    /// session cannot, #292).
    pub(crate) fn desktop_ask_way(
        &self,
        session: &str,
        ask: &DesktopAsk,
    ) -> Result<(), Unreachable> {
        if ask.kind == "offer" {
            return Err(Unreachable::new(
                crate::l10n::text(
                    "它的按钮只能在 Claude 窗口里用。",
                    "Its buttons work only in Claude's own window.",
                ),
                None,
            ));
        }
        if let Some(off) = self.claude_answers_off() {
            return Err(off);
        }
        if ask.kind == "handoff" {
            return match self.claude_desktop.starts {
                Some(_) => Ok(()),
                None => Err(Unreachable::new(super::handoff_start::cannot_start(), None)),
            };
        }
        match &self.session_replies {
            Some(replies) => replies.reaches(CLAUDE.id, session),
            None => Err(Unreachable::new(
                crate::l10n::text(
                    "Agent HUD 不能把回答发进 Claude 会话。",
                    "Agent HUD can't send answers into Claude sessions.",
                ),
                None,
            )),
        }
    }

    /// The backlog's 「停止」 for a session with no question left waiting
    /// (#563): `words` go into session `id` the way an answer does, and a
    /// stopped Claude process is run again by the host to take them; a
    /// refusal keeps the row with the host's reason.
    pub(crate) fn tell_session(&self, params: &Value) -> Result<Value, String> {
        let id = params["id"].as_str().ok_or("Session ID is required")?;
        let source = params["source"].as_str().unwrap_or(CLAUDE.id);
        let words = params["words"]
            .as_str()
            .filter(|words| !words.trim().is_empty())
            .ok_or("Words are required")?;
        if let Some(off) = self.claude_answers_off() {
            return Err(off.note);
        }
        let replies = self.session_replies.as_ref().ok_or_else(|| {
            crate::l10n::text(
                "Agent HUD 不能把话发进这个会话。",
                "Agent HUD can't send words into this session.",
            )
        })?;
        replies.reply(source, id, words)?;
        Ok(json!({"kind":"ack"}))
    }

    /// Gives the answer to the Claude desktop app's question `id`, if it is
    /// one, before its card goes: the words go into its session through the
    /// host, and a refusal leaves the card waiting with the host's reason.
    /// Answered or put away, its question has no card again while it stands.
    pub(crate) fn answer_desktop_ask(
        &mut self,
        id: &str,
        decision: &Value,
        now: i64,
    ) -> Result<(), String> {
        let Some((key, _)) = self.claude_desktop.asks.get(id) else {
            return Ok(());
        };
        let key = key.clone();
        let view = self.requests.checked(id, decision, now)?;
        if view["badge"] == "START" {
            if decision["kind"] == "answer" {
                self.start_handoff(&view)?;
            }
        } else if let Some(words) = desktop_ask_words(&view, decision) {
            if let Some(off) = self.claude_answers_off() {
                return Err(off.note);
            }
            let replies = self.session_replies.as_ref().ok_or_else(|| {
                crate::l10n::text(
                    "Agent HUD 不能把回答发进 Claude 会话。",
                    "Agent HUD can't send answers into Claude sessions.",
                )
            })?;
            replies.reply(
                CLAUDE.id,
                view["sessionId"].as_str().unwrap_or_default(),
                &words,
            )?;
        }
        self.claude_desktop.settled.insert(key);
        if let Some(database) = &self.database {
            if let Err(error) = put_away::keep(database, &self.claude_desktop.settled) {
                note!("Questions put away could not be kept: {error}");
            }
        }
        Ok(())
    }
}

/// What the Claude desktop app knows that its logs don't say: its sessions
/// and archive, its scheduled jobs, and the questions it asks in its own window.
#[derive(Default)]
pub(crate) struct ClaudeDesktop {
    pub(crate) index: ClaudeDesktopIndex,
    pub(crate) jobs: crate::claude_jobs::ClaudeJobs,
    /// Claude Code's process registry: which sessions' processes have gone.
    pub(crate) processes: agent_hud_agents::claude::processes::ClaudeProcesses,
    /// The cards of the app's questions, by request id: the question's key
    /// (its session and call) and the ticket that keeps the card answerable.
    pub(crate) asks: HashMap<String, (String, crate::requests::Ticket)>,
    /// The keys of questions answered or put away on the HUD or a phone: no
    /// card comes back for them, answerable or not, while they stand, nor
    /// after a relaunch (`put_away`).
    pub(crate) settled: HashSet<String>,
    /// The turns whose words were looked for in their logs since the launch,
    /// each by its log and when it ended.
    pub(crate) reread: HashSet<(std::path::PathBuf, i64)>,
    /// The keys of questions whose session the host has reached since they
    /// were asked: their cards stay answerable while they stand.
    pub(crate) reached: HashSet<String>,
    /// The keys of next steps folded into another session's card: they stay
    /// away once that card is answered, while they stand (2026-11-28).
    pub(crate) forwarded: HashSet<String>,
    /// The host's way to start a handoff card's session (#617).
    pub(crate) starts: Option<std::sync::Arc<dyn crate::replies::HandoffStarts>>,
    /// Whether each log that names the desktop app and no tab holds inherited
    /// that name (`entrypoint::inherited`), as first read (#796).
    pub(crate) inherited: std::cell::RefCell<HashMap<std::path::PathBuf, bool>>,
}

impl ClaudeDesktop {
    /// As a launch finds it, with the questions put away before.
    pub(crate) fn opened(database: Option<&rusqlite::Connection>) -> Self {
        Self {
            settled: database.map(put_away::read).unwrap_or_default(),
            ..Self::default()
        }
    }

    /// Reads what changes without a log changing: the desktop app's archive
    /// and tabs, and which sessions' processes have gone (#251). True when
    /// either changed.
    pub(crate) fn refresh(
        &mut self,
        provider_roots: &[(std::path::PathBuf, &'static str)],
    ) -> bool {
        let index = self.index.refresh(provider_roots);
        let now = chrono::Utc::now().timestamp_millis();
        self.processes.refresh(provider_roots, now) || index
    }
}

/// A Claude Code session whose process has gone since its last event is
/// idle, with nothing waiting on the user: what it waited for will not come.
pub(crate) fn settle_ended(
    session: &mut Value,
    processes: &agent_hud_agents::claude::processes::ClaudeProcesses,
) {
    let last = session["liveFacts"]["lastEventAt"]
        .as_str()
        .or(session["updatedAt"].as_str())
        .and_then(crate::metering::date_ms);
    if session["source"] != "claude"
        || !session["id"]
            .as_str()
            .is_some_and(|id| processes.ended(id, last))
    {
        return;
    }
    session["state"] = json!("idle");
    if let Some(facts) = session["liveFacts"].as_object_mut() {
        facts.insert("requests".to_owned(), json!([]));
        facts.remove("attention");
    }
}
