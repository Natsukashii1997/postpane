//! OpenAI's desktop app on AgentHudCore. It holds Codex threads and ChatGPT
//! conversations alike, and tells other programs of neither: what the core
//! knows of them it reads from the app's own files (#796).
use crate::requests::Ticket;
use crate::{l10n, metering::date_ms, note, snapshot::wall_clock_ms, AgentHudCore};
use agent_hud_agents::chatgpt::desktop::{Conversation, Files, Stamp};
use agent_hud_agents::codex::at_work::AtWork;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const DAY: i64 = 86_400_000;
/// No list goes further back.
const KEPT: i64 = 30 * DAY;
/// A busy app can keep its files from being read: only when they have not
/// been for this long does the sidebar say so.
const PATIENCE: i64 = 60_000;
/// The server and the extension each time the end of an answer by their own
/// clock: this far apart they still tell of the same one.
const SAME_ANSWER: i64 = 60_000;

/// The ChatGPT conversations and projects that PostPane opened, by their ids.
type Ours = Box<dyn Fn() -> HashSet<String> + Send>;

#[derive(Default)]
pub(crate) struct OpenAiDesktop {
    /// The cards of the questions its Codex threads ask, by request id: which
    /// of a call's questions each lists, and the ticket that keeps the card.
    pub(crate) asks: HashMap<String, (Vec<usize>, Ticket)>,
    /// None until told, and no conversation is listed until then: PostPane's
    /// own would pass for the owner's.
    ours: Option<Ours>,
    /// The app's files as they were when all below were read.
    stamp: Option<Stamp>,
    /// The Codex threads it has a turn running in.
    at_work: AtWork,
    /// The owner's ChatGPT conversations, by id.
    conversations: Vec<Conversation>,
    /// Since when they cannot be read, and whether that is said.
    failing: Option<i64>,
    unread: bool,
    /// Moves as any of the above does that a snapshot shows.
    revision: u64,
}

impl OpenAiDesktop {
    /// The same while the snapshot shows the same of the conversations.
    pub(crate) fn fingerprint(&self, now: i64) -> (u64, usize) {
        let quiet = self
            .conversations
            .iter()
            .filter(|c| c.next_change(now).is_none())
            .count();
        (self.revision, quiet)
    }

    /// When a conversation next goes quiet with nothing new heard of it.
    pub(crate) fn next_change(&self, now: i64) -> Option<i64> {
        self.conversations
            .iter()
            .filter_map(|c| c.next_change(now))
            .min()
    }

    /// Why ChatGPT's conversations are not to be relied on, if so.
    pub(crate) fn notice(&self) -> Option<String> {
        self.unread.then(|| {
            l10n::text(
                "读不到 ChatGPT 应用里的对话，这里可能不全",
                "The ChatGPT app's conversations cannot be read; some may be missing here",
            )
        })
    }
}

impl AgentHudCore {
    /// `ours` tells which conversations and projects PostPane opened; it is
    /// asked each time the app's conversations are read.
    pub fn set_chatgpt_ours(&mut self, ours: impl Fn() -> HashSet<String> + Send + 'static) {
        self.openai_desktop.ours = Some(Box::new(ours));
        self.openai_desktop.stamp = None;
    }

    /// Reads the app's files if it wrote them since; whether what the
    /// snapshot shows of its conversations changed.
    pub(crate) fn refresh_chatgpt_app(&mut self) -> bool {
        let Some(files) = Files::beside(&self.provider_roots) else {
            return false;
        };
        let app = &mut self.openai_desktop;
        let stamp = files.stamp();
        if app.stamp == Some(stamp) {
            return false;
        }
        app.at_work = files.at_work();
        let Some(ours) = &app.ours else {
            return false;
        };
        let now = wall_clock_ms();
        let shown = app.unread;
        let mut changed = false;
        match files.read(now - KEPT, now) {
            Ok(mut read) => {
                let ours = ours();
                read.retain(|c| {
                    !ours.contains(&c.id) && c.project.as_ref().is_none_or(|p| !ours.contains(p))
                });
                read.sort_unstable_by(|a, b| a.id.cmp(&b.id));
                changed = app.conversations != read;
                app.conversations = read;
                app.stamp = Some(stamp);
                app.failing = None;
                app.unread = false;
            }
            // Read again at the next look: what was read before stands.
            Err(failure) => {
                let since = *app.failing.get_or_insert(now);
                app.unread = now - since >= PATIENCE;
                if app.unread && !shown {
                    note!("the ChatGPT app's conversations cannot be read: {failure:?}");
                }
            }
        }
        changed |= app.unread != shown;
        app.revision += u64::from(changed);
        changed
    }

    /// Tells each log whether its client itself has the session at work
    /// (`LiveLog::at_work`); whether one gone quiet stands otherwise by it.
    pub(crate) fn mark_at_work(&mut self) -> bool {
        let now = wall_clock_ms();
        let codex = self.openai_desktop.at_work.threads();
        let claude = &self.claude_desktop.processes;
        let mut changed = false;
        for log in self.logs.values_mut() {
            let at_work = match log.source.as_str() {
                "claude" => claude.busy(&log.id),
                "codex" => codex.contains(&log.id),
                _ => false,
            };
            if log.live.at_work != at_work {
                let stood = log.live.session_state(now, &log.source, None);
                log.live.at_work = at_work;
                changed |= stood != log.live.session_state(now, &log.source, None);
            }
        }
        if changed {
            self.usage_projection = None;
        }
        changed
    }

    /// The sessions of the last `days` that no log here lists, of clients
    /// switched on: those a hook tells of, and the ChatGPT app's.
    pub(crate) fn unlogged_sessions(&self, now: i64, days: i64) -> Vec<Value> {
        let mut rows = if self.hook_events.revision() == 0 {
            vec![]
        } else {
            self.hook_events
                .extra_sessions(now, days, &self.known_sessions())
        };
        for conversation in &self.openai_desktop.conversations {
            if conversation.heard() < now - days * DAY {
                continue;
            }
            let Some(row) = conversation.row(now) else {
                continue;
            };
            // The extension tells of it too, with the answer's words or as
            // it is being written: its row stands until the app knows of a
            // later turn.
            let Some(told) = rows.iter_mut().find(|told| told["id"] == row["id"]) else {
                rows.push(row);
                continue;
            };
            let at = told["lastMessageAt"].as_str().and_then(date_ms);
            if at.is_none_or(|at| {
                conversation.sent > Some(at)
                    || (told["state"] != "running" && conversation.heard() > at + SAME_ANSWER)
            }) {
                *told = row;
            }
        }
        rows.retain(|row| {
            let source = row["source"].as_str().unwrap_or("");
            self.enabled.get(source).copied().unwrap_or(true)
        });
        rows
    }
}
