//! Which listed sessions the sidebar leaves out, and why (`offSidebar`,
//! #796): only the person's own stand there. The list keeps every one, since
//! quota reading, relays, messages and the Sessions page go by all of them.
use crate::*;
use agent_hud_agents::claude::processes::ClaudeProcesses;
use agent_hud_agents::claude::{entrypoint, transcript::TabSessions, AGENT as CLAUDE};
use agent_hud_agents::codex::AGENT as CODEX;
use agent_hud_agents::naming::surfaces::{client_category, Category};
use std::{cell::RefCell, path::PathBuf};

/// A run a script or another session started: `claude -p`, `codex exec`, a
/// Codex task Claude Code's Codex plugin gave out.
const SCRIPT: &str = "script";
/// What a desktop tab held before it went on in another session.
const EARLIER: &str = "earlier";
/// A sub-agent whose session is not listed, or is off the sidebar itself.
const ORPHAN: &str = "orphan";

/// What tells the person's own sessions from the others, as last read.
pub(crate) struct Own<'a> {
    tabs: TabSessions<'a>,
    jobs: &'a claude_jobs::ClaudeJobs,
    processes: &'a ClaudeProcesses,
    inherited: &'a RefCell<HashMap<PathBuf, bool>>,
}

impl clients::claude_desktop::ClaudeDesktop {
    pub(crate) fn own(&self) -> Own<'_> {
        Own {
            tabs: self.index.tab_sessions(),
            jobs: &self.jobs,
            processes: &self.processes,
            inherited: &self.inherited,
        }
    }
}

impl Own<'_> {
    /// Why `log`, a session's main log, is not one of the person's own; None
    /// when it is. A tab the desktop app holds and a background job are,
    /// whichever client wrote last: the sidebar answers a stopped session
    /// through `claude -p --resume`. A session neither records yet is too,
    /// unless its log says a script started it.
    pub(crate) fn off(&self, log: &LogHead) -> Option<&'static str> {
        let client = log.client.as_deref().unwrap_or("");
        let category = client_category(&log.source, client).0;
        if log.source == CLAUDE.id {
            let id = log.id.as_str();
            if self.tabs.held.contains(id) || self.jobs.place(id).is_some() {
                return None;
            }
            // Unless it is taken up again on its own, as in a terminal.
            if self.tabs.earlier.contains(id) && !self.processes.holds(id) {
                return Some(EARLIER);
            }
            if category == Category::Desktop && self.inherits(log) {
                return Some(SCRIPT);
            }
        }
        // The name the plugin gives its own Codex app-server.
        let plugin = log.source == CODEX.id && client == "Claude Code";
        (category == Category::Sdk || plugin).then_some(SCRIPT)
    }

    fn inherits(&self, log: &LogHead) -> bool {
        let mut known = self.inherited.borrow_mut();
        *known
            .entry(log.path.clone())
            .or_insert_with(|| entrypoint::inherited(log.origin_path.as_ref().unwrap_or(&log.path)))
    }
}

impl AgentHudCore {
    /// Says on each of `sessions` the sidebar leaves out why it does. One
    /// stopped on the person's approval or answer stays, whoever started it.
    pub(crate) fn mark_off_sidebar(&self, sessions: &mut [Value]) {
        let own = self.claude_desktop.own();
        let mut off = HashMap::new();
        for (path, _) in self.listed_rows.iter().flat_map(|(_, listed)| &listed.rows) {
            let Some(log) = self.logs.get(path).filter(|log| !log.live.is_subagent) else {
                continue;
            };
            if let Some(why) = own.off(log) {
                off.insert((log.source.as_str(), log.id.as_str()), why);
            }
        }
        let asked = self.requests.session_attention();
        let waiting = self.requests.native_waiting_sessions();
        let waits = |source: &str, id: &str| {
            asked.get(source).is_some_and(|ids| ids.contains_key(id))
                || waiting.get(source).is_some_and(|ids| ids.contains(id))
        };
        for row in sessions.iter_mut() {
            let key = (
                row["source"].as_str().unwrap_or(""),
                row["id"].as_str().unwrap_or(""),
            );
            // A run only its hooks tell of so far, its log not read yet.
            let unread = row["logPath"].is_null()
                && row["origins"]["latest"]
                    .as_str()
                    .is_some_and(|origin| origin.starts_with("sdk:"));
            let why = off.get(&key).copied().or(unread.then_some(SCRIPT));
            if let Some(why) = why.filter(|_| !waits(key.0, key.1)) {
                row["offSidebar"] = json!(why);
            }
        }
        // A sub-agent shows under its session's row; without that row it
        // would stand there as a session of its own.
        loop {
            let shown = sessions
                .iter()
                .filter(|row| row["offSidebar"].is_null())
                .map(|row| (row["source"].clone(), row["id"].clone()))
                .collect::<HashSet<_>>();
            let mut settled = true;
            for row in sessions.iter_mut() {
                if row["offSidebar"].is_null()
                    && row["parentId"].is_string()
                    && !shown.contains(&(row["source"].clone(), row["parentId"].clone()))
                    && !waits(
                        row["source"].as_str().unwrap_or(""),
                        row["id"].as_str().unwrap_or(""),
                    )
                {
                    row["offSidebar"] = json!(ORPHAN);
                    settled = false;
                }
            }
            if settled {
                return;
            }
        }
    }
}
