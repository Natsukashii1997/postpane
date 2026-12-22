//! What the channel's sweep (`deepseek_plugin`) clears with no observer
//! running: what calls that ended and hosts that stopped left behind.
use super::*;
use crate::deepseek_plugin::DeepSeekChannel;

/// The names in `folder`, sorted.
fn names(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn asks_and_answers_a_stopped_host_left_go_after_a_day() {
    let temp = tempfile::tempdir().unwrap();
    let channel = DeepSeekChannel::new(temp.path().join("channel"));
    let folder = channel.directory().join("asks");
    crate::os::private_directory(&folder).unwrap();
    // Nobody checks in for either ask.
    for (name, text, age) in [
        ("old.json", question_ask("old").to_string(), 25 * HOUR),
        ("recent.json", question_ask("recent").to_string(), HOUR),
        ("broken.json", "{".into(), 25 * HOUR),
        ("old.answer", "\"rejected\"".into(), 25 * HOUR),
        ("recent.answer", "\"rejected\"".into(), HOUR),
    ] {
        fs::write(folder.join(name), text).unwrap();
        age_file(&folder.join(name), age);
    }
    channel.sweep(SystemTime::now());
    assert_eq!(names(&folder), ["recent.answer", "recent.json"]);
}

#[test]
fn a_note_goes_once_its_call_must_have_ended_and_a_running_one_stays() {
    let temp = tempfile::tempdir().unwrap();
    let channel = DeepSeekChannel::new(temp.path().join("channel"));
    for (host, id) in [(4242, "old"), (4242, "running"), (4243, "old")] {
        note(&channel, host, id, "get_hud", json!({}), SESSION);
    }
    let calls = channel.directory().join("calls");
    for host in ["4242", "4243"] {
        let file = calls.join(host).join("old.json");
        age_file(&file, CALL_LIFETIME + Duration::from_secs(1));
    }
    channel.sweep(SystemTime::now());
    assert_eq!(names(&calls), ["4242"], "a host with no notes goes too");
    assert_eq!(names(&calls.join("4242")), ["running.json"]);
}
