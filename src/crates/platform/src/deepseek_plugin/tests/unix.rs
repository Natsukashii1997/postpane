//! What only a Unix folder's permissions can show: asks whose files cannot be
//! removed (#724).
use super::*;
use std::os::unix::fs::PermissionsExt;
use std::process::{Command, Stdio};

/// Lets files in `folder` be read but not removed, until dropped.
struct ReadOnly(PathBuf);

impl ReadOnly {
    fn new(folder: &Path) -> Self {
        fs::set_permissions(folder, fs::Permissions::from_mode(0o500)).unwrap();
        Self(folder.to_owned())
    }
}

impl Drop for ReadOnly {
    fn drop(&mut self) {
        let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o700));
    }
}

/// The host stops: `SESSION` says no more that it is there.
fn stop_checking_in(channel: &DeepSeekChannel) {
    let file = format!("{SESSION}.json");
    fs::remove_file(channel.directory().join("sessions").join(file)).unwrap();
}

#[test]
fn an_ask_of_a_stopped_host_goes_though_its_file_cannot() {
    let temp = tempfile::tempdir().unwrap();
    let (channel, folder, requests, observer) = watched(temp.path()); // plain directory
    let file = folder.join("q1.json");
    fs::write(&file, question_ask("q1").to_string()).unwrap();
    observer.pass();
    assert!(!plugin_waiting(&requests).is_empty());
    age_file(&file, Duration::from_secs(60));

    let kept = ReadOnly::new(&folder);
    stop_checking_in(&channel);
    observer.pass();
    assert!(file.exists());
    assert!(requests.views(crate::hooks::now_ms()).is_empty());
    assert!(plugin_waiting(&requests).is_empty());

    // The session opens again in another host: what the first one asked is
    // still over.
    check_in(&channel, SESSION);
    observer.pass();
    assert!(requests.views(crate::hooks::now_ms()).is_empty());

    // The file goes once it can.
    stop_checking_in(&channel);
    drop(kept);
    observer.pass();
    assert!(!file.exists());
}

/// Run again as a program of its own, so that what it writes to standard
/// error, the app's log, can be counted.
#[test]
fn a_file_that_cannot_be_removed_is_logged_once() {
    const ALONE: &str = "POSTPANE_TEST_ASK_FILE_STAYS";
    if std::env::var_os(ALONE).is_some() {
        let temp = tempfile::tempdir().unwrap();
        let (channel, folder, _requests, observer) = watched(temp.path()); // plain directory
        let file = folder.join("q1.json");
        fs::write(&file, question_ask("q1").to_string()).unwrap();
        age_file(&file, Duration::from_secs(60));
        let _kept = ReadOnly::new(&folder);
        stop_checking_in(&channel);
        for _ in 0..5 {
            observer.pass();
        }
        return;
    }
    let name = std::thread::current().name().unwrap().to_owned();
    let output = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", &name, "--nocapture", "--test-threads=1"])
        .env(ALONE, "1")
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert!(output.status.success());
    let log = String::from_utf8_lossy(&output.stderr);
    let lines = log.lines().filter(|line| line.contains("asks/q1.json"));
    assert_eq!(lines.count(), 1, "{log}");
}

/// No process has this id: it is past what macOS and Linux give out.
const GONE: u64 = 999_999_999;

/// `SESSION` checks in from the host `host`.
fn check_in_from(channel: &DeepSeekChannel, host: u64) {
    let file = format!("{SESSION}.json");
    fs::write(
        channel.directory().join("sessions").join(file),
        json!({"at": 1, "host": host, "channelVersion": 1}).to_string(),
    )
    .unwrap();
}

fn ask_from(id: &str, host: u64) -> String {
    let mut ask = question_ask(id);
    ask["host"] = json!(host);
    ask.to_string()
}

/// The host that asked quit; another has the session open now. Nobody takes
/// an answer to what the first one asked (#767 review P1-01).
#[test]
fn an_ask_of_a_gone_host_is_over_though_another_has_its_session() {
    let temp = tempfile::tempdir().unwrap();
    let (channel, folder, requests, observer) = watched(temp.path()); // plain directory
    check_in_from(&channel, u64::from(std::process::id()));
    let file = folder.join("q1.json");
    fs::write(&file, ask_from("q1", GONE)).unwrap();
    age_file(&file, Duration::from_secs(60));
    observer.pass();
    assert!(!file.exists());
    assert!(requests.views(crate::hooks::now_ms()).is_empty());
    assert!(plugin_waiting(&requests).is_empty());

    // So does the sweep, with no observer to do it.
    fs::write(&file, ask_from("q1", GONE)).unwrap();
    age_file(&file, 25 * HOUR);
    channel.sweep(SystemTime::now());
    assert!(!file.exists());
}

/// It was on the HUD when its host quit and the session opened elsewhere.
#[test]
fn a_card_goes_once_its_host_is_gone_and_another_has_the_session() {
    let temp = tempfile::tempdir().unwrap();
    let (channel, folder, requests, observer) = watched(temp.path()); // plain directory
    check_in_from(&channel, GONE);
    let file = folder.join("q1.json");
    fs::write(&file, ask_from("q1", GONE)).unwrap();
    age_file(&file, Duration::from_secs(60));
    observer.pass();
    assert_eq!(requests.views(crate::hooks::now_ms()).len(), 1);

    check_in_from(&channel, u64::from(std::process::id()));
    observer.pass();
    assert!(!file.exists());
    assert!(requests.views(crate::hooks::now_ms()).is_empty());
}

/// Two hosts that run at once may both have the session: the check-in names
/// the last one only, and the other one's ask still waits.
#[test]
fn an_ask_of_a_host_still_running_stays_whoever_checked_in_last() {
    let temp = tempfile::tempdir().unwrap();
    let (_channel, folder, requests, observer) = watched(temp.path()); // plain directory
    let file = folder.join("q1.json");
    fs::write(&file, ask_from("q1", u64::from(std::process::id()))).unwrap();
    age_file(&file, 25 * HOUR);
    observer.pass();
    assert!(file.exists());
    assert_eq!(requests.views(crate::hooks::now_ms()).len(), 1);
}

/// An ask can be written before its session's check-in is seen; a file dated
/// ahead of the clock gets no more grace than that (#767 review P2-02, P3-02).
#[test]
fn only_an_ask_just_written_waits_for_its_session_to_check_in() {
    let temp = tempfile::tempdir().unwrap();
    let (channel, folder, requests, observer) = watched(temp.path()); // plain directory
    stop_checking_in(&channel);
    let (new, ahead) = (folder.join("q1.json"), folder.join("q2.json"));
    fs::write(&new, question_ask("q1").to_string()).unwrap();
    fs::write(&ahead, question_ask("q2").to_string()).unwrap();
    fs::File::options()
        .write(true)
        .open(&ahead)
        .unwrap()
        .set_modified(SystemTime::now() + HOUR)
        .unwrap();
    observer.pass();
    assert!(new.exists(), "its host may be about to check in");
    assert!(!ahead.exists());
    assert!(requests.views(crate::hooks::now_ms()).is_empty());

    check_in(&channel, SESSION);
    observer.pass();
    assert_eq!(requests.views(crate::hooks::now_ms()).len(), 1);
}

/// With no session checked in, nobody waits on a file that cannot be read
/// (#767 review P3-01); with one, it may be that session's.
#[test]
fn an_old_ask_that_cannot_be_read_goes_when_no_session_is_there() {
    let temp = tempfile::tempdir().unwrap();
    let channel = DeepSeekChannel::new(temp.path().join("channel"));
    let folder = channel.directory().join("asks");
    crate::os::private_directory(&folder).unwrap();
    let file = folder.join("q1.json");
    fs::write(&file, question_ask("q1").to_string()).unwrap();
    age_file(&file, 25 * HOUR);
    fs::set_permissions(&file, fs::Permissions::from_mode(0o200)).unwrap();
    check_in(&channel, SESSION);
    channel.sweep(SystemTime::now());
    assert!(file.exists());
    stop_checking_in(&channel);
    channel.sweep(SystemTime::now());
    assert!(!file.exists());
}
