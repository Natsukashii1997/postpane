//! 每日自检（#544 第 6 步；常浩 2026-11-30 定，docs/DECIDED.md）：launchd 每 5
//! 分钟跑一次 `PostPane --self-check`（`scripts/self-check-agent.sh` 装）。这条
//! 命令看常浩是不是已经连续用电脑满 10 分钟、今天跑过没有，到点就经本机工具通道
//! 请正在运行的驿窗跑一次：在 ChatGPT 项目「驿窗自检」里发一句短话、等回信、
//! 认领，顺带页面体检和脱敏快照、版本核对、汇总前一天驿窗自己停下的地方。结果写
//! `<数据目录>/self-check/<日期>.json` 和 `.md`、`postpane.log` 一行；没通过发
//! macOS 通知，下一次命令把结果打进自己的输出，自动化体检看得到。
use serde_json::Value;

#[path = "self_check/checks.rs"]
mod checks;
#[path = "self_check/gate.rs"]
mod gate;
#[cfg(target_os = "linux")]
#[path = "self_check/linux.rs"]
mod host;
#[cfg(target_os = "macos")]
#[path = "self_check/macos.rs"]
mod host;
#[cfg(target_os = "windows")]
#[path = "self_check/windows.rs"]
mod host;
#[path = "self_check/report.rs"]
mod report;
#[path = "self_check/run.rs"]
mod run;
#[cfg(test)]
#[path = "self_check/tests.rs"]
mod tests;
#[path = "self_check/versions.rs"]
mod versions;

/// The local tools method the command asks the app with.
pub(crate) const METHOD: &str = "self_check";

/// `PostPane --self-check`, run by launchd: one line said, always exit 0
/// (a skipped or waiting run is no fault).
pub(crate) fn tick() -> i32 {
    match agent_hud_runtime::local_tools_directory() {
        Ok(data) => gate::tick(&data, host::idle_seconds()),
        Err(error) => println!("{} 自检：找不到数据目录（{error}）", gate::stamp()),
    }
    0
}

/// The app's side: starts a run, unless one is going or the extension is
/// not connected; what it said goes back to the command.
pub(crate) fn start(app: &tauri::AppHandle, params: &Value) -> Result<Value, String> {
    run::start(app, params)
}
