//! The app's side of a run: one at a time, only with the extension
//! connected; the checks on a thread of their own, the result kept, said in
//! `postpane.log`, and shown as a notification when it did not pass.
use super::{checks, host, report, versions};
use crate::chatgpt::ChatGpt;
use chrono::Local;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

static RUNNING: AtomicBool = AtomicBool::new(false);

pub(super) fn start(app: &tauri::AppHandle, _params: &Value) -> Result<Value, String> {
    let chatgpt = app.try_state::<ChatGpt>().ok_or("驿窗还在启动")?;
    chatgpt.channel()?;
    if !chatgpt.connected() {
        return Ok(
            json!({"started":false,"reason":"Chrome 里的驿窗插件没连上（Chrome 没开或插件没启用）"}),
        );
    }
    if RUNNING.swap(true, Ordering::AcqRel) {
        return Ok(json!({"started":false,"reason":"上一次自检还没跑完"}));
    }
    let app = app.clone();
    std::thread::spawn(move || {
        run(&app);
        RUNNING.store(false, Ordering::Release);
    });
    Ok(json!({"started":true}))
}

fn run(app: &tauri::AppHandle) {
    let now = Local::now();
    let date = super::gate::day(now);
    let (Ok(data), Ok(home)) = (
        agent_hud_runtime::local_tools_directory(),
        agent_hud_runtime::home_directory(),
    ) else {
        agent_hud_runtime::note!("PostPane self-check {date}: the data folder is not known");
        return;
    };
    let chatgpt = app.state::<ChatGpt>();
    let Ok(channel) = chatgpt.channel() else {
        return;
    };
    let project = project(&data);
    let mut findings = vec![];
    let (round, conversation) = checks::round(channel, &data, project.as_deref(), &date);
    findings.push(round);
    if let Some(conversation) = &conversation {
        findings.push(checks::page(channel, &data, conversation, &date));
        if let Err(error) = channel.checked(conversation) {
            agent_hud_runtime::note!("The self-check's conversation was not let go: {error}");
        }
    }
    findings.push(versions::versions(channel, &home));
    findings.push(checks::stops(&data, Local::now()));
    let at = Local::now().format("%Y-%m-%d %H:%M").to_string();
    let outcome = report::Outcome::of(&date, &at, findings);
    if let Err(error) = report::write(&data, &outcome) {
        agent_hud_runtime::note!(
            "PostPane self-check {date}: the result could not be kept: {error}"
        );
    }
    agent_hud_runtime::note!("PostPane self-check {}", outcome.line());
    if outcome.passed == Some(false) {
        host::notify("驿窗自检没通过", &outcome.summary);
    }
}

/// The ChatGPT project the short words go into: `selfCheckProject` in
/// `<数据目录>/chatgpt/config.json`, a project's address on chatgpt.com.
fn project(data: &std::path::Path) -> Option<String> {
    agent_hud_runtime::chatgpt::files::config(data)["selfCheckProject"]
        .as_str()
        .filter(|url| url.starts_with("https://chatgpt.com/"))
        .map(str::to_owned)
}
