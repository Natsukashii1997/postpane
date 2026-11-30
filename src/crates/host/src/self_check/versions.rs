//! The versions a self-check compares (L-74): the extension against the
//! app, and the app installed against main.
use super::report::Finding;
use agent_hud_runtime::chatgpt::{version, Channel};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

pub(super) const VERSIONS: &str = "版本";

/// The extension against the app, and the app installed against main.
pub(super) fn versions(channel: &Channel, home: &Path) -> Finding {
    let status = channel.status();
    let reported = status["extensionVersion"].as_str();
    let wanted = version::expected();
    let extension = match version::fit(reported) {
        "same" => None,
        "older" => Some(format!(
            "插件是 {}，驿窗要 {wanted}：在 Chrome 扩展页重新加载驿窗插件",
            reported.unwrap_or("?")
        )),
        "newer" => Some(format!(
            "插件是 {}，比驿窗认的 {wanted} 新：驿窗要从 main 重新装机",
            reported.unwrap_or("?")
        )),
        _ => Some("插件没报版本".to_owned()),
    };
    let installed = installed(home);
    let mut problems: Vec<String> = extension.into_iter().collect();
    let mut notes = vec![];
    match installed {
        Installed::Unknown(why) => notes.push(why),
        Installed::Current => notes.push("装的是 main 最新".into()),
        Installed::DocsOnly(behind) => {
            notes.push(format!("比 main 落后 {behind} 个提交，都只改文档"))
        }
        Installed::Behind(behind) => problems.push(format!(
            "已装的驿窗比 main 落后 {behind} 个改了代码的提交：从 main 重新装机"
        )),
    }
    if problems.is_empty() {
        notes.insert(0, format!("插件 {wanted} 与驿窗一致"));
        Finding::new(VERSIONS, true, notes.join("，"))
    } else {
        Finding::new(VERSIONS, false, problems.join("；"))
    }
}

pub(super) enum Installed {
    Current,
    /// Behind main by this many commits, none of them under `src/`.
    DocsOnly(u64),
    /// Behind main by this many commits that change `src/`.
    Behind(u64),
    Unknown(String),
}

/// How the installed app stands against main, by the install record the
/// install script writes (`postpane/install/installed.txt`: `commit=`,
/// `worktree=`) and main as GitHub has it now.
fn installed(home: &Path) -> Installed {
    let record = home.join("Library/Application Support/postpane/install/installed.txt");
    let Ok(text) = fs::read_to_string(&record) else {
        return Installed::Unknown("没有装机记录，没比对 main".into());
    };
    let field = |key: &str| {
        text.lines()
            .find_map(|line| line.strip_prefix(key))
            .map(str::trim)
            .filter(|value| !value.is_empty())
    };
    let (Some(commit), Some(worktree)) = (field("commit="), field("worktree=")) else {
        return Installed::Unknown("装机记录里没有提交号，没比对 main".into());
    };
    let repo = main_checkout(Path::new(worktree));
    let Some(url) = git(&repo, &["remote", "get-url", "origin"]) else {
        return Installed::Unknown("找不到装机用的仓库，没比对 main".into());
    };
    let main = match crate::handoff::read_ref(&url, "refs/heads/main") {
        Ok(main) => main,
        // What git said goes to postpane.log (read_ref notes it), not the
        // result: its words (fatal, timeout) read as a fault in the
        // automation checkup though the run passed.
        Err(_) => return Installed::Unknown("没连上 GitHub，没比对 main".into()),
    };
    behind(&repo, commit, &main)
}
/// The checkout a worktree under `.claude/worktrees/` belongs to; the
/// worktree may be gone, merged and removed.
pub(super) fn main_checkout(worktree: &Path) -> PathBuf {
    let text = worktree.to_string_lossy();
    match text.find("/.claude/worktrees/") {
        Some(at) => PathBuf::from(&text[..at]),
        None => worktree.to_owned(),
    }
}
fn behind(repo: &Path, commit: &str, main: &str) -> Installed {
    if main.starts_with(commit) || commit.starts_with(main) {
        return Installed::Current;
    }
    let range = format!("{commit}..{main}");
    let count = |more: &[&str]| -> Option<u64> {
        let mut args = vec!["rev-list", "--count", range.as_str()];
        args.extend_from_slice(more);
        git(repo, &args)?.parse().ok()
    };
    match (count(&[]), count(&["--", "src"])) {
        (Some(_), Some(code)) if code > 0 => Installed::Behind(code),
        (Some(all), Some(_)) => Installed::DocsOnly(all),
        _ => Installed::Unknown(
            "本机仓库里还没有 main 最新的提交，数不出落后几个（拉一下主目录再看）".into(),
        ),
    }
}
fn git(repo: &Path, args: &[&str]) -> Option<String> {
    let output = Command::new("/usr/bin/git")
        .arg("-C")
        .arg(repo)
        .args(args)
        .output()
        .ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
}
