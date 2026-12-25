//! The desktop app's tab records (`claude-code-sessions/<org>/<account>/local_*.json`):
//! reading one, and finding the sessions the tabs hold.
use super::{uuid, ClaudeDesktopIndex};
use serde_json::Value;
use std::{collections::HashSet, fs, path::Path};

/// A desktop tab's record: its kind, its own id (`local_…`), the Claude Code
/// session it holds and those it held before, whether it is archived, the
/// reasoning effort it runs at and the account (`<organization>/<account>`)
/// whose folder holds it.
#[derive(Clone)]
pub(super) struct DesktopTab {
    pub(super) kind: &'static str,
    pub(super) id: String,
    pub(super) cli_id: String,
    prior: Vec<String>,
    pub(super) archived: bool,
    pub(super) effort: Option<String>,
    pub(super) scope: String,
}

/// The Claude Code sessions the app's tabs hold, archived ones included.
pub struct TabSessions<'a> {
    /// What a tab holds now.
    pub held: HashSet<&'a str>,
    /// What a tab held before it went on in another session (a rewind, a
    /// cleared context), and no tab holds now.
    pub earlier: HashSet<&'a str>,
}

impl ClaudeDesktopIndex {
    pub fn tab_sessions(&self) -> TabSessions<'_> {
        let tabs = || self.files.values().filter_map(|file| file.tab.as_ref());
        let held: HashSet<&str> = tabs().map(|tab| tab.cli_id.as_str()).collect();
        let earlier = tabs()
            .flat_map(|tab| &tab.prior)
            .map(String::as_str)
            .filter(|id| !held.contains(id))
            .collect();
        TabSessions { held, earlier }
    }

    /// The Claude Code session a desktop tab (`local_…`) holds, as a session
    /// link in a next step names it; None for a tab the app does not record.
    pub fn session_of_tab(&self, tab: &str) -> Option<String> {
        self.files
            .values()
            .filter_map(|file| file.tab.as_ref())
            .find(|desktop| desktop.id == tab)
            .map(|desktop| desktop.cli_id.clone())
    }
}

/// The tab a metadata file records: only its ids, the sessions it held before,
/// its archive flag and reasoning effort are read; its account is the two
/// folders above it.
pub(super) fn desktop_tab(path: &Path, kind: &'static str) -> Option<DesktopTab> {
    let stem = path.file_stem()?.to_str()?.to_owned();
    let value = serde_json::from_slice::<Value>(&fs::read(path).ok()?).ok()?;
    if value["sessionId"].as_str() != Some(stem.as_str()) {
        return None;
    }
    let cli_id = value["cliSessionId"]
        .as_str()
        .filter(|id| uuid(id))?
        .to_owned();
    let folder = |path: Option<&Path>| {
        path.and_then(Path::file_name)
            .and_then(|name| name.to_str())
            .unwrap_or("")
            .to_owned()
    };
    let account = path.parent();
    let scope = format!(
        "{}/{}",
        folder(account.and_then(Path::parent)),
        folder(account)
    );
    let effort = value["effort"]
        .as_str()
        .map(str::trim)
        .filter(|effort| !effort.is_empty())
        .map(str::to_owned);
    let prior = value["priorCliSessionIds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|id| id.as_str().filter(|id| uuid(id)).map(str::to_owned))
        .collect();
    Some(DesktopTab {
        kind,
        id: stem,
        cli_id,
        prior,
        archived: value["isArchived"] == true,
        effort,
        scope,
    })
}
