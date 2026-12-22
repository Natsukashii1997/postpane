use super::*;

#[test]
fn recovery_754_does_not_append_to_a_file_other_users_can_read() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let dir = folder(temp.path());
    crate::os::private_directory(&dir).unwrap();
    let path = dir.join("send-progress.jsonl");
    fs::write(&path, "unchanged").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
    assert!(append(&dir, &json!({"phase":"opening"})).is_err());
    assert_eq!(fs::read_to_string(path).unwrap(), "unchanged");
}
