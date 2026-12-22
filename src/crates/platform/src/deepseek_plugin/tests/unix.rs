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
