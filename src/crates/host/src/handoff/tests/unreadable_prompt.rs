//! Unreadable user turns cannot become review answers, even with known ids.
use super::*;

fn hint() -> String {
    l10n::text(
        "提问读不到（可能是附件）",
        "The prompt could not be read (possibly an attachment)",
    )
}

fn unreadable() -> Value {
    let mut message = turn("complete", "不该收下的附件回答");
    message["prompt"] = Value::Null;
    message["promptId"] = json!("p-known");
    message["messageId"] = json!("attachment-answer");
    message["unreadable"] = json!(true);
    message
}

#[test]
fn unreadable_prompt_is_not_accepted_even_when_its_id_matches() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p-known".into());
    let handoff = opened(&desk, &lines);
    assert!(
        desk.observe(&unreadable(), 3),
        "the card changes immediately"
    );
    let shown = desk.projection(4);
    assert_eq!(shown[0]["halt"], hint());
    assert_eq!(shown[0]["auto"], false);
    assert!(desk.lock().get(&handoff.id).unwrap().last_reply().is_none());
    assert!(!desk.observe(&unreadable(), 5), "no duplicate stop step");
    assert!(!desk.catch_up(&lines, 6));
    assert_eq!(replies(&lines), 0);
    // The session is told once what to do, and nothing is added after.
    assert!(desk.tell(&lines, 7));
    let told = sent_as(&lines, "reply");
    assert!(told[0].1.contains("请常浩打开"), "{}", told[0].1);
    assert!(!desk.observe(&unreadable(), 8));
    assert!(!desk.tell(&lines, 9));
}

/// The person's own attachment in that conversation, by its id (#775): it is
/// no trouble of the review's, which goes on waiting. Its own answer, when
/// that cannot be read, still stops it and is told of, once.
#[test]
fn an_unreadable_prompt_known_to_be_another_changes_nothing() {
    let (temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p-asked".into());
    let handoff = opened(&desk, &lines);
    let before = desk.lock().get(&handoff.id).unwrap().steps.len();
    assert!(!desk.observe(&unreadable(), 3));
    let waiting = desk.lock().get(&handoff.id).unwrap().clone();
    assert!(waiting.auto && waiting.in_flight() && waiting.halt.is_none());
    assert_eq!(waiting.steps.len(), before, "nothing on the card");
    assert!(!desk.tell(&lines, 4));
    let log = std::fs::read_to_string(turns_path(&temp.path().join("data"))).unwrap();
    let row: Value = serde_json::from_str(log.lines().last().unwrap()).unwrap();
    assert_eq!(row["outcome"], "unmatched");
    assert_eq!(row["promptUnreadable"], true);

    let mut own = unreadable();
    own["promptId"] = json!("p-asked");
    own["messageId"] = json!("own-answer");
    assert!(desk.observe(&own, 5));
    assert_eq!(desk.projection(6)[0]["halt"], hint());
    assert!(desk.tell(&lines, 7));
    assert_eq!(replies(&lines), 1);
    assert!(!desk.observe(&own, 8));
    assert!(!desk.tell(&lines, 9));
}

/// Another prompt's attachment adds no line to a handoff the person paused.
#[test]
fn an_unreadable_prompt_known_to_be_another_adds_nothing_to_a_pause() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p-asked".into());
    let handoff = opened(&desk, &lines);
    desk.act(&lines, &handoff.id, "pause", 3).unwrap();
    let before = desk.lock().get(&handoff.id).unwrap().steps.len();
    assert!(!desk.observe(&unreadable(), 4));
    assert_eq!(desk.lock().get(&handoff.id).unwrap().steps.len(), before);
}

/// While newer words are not known to have gone in, the last id kept is the
/// words' before them: a prompt with another id may be the newer ones.
#[test]
fn an_unreadable_prompt_may_be_the_words_not_known_to_have_gone_in() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p-asked".into());
    let Started::Opening { handoff, .. } = ruled(&desk, &lines, "s1", "L2", None, 1).unwrap()
    else {
        panic!()
    };
    let mut first = reply_as(asked(), FIX, "m1");
    first["promptId"] = json!("p-asked");
    desk.observe(&first, 3);
    desk.drive(&lines, 4);
    lines.send_fails.set(true);
    assert!(ruled(&desk, &lines, "s1", "L2", None, 5).is_err());
    lines.send_fails.set(false);
    let before = desk.lock().get(&handoff.id).unwrap().clone();
    assert!(before.unanswered().is_some());
    assert!(
        !before.auto,
        "stopped already, as not known to have gone in"
    );
    let told = replies(&lines);
    assert!(desk.observe(&unreadable(), 6));
    let kept = desk.lock().get(&handoff.id).unwrap().clone();
    // One more line on the card; why it stopped stays, and no notice goes.
    assert_eq!(kept.halt, before.halt);
    assert_eq!(kept.steps.len(), before.steps.len() + 1);
    assert!(!desk.tell(&lines, 7));
    assert_eq!(replies(&lines), told);
    assert_eq!(
        kept.steps.last().unwrap().text.as_deref(),
        Some(hint().as_str())
    );
}

/// #773 review P2-05: an older version cannot read a new `cause` and sets
/// the whole book aside, so this stop is written as a field it leaves out.
#[test]
fn the_stop_is_kept_in_a_field_an_older_version_leaves_out() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p-known".into());
    let handoff = opened(&desk, &lines);
    desk.observe(&unreadable(), 3);
    let step = desk.lock().get(&handoff.id).unwrap().steps.last().cloned();
    let kept = serde_json::to_value(step.unwrap()).unwrap();
    assert_eq!(kept["promptUnread"], true);
    assert!(kept.get("cause").is_none(), "{kept}");
}

#[test]
fn unreadable_prompt_does_not_overwrite_a_persons_pause() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    desk.act(&lines, &handoff.id, "pause", 3).unwrap();
    let halt = desk.lock().get(&handoff.id).unwrap().halt.clone();
    assert!(desk.observe(&unreadable(), 4));
    let kept = desk.lock().get(&handoff.id).unwrap().clone();
    assert_eq!(kept.halt, halt);
    assert_eq!(
        kept.steps.last().unwrap().text.as_deref(),
        Some(hint().as_str())
    );
    assert!(!kept.auto);
    assert!(!desk.observe(&unreadable(), 5));
}

#[test]
fn unreadable_own_chat_after_return_does_not_pause_the_review() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    desk.observe(&turn("complete", "审查出口：返修\n结论：需修改"), 3);
    desk.catch_up(&lines, 4);
    assert!(!desk.observe(&unreadable(), 5));
    assert!(desk.lock().get(&handoff.id).unwrap().auto);
}

#[test]
fn turn_log_has_a_unicode_prompt_fingerprint_but_no_prompt_words() {
    let (temp, desk) = desk();
    let lines = Fake::default();
    opened(&desk, &lines);
    let mut message = turn("complete", "自己的回答");
    let prompt = format!("{}尾巴", "密😀".repeat(40));
    message["prompt"] = json!(prompt);
    desk.observe(&message, 3);
    desk.observe(&message, 4);
    desk.observe(&unreadable(), 5);
    let log = std::fs::read_to_string(turns_path(&temp.path().join("data"))).unwrap();
    let rows: Vec<Value> = log
        .lines()
        .map(|s| serde_json::from_str(s).unwrap())
        .collect();
    assert_eq!(
        rows[0]["promptFingerprint"]["chars"],
        prompt.chars().count()
    );
    assert_eq!(
        rows[0]["promptFingerprint"]["headHash"]
            .as_str()
            .unwrap()
            .len(),
        16
    );
    assert_eq!(rows[0]["promptFingerprint"], rows[1]["promptFingerprint"]);
    assert!(rows[2]["promptFingerprint"]["chars"].is_null());
    assert!(rows[2]["promptUnreadable"].as_bool().unwrap());
    assert_eq!(rows[2]["outcome"], "unreadable");
    assert!(!log.contains("密😀") && !log.contains("不该收下"));
}
