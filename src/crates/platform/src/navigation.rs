//! Only typed client-owned destinations become fixed native URL schemes. No
//! command, arbitrary URL or callback-declared host is accepted as navigation.
use agent_hud_agents::{Discovery, Os, ALL};
use serde_json::{json, Value};
mod antigravity;
#[cfg(windows)]
#[path = "navigation/antigravity_windows.rs"]
mod antigravity_host;
#[cfg(not(windows))]
#[path = "navigation/antigravity_unix.rs"]
mod antigravity_host;
mod claude_job;
pub(super) fn open_antigravity(
    home: &std::path::Path,
    id: &str,
    cwd: Option<&str>,
) -> Result<bool, String> {
    antigravity_host::open(home, id, cwd)
}
/// A Claude Code background job moves into the desktop app; false when this
/// host cannot, so the caller falls back.
pub(super) fn open_claude_job(home: &std::path::Path, target: &Value) -> Result<bool, String> {
    claude_job::open(
        home,
        target["id"].as_str().unwrap_or(""),
        target["job"].as_str().unwrap_or(""),
    )
}
pub(super) use crate::os::app_running;
fn resolve_claude_desktop_local_id(id: &str, cowork: bool) -> Option<String> {
    desktop_record(id, cowork)?["sessionId"]
        .as_str()
        .map(str::to_owned)
}
/// The Claude desktop app's record of the Code session that runs Claude
/// Code session `id` (its folder, model, effort and permission mode), when
/// exactly one unarchived record names it.
pub fn claude_desktop_session(id: &str) -> Option<Value> {
    desktop_record(id, false)
}
fn desktop_record(id: &str, cowork: bool) -> Option<Value> {
    let home = crate::os::home_dir().ok()?;
    let env = std::env::vars().collect::<crate::os::Environment>();
    record_in(&crate::os::claude_desktop_bases(&home, &env), id, cowork)
}
/// The desktop app's tab (`local_<uuid>`) that holds the Claude Code session
/// `id`, in the app's data folders `bases`.
#[cfg(test)]
fn local_id_in(bases: &[std::path::PathBuf], id: &str, cowork: bool) -> Option<String> {
    record_in(bases, id, cowork)?["sessionId"]
        .as_str()
        .map(str::to_owned)
}
/// The desktop app's record of that tab.
fn record_in(bases: &[std::path::PathBuf], id: &str, cowork: bool) -> Option<Value> {
    let folder = if cowork {
        "local-agent-mode-sessions"
    } else {
        "claude-code-sessions"
    };
    let (mut matched, mut before) = (Vec::new(), Vec::new());
    for org in bases
        .iter()
        .filter_map(|base| std::fs::read_dir(base.join(folder)).ok())
        .flat_map(|entries| entries.flatten())
    {
        let Ok(acct_dir) = std::fs::read_dir(org.path()) else {
            continue;
        };
        for acct in acct_dir.flatten() {
            let Ok(files) = std::fs::read_dir(acct.path()) else {
                continue;
            };
            for file in files.flatten() {
                let path = file.path();
                if path.extension().and_then(|s| s.to_str()) != Some("json") {
                    continue;
                }
                let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                    continue;
                };
                if !stem.strip_prefix("local_").is_some_and(uuid) {
                    continue;
                }
                let Ok(bytes) = std::fs::read(&path) else {
                    continue;
                };
                let Ok(meta) = serde_json::from_slice::<Value>(&bytes) else {
                    continue;
                };
                if meta["sessionId"].as_str() != Some(stem) || meta["isArchived"] == true {
                    continue;
                }
                // A tab that went on in a new Claude Code session keeps the
                // ones it ran before (#220); a tab running `id` now wins.
                if meta["cliSessionId"].as_str() == Some(id) {
                    matched.push((stem.to_owned(), meta));
                } else if meta["priorCliSessionIds"]
                    .as_array()
                    .is_some_and(|ids| ids.iter().any(|prior| prior.as_str() == Some(id)))
                {
                    before.push((stem.to_owned(), meta));
                }
            }
        }
    }
    if matched.is_empty() {
        matched = before;
    }
    matched.sort_by(|a, b| a.0.cmp(&b.0));
    matched.dedup_by(|a, b| a.0 == b.0);
    (matched.len() == 1)
        .then(|| matched.pop())
        .flatten()
        .map(|(_, meta)| meta)
}
/// Shows a ChatGPT conversation where it is: one the ChatGPT app holds in the
/// app, any other in its tab, which the extension brings forward. False when
/// neither does, and chatgpt.com opens in the browser.
pub(super) fn open_chatgpt(target: &Value) -> bool {
    use agent_hud_agents::chatgpt::{desktop, NAVIGATION_KIND};
    let in_app = target["kind"] == desktop::NAVIGATION_KIND;
    if !in_app && target["kind"] != NAVIGATION_KIND {
        return false;
    }
    (in_app
        && session_url(target).is_some_and(|url| crate::os::open_url_in_app(desktop::BUNDLE, &url)))
        || crate::clients::chatgpt::focus(target["id"].as_str().unwrap_or(""))
}
/// What a target with no link comes to. A Claude desktop or Cowork session
/// whose tab cannot be found is not reached by bringing the app forward.
pub(super) fn without_link(target: &Value) -> Result<bool, String> {
    if matches!(
        target["kind"].as_str(),
        Some(
            "claude-desktop"
                | "claude-desktop-session"
                | "claudeDesktopSession"
                | "claude-cowork"
                | "claude-cowork-session"
                | "claudeCoworkSession"
        )
    ) {
        return Err(agent_hud_core::l10n::text(
            "Claude 桌面里找不到这个会话的标签（可能已归档，或是 claude -p 跑出来的）",
            "The Claude desktop app has no tab for this session (archived, or a claude -p run)",
        ));
    }
    Ok(false)
}
fn uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
/// The folder of a local Cursor session (one with no cloud `bc-` id), which
/// opens in Cursor itself where the host can; its `cursor://file` link is
/// the fallback, and Cursor asks before it follows one.
pub(super) fn cursor_folder(target: &Value) -> Option<&std::path::Path> {
    if !matches!(
        target["kind"].as_str(),
        Some("cursor-agent" | "cursorAgent")
    ) || target["id"]
        .as_str()
        .is_some_and(|id| id.starts_with("bc-"))
    {
        return None;
    }
    let cwd = target["cwd"].as_str()?.trim();
    cwd.starts_with('/').then(|| std::path::Path::new(cwd))
}

pub fn session_url(target: &Value) -> Option<String> {
    session_url_on(target, crate::os::OS, crate::os::registered_url)
}
pub(super) fn app_target(discovery: &Discovery) -> Option<Value> {
    let target = json!({"kind":discovery.app_navigation?.kind});
    session_url(&target).map(|_| target)
}
fn session_url_on(target: &Value, os: Os, registered: impl Fn(&str) -> bool) -> Option<String> {
    let kind = target["kind"].as_str()?;
    if let Some(navigation) = ALL
        .iter()
        .filter_map(|agent| agent.discovery.app_navigation)
        .find(|navigation| navigation.kind == kind)
    {
        let url = navigation.url.on(os).value()?;
        return registered(url).then(|| (*url).to_owned());
    }
    let id = target["id"].as_str()?;
    match kind {
        // As Open does, the link also launches the Codex app when it is closed.
        "codex-thread" | "codexThread"
            if uuid(id)
                && (app_running("com.openai.codex")
                    || crate::os::registered_bundle("com.openai.codex")) =>
        {
            Some(format!("codex://threads/{id}"))
        }
        "claude-desktop"
        | "claude-desktop-session"
        | "claudeDesktopSession"
        | "claude-cowork"
        | "claude-cowork-session"
        | "claudeCoworkSession" => {
            let cowork = matches!(
                target["kind"].as_str(),
                Some("claude-cowork" | "claude-cowork-session" | "claudeCoworkSession")
            );
            let local_id = if id.strip_prefix("local_").is_some_and(uuid) {
                Some(id.to_owned())
            } else if uuid(id) {
                resolve_claude_desktop_local_id(id, cowork)
            } else {
                None
            }?;
            let section = if cowork { "cowork" } else { "epitaxy" };
            Some(format!("claude://claude.ai/{section}/{local_id}"))
        }
        // A cloud session opens on claude.ai, where it runs.
        "claude-cloud-session" if agent_hud_agents::claude::cloud::cloud_id(id) => {
            Some(format!("https://claude.ai/code/{id}"))
        }
        // A ChatGPT conversation opens on chatgpt.com when the extension
        // cannot bring its tab forward.
        "chatgpt-conversation" | "chatgpt-app-conversation"
            if agent_hud_agents::chatgpt::conversation_id(id) =>
        {
            Some(format!("https://chatgpt.com/c/{id}"))
        }
        // A Hermes bot's Feishu chat opens in the Feishu app by its own
        // `feishu://` applink, which brings Feishu forward. The https applink
        // goes to the default browser, where it stays behind (#198), so it
        // is only for a host without Feishu.
        "feishu-chat" if agent_hud_agents::hermes::feishu_chat_id(id) => {
            let mut url =
                reqwest::Url::parse("feishu://applink.feishu.cn/client/chat/open").ok()?;
            url.query_pairs_mut().append_pair("openChatId", id);
            if !registered(url.as_str()) {
                url = reqwest::Url::parse("https://applink.feishu.cn/client/chat/open").ok()?;
                url.query_pairs_mut().append_pair("openChatId", id);
            }
            Some(url.into())
        }
        "iterm-session" | "iTermSession" if !id.trim().is_empty() && id.len() <= 4096 => {
            let mut url = reqwest::Url::parse("iterm2:reveal").ok()?;
            url.query_pairs_mut().append_pair("sessionid", id);
            Some(url.into())
        }
        "grok-bot-agent" | "grokBotAgent"
            if !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) =>
        {
            let mut url = reqwest::Url::parse("grokbot://app/v1/agent").ok()?;
            url.query_pairs_mut().append_pair("id", id);
            Some(url.into())
        }
        // A cloud agent opens in Cursor's Agents window by its `bc-` id. Cursor
        // has no link for a local session (its composers open only through
        // internal commands), so that one opens its folder in Cursor.
        "cursor-agent" | "cursorAgent" => {
            if id.len() <= 128
                && id.starts_with("bc-")
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            {
                let mut url =
                    reqwest::Url::parse("cursor://anysphere.cursor-deeplink/agent").ok()?;
                url.query_pairs_mut().append_pair("id", id);
                return Some(url.into());
            }
            let cwd = target["cwd"].as_str()?.trim();
            if !cwd.starts_with('/') {
                return None;
            }
            let mut url = reqwest::Url::parse("cursor://file").ok()?;
            url.set_path(cwd);
            Some(url.into())
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests;
