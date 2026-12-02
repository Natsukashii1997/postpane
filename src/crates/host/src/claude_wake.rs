//! Running a Claude desktop session whose process stopped, in the background
//! (L-14): the desktop app reclaims idle sessions, and opening one does not
//! run it again, so words for it would wait. `claude -p --resume` takes them
//! as the session's next message, and the desktop app picks up the same
//! conversation later. Relays run words back this way (#175), and so do the
//! HUD's answers to Claude's questions (#520).
use agent_hud_runtime::l10n;
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

/// Claude Code's command line, as the MCP clients name it.
const CLAUDE_CODE: &str = "claudeCode";

/// How long whether Claude Code is signed in is taken as known.
const SIGNED_IN_FOR: Duration = Duration::from_secs(60);
/// How long `claude auth status` has to say.
const STATUS_TIME: Duration = Duration::from_secs(10);

/// Whether Claude Code can run sessions in the background now: signed in
/// (#544: signed out, every background run failed seconds later with an
/// English error). What else `run` checks is the session's own.
pub(crate) fn ready() -> Result<(), String> {
    let home = crate::mcp_clients::home()?;
    match crate::mcp_clients::executable(CLAUDE_CODE, &home) {
        Some(executable) => signed_in(&executable, &home),
        None => Ok(()),
    }
}

/// Starts Claude Code for `session` with `text` in the background, and calls
/// `done` with how the run ended, after at most `limit`. Err, before anything
/// runs, gives why it cannot run (no record, no folder, no command line, or a
/// permission mode that would ask).
pub(crate) fn run(
    session: &str,
    text: &str,
    limit: Duration,
    done: impl FnOnce(Result<(), String>) + Send + 'static,
) -> Result<(), String> {
    let (executable, home, folder, arguments) = command(session, text)?;
    std::thread::spawn(move || {
        done(crate::mcp_clients::run_client_in(
            &executable,
            &arguments,
            &home,
            &folder,
            limit,
        ))
    });
    Ok(())
}

/// How Claude Code runs a stopped desktop session in the background: the
/// desktop app's own record of it gives its folder, model, effort and
/// permission mode; nobody is there to allow a tool, so only modes that do
/// not ask may run (L-14).
fn command(session: &str, text: &str) -> Result<(PathBuf, PathBuf, PathBuf, Vec<String>), String> {
    let record = agent_hud_runtime::claude_desktop_session(session).ok_or_else(|| {
        l10n::text(
            "Claude 桌面版里找不到这个会话的记录",
            "Claude's desktop app has no record of this session",
        )
    })?;
    let folder = record["cwd"]
        .as_str()
        .map(PathBuf::from)
        .filter(|folder| folder.is_dir())
        .ok_or_else(|| {
            l10n::text(
                "这个会话的工作目录已经不在了",
                "This session's folder is gone",
            )
        })?;
    let home = crate::mcp_clients::home()?;
    let executable = crate::mcp_clients::executable(CLAUDE_CODE, &home).ok_or_else(|| {
        l10n::text(
            "这台 Mac 上找不到 Claude Code 命令行",
            "Claude Code's command line is not on this Mac",
        )
    })?;
    let arguments = wake_arguments(session, &record, text)?;
    signed_in(&executable, &home)?;
    Ok((executable, home, folder, arguments))
}

/// Whether Claude Code's command line is signed in, by `claude auth
/// status`, asked at most once a minute. Not known (an older command line,
/// no answer) counts as signed in: the run then says what is wrong itself.
fn signed_in(executable: &Path, home: &Path) -> Result<(), String> {
    static KNOWN: Mutex<Option<(Instant, bool)>> = Mutex::new(None);
    let mut known = KNOWN
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let signed = match *known {
        Some((at, signed)) if at.elapsed() < SIGNED_IN_FOR => signed,
        _ => {
            let signed =
                auth_status(executable, home).and_then(|out| logged_in(&out)) != Some(false);
            *known = Some((Instant::now(), signed));
            signed
        }
    };
    if signed {
        return Ok(());
    }
    Err(l10n::text(
        "本机 Claude Code 命令行没登录（或登录已过期），驿窗没法在后台续接；在终端带上代理跑 claude auth login 重新登录（不带代理时浏览器显示成功、命令行仍没登上），登上后驿窗自己接着续接",
        "Claude Code's command line on this Mac is signed out, so PostPane cannot run sessions in the background; run claude auth login in a terminal and PostPane carries on by itself",
    ))
}

/// What `claude auth status` printed, when it ended in time.
fn auth_status(executable: &Path, home: &Path) -> Option<String> {
    let mut command = Command::new(executable);
    crate::system::configure_client_command(&mut command);
    command
        .args(["auth", "status"])
        .current_dir(home)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if let Ok(path) = std::env::join_paths(crate::mcp_clients::paths(home)) {
        command.env("PATH", path);
    }
    let mut child = command.spawn().ok()?;
    let deadline = Instant::now() + STATUS_TIME;
    while child.try_wait().ok()?.is_none() {
        if Instant::now() >= deadline {
            crate::system::stop_client(&mut child);
            return None;
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    let mut out = String::new();
    std::io::Read::read_to_string(&mut child.stdout.take()?, &mut out).ok()?;
    Some(out)
}

/// `loggedIn` in what `claude auth status` printed.
pub(crate) fn logged_in(status: &str) -> Option<bool> {
    serde_json::from_str::<Value>(status.trim()).ok()?["loggedIn"].as_bool()
}

/// Whether a background run's error is Claude Code being signed out.
pub(crate) fn signed_out(error: &str) -> bool {
    [
        "Failed to authenticate",
        "Not logged in",
        "OAuth session expired",
        "Invalid API key",
        "Login expired",
        "Please run /login",
    ]
    .iter()
    .any(|sign| error.contains(sign))
}

/// The handoff stop shown when Claude Code cannot refresh its login.
pub(crate) fn handoff_signed_out_halt() -> String {
    l10n::text(
        "后台续接时本机 Claude Code 命令行没登录，意见没送到，自动往返停下，交还常浩；在终端带上代理跑 claude auth login 重新登录",
        "Claude Code's command line was signed out when run in the background, so the answer did not go in; left to you. Run claude auth login in a terminal",
    )
}

/// `claude -p --resume`, in the session's permission mode, model and effort.
pub(crate) fn wake_arguments(
    session: &str,
    record: &Value,
    text: &str,
) -> Result<Vec<String>, String> {
    let mode = record["permissionMode"].as_str().unwrap_or("default");
    if !matches!(mode, "auto" | "acceptEdits" | "bypassPermissions") {
        return Err(l10n::text(
            &format!("这个会话的权限模式是 {mode}，后台没人点允许，不能续接"),
            &format!("This session's permission mode is {mode}; nobody is there to allow tools in the background"),
        ));
    }
    let mut arguments = vec!["-p", "--resume", session, "--permission-mode", mode];
    for (flag, field) in [("--model", "model"), ("--effort", "effort")] {
        if let Some(value) = record[field].as_str().filter(|value| !value.is_empty()) {
            arguments.extend([flag, value]);
        }
    }
    arguments.push(text);
    Ok(arguments.into_iter().map(str::to_owned).collect())
}
