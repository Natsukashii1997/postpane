//! When the command asks the app to run (常浩 2026-11-30): once a day, the
//! first time he has used the computer 10 minutes on end; a run the app
//! does not start (the extension not connected, the app not open) is asked
//! again five minutes later. A day that ends with none, by 23:00 or with the
//! computer asleep, is written as not run, with why. The command's state is
//! `<数据目录>/self-check/state.json`.
use super::report;
use chrono::{DateTime, Local, Timelike};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, path::Path, time::Duration};

/// Input this recent counts as using the computer: the command runs every
/// five minutes, so a use not broken that long reads as one.
const ACTIVE_WITHIN: f64 = 300.0;
/// Ticks further apart than this (two missed) mean the computer slept.
const GAP_MS: i64 = 12 * 60 * 1000;
/// How long on end before the run.
const ACTIVE_FOR_MS: i64 = 10 * 60 * 1000;
/// From this hour on, a day with no run is written as not run.
const LAST_HOUR: u32 = 23;
/// How long the app has to say whether it started.
const ASK_TIME: Duration = Duration::from_secs(15);

#[derive(Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct State {
    /// When the person's present use began, in ms; none while away.
    pub(super) active_since: Option<i64>,
    /// The last day done with: a run started, or written as not run.
    pub(super) done: Option<String>,
    /// The last day a tick ran on.
    pub(super) seen: Option<String>,
    /// When the last tick ran, in ms: a longer gap (the computer asleep)
    /// breaks the use, whatever input came since.
    pub(super) ticked: Option<i64>,
    /// Why the app did not start a run, said if the day ends without one.
    pub(super) waiting: Option<String>,
    /// The newest result said in the command's output, as said: a day run
    /// again comes out again (#544: a run passed after one failed was not
    /// said, and the checkup kept showing the failure).
    pub(super) told: Option<String>,
}

#[derive(Debug, PartialEq)]
pub(super) enum Step {
    Wait(String),
    Ask,
    /// A day that ended with no run, and why.
    Missed(String, String),
}

pub(super) fn day(now: DateTime<Local>) -> String {
    now.format("%Y-%m-%d").to_string()
}
pub(super) fn stamp() -> String {
    Local::now().format("%Y-%m-%d %H:%M").to_string()
}

/// What a tick at `now` does, `idle` seconds after the last input.
pub(super) fn step(state: &mut State, now: DateTime<Local>, idle: Option<f64>) -> Step {
    let today = day(now);
    let ms = now.timestamp_millis();
    let gap = state.ticked.replace(ms).map_or(0, |last| ms - last);
    if gap > GAP_MS {
        state.active_since = None;
    }
    if idle.is_some_and(|idle| idle < ACTIVE_WITHIN) {
        state.active_since.get_or_insert(ms);
    } else {
        state.active_since = None;
    }
    let before = state.seen.replace(today.clone());
    if let Some(seen) = before.filter(|seen| *seen != today && state.done.as_ref() != Some(seen)) {
        return Step::Missed(seen, why_missed(state));
    }
    if state.done.as_ref() == Some(&today) {
        return Step::Wait("今天已经跑过".into());
    }
    if now.hour() >= LAST_HOUR {
        state.done = Some(today.clone());
        return Step::Missed(today, why_missed(state));
    }
    let used = state.active_since.map_or(0, |since| ms - since);
    if used < ACTIVE_FOR_MS {
        return Step::Wait(format!(
            "等你连续用电脑满 10 分钟（已 {} 分钟）",
            used / 60_000
        ));
    }
    Step::Ask
}
fn why_missed(state: &mut State) -> String {
    state
        .waiting
        .take()
        .unwrap_or_else(|| "那天没碰上你连续用电脑满 10 分钟".into())
}

/// One tick of the command: steps, asks the app when due, and says in one
/// line what it did, with the newest result not said yet.
pub(super) fn tick(data: &Path, idle: Option<f64>) {
    let path = report::folder(data).join("state.json");
    let mut state: State = fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let now = Local::now();
    let mut said = vec![];
    match step(&mut state, now, idle) {
        Step::Wait(why) => said.push(why),
        Step::Missed(day, why) => {
            report::missed(data, &day, &why);
            said.push(format!("{day} 没跑成：{why}"));
        }
        Step::Ask => match ask(data) {
            Ok(reply) if reply["started"] == true => {
                state.done = Some(day(now));
                state.waiting = None;
                said.push("已请驿窗开始今天的自检".into());
            }
            Ok(reply) => {
                let why = reply["reason"]
                    .as_str()
                    .unwrap_or("驿窗没说原因")
                    .to_owned();
                said.push(format!("这次没开始：{why}，5 分钟后再看"));
                state.waiting = Some(why);
            }
            Err(why) => {
                said.push(format!("这次没开始：{why}，5 分钟后再看"));
                state.waiting = Some(why);
            }
        },
    }
    said.extend(news(&mut state, report::newest(data)));
    if let Err(error) = report::save(
        &path,
        &serde_json::to_vec_pretty(&state).unwrap_or_default(),
    ) {
        said.push(format!("状态没存下（{error}）"));
    }
    println!("{} 自检：{}", stamp(), said.join("；"));
}

/// The newest result, when it is not the one said last.
pub(super) fn news(state: &mut State, newest: Option<(String, String)>) -> Option<String> {
    let (_, line) = newest?;
    if state.told.as_ref() == Some(&line) {
        return None;
    }
    state.told = Some(line.clone());
    Some(line)
}

/// Asks the running app to start; why not, in words for the log.
fn ask(data: &Path) -> Result<Value, String> {
    let request = json!({"id":1,"method":super::METHOD,"params":{}});
    let reply = agent_hud_runtime::local_tools::request_with_timeout(data, &request, ASK_TIME)
        .map_err(|_| "驿窗没开，或本机工具通道没开".to_owned())?;
    match reply.get("result") {
        Some(result) => Ok(result.clone()),
        None => Err(reply["error"]["message"]
            .as_str()
            .unwrap_or("驿窗没回话")
            .to_owned()),
    }
}
