use super::*;

/// Points the desk at a regular file so its handoff save cannot create a
/// directory or replace that file.
fn block_saves(temp: &tempfile::TempDir, desk: &mut Desk) {
    let data = temp.path().join("not-a-directory");
    std::fs::write(&data, "block saves").unwrap();
    desk.data = Some(data);
}

#[test]
fn a_sidebar_refresh_retries_a_failed_reply_save_without_a_new_event() {
    let (temp, mut desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    let data = temp.path().join("data");
    block_saves(&temp, &mut desk);
    assert!(desk.observe(&turn("complete", FIX), 4));
    assert_eq!(desk.lock().get(&handoff.id).unwrap().phase, Phase::Replied);
    assert_ne!(
        book::load(&data).get(&handoff.id).unwrap().phase,
        Phase::Replied
    );

    desk.data = Some(data.clone());
    desk.projection(5);
    assert_eq!(
        book::load(&data).get(&handoff.id).unwrap().phase,
        Phase::Replied
    );
}

#[test]
fn a_sidebar_end_is_failed_and_rolled_back_when_the_save_fails() {
    let (temp, mut desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    block_saves(&temp, &mut desk);

    let error = desk.act(&lines, &handoff.id, "end", 3).unwrap_err();

    assert!(error.contains("could not save"), "{error}");
    assert!(error.contains("did not take effect"), "{error}");
    assert_ne!(desk.lock().get(&handoff.id).unwrap().phase, Phase::Ended);
}

#[test]
fn a_sidebar_pause_is_failed_and_the_auto_round_trip_stays_on() {
    let (temp, mut desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    assert!(desk.lock().get(&handoff.id).unwrap().auto);
    block_saves(&temp, &mut desk);

    let error = desk.act(&lines, &handoff.id, "pause", 3).unwrap_err();

    assert!(error.contains("could not save"), "{error}");
    assert!(desk.lock().get(&handoff.id).unwrap().auto);
}

#[test]
fn relay_end_marks_a_failed_save_refused_and_rolls_the_handoff_back() {
    let (temp, mut desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    block_saves(&temp, &mut desk);
    *lines.opener.borrow_mut() = Some((Opener::Person, 3));

    let result = desk
        .end_asked(
            &lines,
            CLAUDE,
            "session-1",
            std::slice::from_ref(&handoff.id),
            "完成了",
            4,
        )
        .unwrap();

    assert_eq!(result["ended"], json!([]));
    let refused = result["refused"].as_array().unwrap();
    assert_eq!(refused.len(), 1);
    assert_eq!(refused[0]["id"], handoff.id);
    for item in refused {
        let why = item["why"].as_str().unwrap();
        assert!(why.contains("could not save"), "{why}");
        assert!(why.contains("did not take effect"), "{why}");
    }
    let book = desk.lock();
    assert_ne!(book.get(&handoff.id).unwrap().phase, Phase::Ended);
}

#[test]
fn a_sidebar_again_reports_uncertain_delivery_when_the_save_fails() {
    let (temp, mut desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    let old_steps = desk.lock().get(&handoff.id).unwrap().steps.len();
    block_saves(&temp, &mut desk);

    let error = desk.act(&lines, &handoff.id, "again", 3).unwrap_err();

    assert!(error.contains("may have gone back"), "{error}");
    assert!(error.contains("could not save"), "{error}");
    assert!(lines
        .sent
        .borrow()
        .iter()
        .any(|(kind, _, _)| kind == "reply"));
    let book = desk.lock();
    let current = book.get(&handoff.id).unwrap();
    assert_eq!(current.steps.len(), old_steps + 1);
    assert_eq!(current.steps.last().unwrap().kind, StepKind::Again);
}
