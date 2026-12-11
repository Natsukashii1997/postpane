//! What only a Unix folder's permissions can show.
use super::*;
use std::os::unix::fs::PermissionsExt;

/// `runs` reads the one check-in it is asked about, not the folder: asked of
/// every question a snapshot shows, it must not cost a listing each time.
#[test]
fn a_folder_that_cannot_be_listed_still_answers_for_one_session() {
    let temp = tempfile::tempdir().unwrap();
    let channel = ClaudeChannel::new(temp.path().join("channel"));
    let now = SystemTime::now();
    check_in(&channel, SESSION, br#"{"at":1}"#);
    let folder = channel.directory().join("sessions");
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o300)).unwrap();
    let (listed, asked) = (channel.loaded(now), channel.runs(SESSION, now));
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o700)).unwrap();
    assert!(listed.is_empty() && asked);
}
