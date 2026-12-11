//! What a self-check looks at: the round trip (short words into the project,
//! the reply read and claimed), the page (#548's check and a copy of its
//! structure), and what PostPane stopped on its own in the past day
//! (docs/接力规范.md 第 5 节). The versions are in `versions.rs`.
use super::report::{self, Finding, STOPS};
use agent_hud_runtime::{
    app_log,
    chatgpt::{self as channel, Channel},
};
use chrono::{DateTime, Local, NaiveDateTime, TimeZone};
use serde_json::Value;
use std::{
    fs,
    path::Path,
    time::{Duration, Instant},
};

pub(super) const ROUND: &str = "送话往返";
pub(super) const PAGE: &str = "页面体检";

/// How long ChatGPT has to answer; past half of it the tab is read again,
/// which puts a background tab in front a moment (#410).
const ANSWER_TIME: Duration = Duration::from_secs(240);
const POLL: Duration = Duration::from_secs(2);
/// How far back the stops are gathered, and how many are shown.
const STOPS_HOURS: i64 = 24;
const STOPS_SHOWN: usize = 5;

/// Sends the day's short words into a new conversation of `project` and
/// waits for its reply to be told; the conversation, when one was opened.
pub(super) fn round(
    channel: &Channel,
    data: &Path,
    project: Option<&str>,
    date: &str,
) -> (Finding, Option<String>) {
    let Some(project) = project else {
        let text = "没设自检项目：在 <数据目录>/chatgpt/config.json 写 selfCheckProject";
        return (Finding::new(ROUND, false, text), None);
    };
    let began = Instant::now();
    let since = chrono::Utc::now().timestamp_millis();
    let text = format!("自检 {date}，只回 OK");
    let name = format!("驿窗自检 {date}");
    let request = format!("check-{date}-{since}");
    let opened = match channel.open_as(&text, Some(project), Some(&name), Some(&request)) {
        Ok(opened) => opened,
        Err(error) => {
            return (
                Finding::new(ROUND, false, format!("没能开会话送出：{error}")),
                None,
            )
        }
    };
    let Some(conversation) = opened["conversation"].as_str().map(str::to_owned) else {
        return (
            Finding::new(ROUND, false, "插件说开好了，却没给会话编号"),
            None,
        );
    };
    let sent = began.elapsed().as_secs();
    let mut read_again = false;
    while began.elapsed() < ANSWER_TIME {
        if let Some(chars) = answered(data, &conversation, since) {
            let took = began.elapsed().as_secs();
            let finding = if chars > 0 {
                Finding::new(
                    ROUND,
                    true,
                    format!("{sent} 秒送出，{took} 秒收到回信（{chars} 字）"),
                )
            } else {
                Finding::new(
                    ROUND,
                    false,
                    format!("{sent} 秒送出，{took} 秒报答完，回信却是空的"),
                )
            };
            return (finding, Some(conversation));
        }
        if !read_again && began.elapsed() > ANSWER_TIME / 2 {
            read_again = true;
            let _ = channel.reread(&conversation);
        }
        std::thread::sleep(POLL);
    }
    let text = format!(
        "{sent} 秒送出，{} 秒内没收到回信（ChatGPT 没答，或答了驿窗没读到）",
        ANSWER_TIME.as_secs()
    );
    (Finding::new(ROUND, false, text), Some(conversation))
}

/// The reply's length, once `turns.jsonl` has the conversation's turn
/// complete, told since `since`.
fn answered(data: &Path, conversation: &str, since: i64) -> Option<u64> {
    let text = fs::read_to_string(channel::folder(data).join("turns.jsonl")).ok()?;
    let lines = text
        .lines()
        .rev()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok());
    lines
        .take_while(|line| line["at"].as_i64().unwrap_or(0) >= since)
        .find(|line| line["conversation"] == conversation && line["phase"] == "complete")
        .map(|line| line["replyChars"].as_u64().unwrap_or(0))
}

/// The page check, from the tab showing `conversation`, and a copy of the
/// page's structure kept as `snapshot-<日期>.html` and `snapshot-latest.html`.
pub(super) fn page(channel: &Channel, data: &Path, conversation: &str, date: &str) -> Finding {
    let found = match channel.snapshot(conversation) {
        Ok(found) => found,
        Err(error) => return Finding::new(PAGE, false, format!("没拿到页面：{error}")),
    };
    let kept = match found["html"].as_str().filter(|html| !html.is_empty()) {
        None => "（插件没给页面副本）".to_owned(),
        Some(html) => keep_copy(data, date, html)
            .err()
            .map_or_else(String::new, |error| format!("（页面副本没存下：{error}）")),
    };
    let missing: Vec<&str> = found["missing"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(crate::chatgpt::page_part)
        .collect();
    if missing.is_empty() {
        Finding::new(PAGE, true, format!("页面认得全{kept}"))
    } else {
        let text = format!("ChatGPT 页面改版，驿窗认不出{}{kept}", missing.join("、"));
        Finding::new(PAGE, false, text)
    }
}
fn keep_copy(data: &Path, date: &str, html: &str) -> Result<(), String> {
    let folder = report::folder(data);
    report::save(
        &folder.join(format!("snapshot-{date}.html")),
        html.as_bytes(),
    )?;
    report::save(&folder.join("snapshot-latest.html"), html.as_bytes())
}

/// What PostPane stopped or gave up on by itself in the past day, from
/// `postpane.log` (and the file it last moved aside): listed, not judged.
pub(super) fn stops(data: &Path, now: DateTime<Local>) -> Finding {
    let logs = data.join(app_log::FOLDER);
    let text: String = [app_log::aside(1), app_log::FILE.to_owned()]
        .iter()
        .filter_map(|name| fs::read_to_string(logs.join(name)).ok())
        .collect::<Vec<_>>()
        .join("\n");
    let found = stopped_lines(&text, now);
    let text = if found.is_empty() {
        "过去一天没有".to_owned()
    } else {
        let shown: Vec<_> = found.iter().rev().take(STOPS_SHOWN).cloned().collect();
        format!("过去一天 {} 处，最近的：{}", found.len(), shown.join(" | "))
    };
    Finding::new(STOPS, true, text)
}
/// The lines of `text` within a day of `now` that say PostPane stopped or
/// gave up on a handoff, or that shadow reads paused, without their time.
pub(super) fn stopped_lines(text: &str, now: DateTime<Local>) -> Vec<String> {
    let since = now - chrono::Duration::hours(STOPS_HOURS);
    let marks = [
        "PostPane stopped handoff",
        "PostPane gave up on handoff",
        "Shadow read paused",
        "Shadow read resumed",
    ];
    text.lines()
        .filter(|line| marks.iter().any(|mark| line.contains(mark)))
        .filter_map(|line| {
            let time = NaiveDateTime::parse_from_str(line.get(..19)?, "%Y-%m-%d %H:%M:%S").ok()?;
            let time = Local.from_local_datetime(&time).single()?;
            (time >= since).then(|| {
                line.get(30..)
                    .unwrap_or(line)
                    .trim()
                    .chars()
                    .take(120)
                    .collect()
            })
        })
        .collect()
}
