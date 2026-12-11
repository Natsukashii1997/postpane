use super::checks::stopped_lines;
use super::gate::{news, step, State, Step};
use super::report::{self, Finding, Outcome, STOPS};
use super::versions::main_checkout;
use chrono::{Local, TimeZone};

fn at(day: u32, hour: u32, minute: u32) -> chrono::DateTime<Local> {
    Local
        .with_ymd_and_hms(2026, 11, day, hour, minute, 0)
        .unwrap()
}

#[test]
fn the_run_is_asked_once_he_has_used_the_computer_ten_minutes_on_end() {
    let mut state = State::default();
    assert_eq!(
        step(&mut state, at(30, 9, 0), Some(3.0)),
        Step::Wait("等你连续用电脑满 10 分钟（已 0 分钟）".into())
    );
    assert_eq!(
        step(&mut state, at(30, 9, 5), Some(40.0)),
        Step::Wait("等你连续用电脑满 10 分钟（已 5 分钟）".into())
    );
    // Ticks missed (the computer asleep): the use begins again, though
    // input came just before the tick.
    let mut slept = State::default();
    step(&mut slept, at(30, 7, 0), Some(1.0));
    step(&mut slept, at(30, 7, 5), Some(1.0));
    assert_eq!(
        step(&mut slept, at(30, 7, 40), Some(1.0)),
        Step::Wait("等你连续用电脑满 10 分钟（已 0 分钟）".into())
    );
    // Away long enough between two ticks: the use begins again.
    assert!(matches!(
        step(&mut state, at(30, 9, 10), Some(900.0)),
        Step::Wait(_)
    ));
    step(&mut state, at(30, 9, 15), Some(1.0));
    step(&mut state, at(30, 9, 20), Some(1.0));
    assert_eq!(step(&mut state, at(30, 9, 25), Some(1.0)), Step::Ask);
    // Started: not again that day.
    state.done = Some("2026-11-30".into());
    assert_eq!(
        step(&mut state, at(30, 10, 0), Some(1.0)),
        Step::Wait("今天已经跑过".into())
    );
    // No idle time known (no window server): never asked.
    let mut away = State::default();
    for minute in [0, 5, 10, 15] {
        assert!(matches!(
            step(&mut away, at(30, 9, minute), None),
            Step::Wait(_)
        ));
    }
}

#[test]
fn a_day_with_no_run_is_written_as_not_run_with_why() {
    // By 23:00, with why the app did not start.
    let mut state = State {
        waiting: Some("Chrome 里的驿窗插件没连上".into()),
        ..State::default()
    };
    step(&mut state, at(30, 22, 55), Some(1.0));
    assert_eq!(
        step(&mut state, at(30, 23, 0), Some(1.0)),
        Step::Missed("2026-11-30".into(), "Chrome 里的驿窗插件没连上".into())
    );
    assert_eq!(
        step(&mut state, at(30, 23, 5), Some(1.0)),
        Step::Wait("今天已经跑过".into())
    );
    // The computer asleep at 23:00: the next day's first tick says so.
    let mut asleep = State::default();
    step(&mut asleep, at(29, 18, 0), Some(1.0));
    assert_eq!(
        step(&mut asleep, at(30, 8, 0), Some(1.0)),
        Step::Missed(
            "2026-11-29".into(),
            "那天没碰上你连续用电脑满 10 分钟".into()
        )
    );
    assert!(matches!(
        step(&mut asleep, at(30, 8, 5), Some(1.0)),
        Step::Wait(_)
    ));
    // The first tick ever says nothing of the day before.
    let mut first = State::default();
    assert!(matches!(
        step(&mut first, at(30, 8, 0), Some(1.0)),
        Step::Wait(_)
    ));
}

#[test]
fn a_result_passes_only_when_everything_stands_and_says_which_did_not() {
    let stands = vec![
        Finding::new("送话往返", true, "3 秒送出，20 秒收到回信（2 字）"),
        Finding::new("页面体检", true, "页面认得全"),
        Finding::new(STOPS, true, "过去一天 2 处"),
    ];
    let passed = Outcome::of("2026-11-30", "2026-11-30 09:30", stands.clone());
    assert_eq!(passed.passed, Some(true));
    assert_eq!(
        passed.line(),
        "2026-11-30 结果通过：3 秒送出，20 秒收到回信（2 字）；页面认得全"
    );
    let mut broken = stands;
    broken[1] = Finding::new("页面体检", false, "ChatGPT 页面改版，驿窗认不出输入框");
    let failed = Outcome::of("2026-11-30", "2026-11-30 09:30", broken);
    assert_eq!(
        failed.line(),
        "2026-11-30 结果失败：页面体检：ChatGPT 页面改版，驿窗认不出输入框"
    );
}

#[test]
fn the_newest_day_kept_is_what_the_command_says_and_a_kept_day_is_not_overwritten() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path();
    assert!(report::newest(data).is_none());
    let outcome = Outcome::of(
        "2026-11-29",
        "2026-11-29 09:30",
        vec![Finding::new("版本", true, "一致")],
    );
    report::write(data, &outcome).unwrap();
    report::missed(data, "2026-11-30", "那天没碰上你连续用电脑满 10 分钟");
    assert_eq!(
        report::newest(data),
        Some((
            "2026-11-30".into(),
            "2026-11-30 结果没跑成：那天没碰上你连续用电脑满 10 分钟".into()
        ))
    );
    // A day that ran is not written over as not run.
    report::missed(data, "2026-11-29", "别的原因");
    let kept = std::fs::read_to_string(report::folder(data).join("2026-11-29.json")).unwrap();
    assert!(kept.contains("\"passed\": true"));
    assert!(report::folder(data).join("2026-11-29.md").is_file());
}

#[test]
fn the_newest_result_is_said_once_and_again_when_the_day_is_run_again() {
    let temp = tempfile::tempdir().unwrap();
    let data = temp.path();
    let mut state = State::default();
    assert_eq!(news(&mut state, report::newest(data)), None);
    let failed = Outcome::of(
        "2026-11-30",
        "2026-11-30 11:17",
        vec![Finding::new("送话往返", false, "没有找到输入框")],
    );
    report::write(data, &failed).unwrap();
    assert_eq!(
        news(&mut state, report::newest(data)),
        Some("2026-11-30 结果失败：送话往返：没有找到输入框".into())
    );
    assert_eq!(news(&mut state, report::newest(data)), None);
    // Run again the same day and passed: said, the failure no longer the
    // newest the checkup reads.
    let passed = Outcome::of(
        "2026-11-30",
        "2026-11-30 11:49",
        vec![Finding::new("送话往返", true, "8 秒送出")],
    );
    report::write(data, &passed).unwrap();
    let line = news(&mut state, report::newest(data)).unwrap();
    assert!(line.starts_with("2026-11-30 结果通过"), "{line}");
    assert_eq!(news(&mut state, report::newest(data)), None);
    // A state kept by the version before, the day alone: said once more.
    let mut old = State {
        told: Some("2026-11-30".into()),
        ..State::default()
    };
    assert_eq!(news(&mut old, report::newest(data)), Some(line));
}

#[test]
fn the_stops_of_the_past_day_are_gathered_from_the_log() {
    let log = "\
2026-11-28 08:00:00.000 +0800 PostPane stopped handoff h1: 太早了
2026-11-29 23:49:34.636 +0800 PostPane stopped handoff h1a: 送审没确认送到 ChatGPT
2026-11-30 00:04:39.746 +0800 Background Claude run failed
2026-11-30 02:44:22.417 +0800 PostPane gave up on handoff h1b: 驿窗连续 5 次没能读回
2026-11-30 03:00:00.000 +0800 Shadow read paused: chatgpt.com answered HTTP 401";
    assert_eq!(
        stopped_lines(log, at(30, 9, 0)),
        [
            "PostPane stopped handoff h1a: 送审没确认送到 ChatGPT",
            "PostPane gave up on handoff h1b: 驿窗连续 5 次没能读回",
            "Shadow read paused: chatgpt.com answered HTTP 401",
        ]
    );
}

#[test]
fn the_stops_moved_aside_with_the_log_are_gathered_too() {
    let temp = tempfile::tempdir().unwrap();
    let logs = temp.path().join("logs");
    std::fs::create_dir(&logs).unwrap();
    for (name, line) in [
        (
            "postpane.1.log",
            "2026-11-29 23:00:00.000 +0800 PostPane stopped handoff h1a: 前一份里的",
        ),
        (
            "postpane.log",
            "2026-11-30 02:00:00.000 +0800 PostPane stopped handoff h1b: 现在这份里的",
        ),
    ] {
        std::fs::write(logs.join(name), line).unwrap();
    }
    let found = super::checks::stops(temp.path(), at(30, 9, 0)).text;
    assert!(
        found.contains("2 处") && found.contains("前一份里的") && found.contains("现在这份里的"),
        "{found}"
    );
}

#[test]
fn a_worktree_is_read_as_its_checkout() {
    let checkout = std::env::temp_dir().join("w").join("postpane");
    let worktree = checkout.join(".claude").join("worktrees").join("544-x");
    assert_eq!(main_checkout(&worktree), checkout);
    assert_eq!(main_checkout(&checkout), checkout);
}
