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
const BUILD_INPUTS: &str = include_str!("../../../../tooling/postpane-build-inputs.txt");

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
    let source = std::env::current_exe().ok().and_then(|exe| {
        fs::read_to_string(exe.parent()?.join("../Resources/postpane-build.txt")).ok()
    });
    let installed = installed(home, source.as_deref());
    let mut problems: Vec<String> = extension.into_iter().collect();
    let mut notes = vec![];
    match installed {
        Installed::Unknown(why) => notes.push(why),
        Installed::Current => notes.push("装机版与 main 的构建内容一致".into()),
        Installed::NonBuildInputs(behind) => {
            notes.push(format!("main 多了 {behind} 个提交，构建输入一致"))
        }
        Installed::Behind(behind) => problems.push(format!(
            "已装的驿窗比 main 落后 {behind} 个改了代码的提交：从 main 重新装机"
        )),
        Installed::Different => problems.push("装机版与 main 的构建内容不同，核对装机记录".into()),
        Installed::Diverged => problems.push("装机版与 main 的版本历史已分叉，构建内容不同".into()),
        Installed::UnverifiedBuild(why) => problems.push(why.into()),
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
    /// Behind main by this many commits, none changing app build inputs.
    NonBuildInputs(u64),
    /// Behind main by this many commits that change the app build inputs.
    Behind(u64),
    /// The installed build has changes not on main.
    Different,
    /// Both histories have build-input changes, and their build contents differ.
    Diverged,
    /// The recorded commit does not establish what this artifact was built with.
    UnverifiedBuild(&'static str),
    Unknown(String),
}

fn field<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    text.lines()
        .find_map(|line| line.strip_prefix(key))
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

/// Use the source inside this bundle, matched to the record put there by install.sh.
fn installed(home: &Path, source: Option<&str>) -> Installed {
    let record = home.join("Library/Application Support/postpane/install/installed.txt");
    let Ok(text) = fs::read_to_string(&record) else {
        return Installed::Unknown("没有装机记录，没比对 main".into());
    };
    let Some(source) = source else {
        return Installed::UnverifiedBuild("装机版没有构建来源记录，无法确认版本");
    };
    let keys = ["commit=", "dirty=", "inputs_dirty=", "inputs_sha256="];
    let hex = |value: &str| value.bytes().all(|b| b.is_ascii_hexdigit());
    let commit = field(source, "commit=").filter(|v| matches!(v.len(), 40 | 64) && hex(v));
    let fingerprint = field(source, "inputs_sha256=").filter(|v| v.len() == 64 && hex(v));
    if commit.is_none()
        || fingerprint.is_none()
        || !matches!(field(source, "dirty="), Some("yes" | "no"))
        || keys
            .iter()
            .any(|key| field(source, key) != field(&text, key))
    {
        return Installed::UnverifiedBuild("装机记录与应用内的构建来源不一致，无法确认版本");
    }
    if field(source, "inputs_dirty=") != Some("no") {
        return Installed::UnverifiedBuild("打包时构建输入带有本地改动，无法确认与 main 一致");
    }
    let (Some(commit), Some(worktree)) = (commit, field(&text, "worktree=")) else {
        return Installed::Unknown("装机记录缺少工作目录，没比对 main".into());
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
    if commit == main {
        return Installed::Current;
    }
    // Keep embedded Markdown resources, such as the HUD's built-in skill.
    let inputs = || std::iter::once("--").chain(BUILD_INPUTS.lines());
    // A squash changes the commit history even if the build on disk matches.
    let mut diff = vec![
        "diff",
        "--name-only",
        "--no-ext-diff",
        "--no-renames",
        commit,
        main,
    ];
    diff.extend(inputs());
    let changed = git(repo, &diff).map(|files| !files.is_empty());
    let range = format!("{commit}..{main}");
    let count = |range: &str, builds_only: bool| -> Option<u64> {
        let mut args = vec!["rev-list", "--count", range];
        if builds_only {
            for input in inputs() {
                args.push(input);
            }
        }
        git(repo, &args)?.parse().ok()
    };
    if let (Some(changed), Some(main_builds)) = (changed, count(&range, true)) {
        match (changed, main_builds) {
            (false, 0) => match count(&range, false) {
                Some(all) if all > 0 => return Installed::NonBuildInputs(all),
                _ => return Installed::Current,
            },
            (false, _) => return Installed::Current,
            (true, 0) => return Installed::Different,
            (true, builds) => match count(&format!("{main}..{commit}"), true) {
                Some(0) => return Installed::Behind(builds),
                Some(_) => return Installed::Diverged,
                None => {}
            },
        }
    }
    Installed::Unknown(
        "本机仓库里还没有 main 最新的提交，数不出落后几个（拉一下主目录再看）".into(),
    )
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

#[cfg(all(test, unix))]
#[path = "versions/tests.rs"]
mod tests;
