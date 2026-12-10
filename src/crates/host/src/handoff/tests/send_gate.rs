//! #444 review round 7: words go to ChatGPT four ways — S1 a review's next
//! round, S2 a new conversation, S3 a conversation the person named, S4 the
//! ask to mend last lines — and each once judged alone whether it may go and
//! what became of it; every review round found the one that judged wrong.
//! These matrices hold the premise that all four go through the one gate
//! (`send_gate`) and the one reading after (`delivery`): a way that goes
//! around either fails its row.
use super::super::driver::hearing;
use super::*;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Mutex;
use std::time::Duration;

#[derive(Clone, Copy, Debug)]
enum Path {
    S1,
    S2,
    S3,
    S4,
}
const PATHS: [Path; 4] = [Path::S1, Path::S2, Path::S3, Path::S4];

/// The conversation each way's words go into.
fn conversation(path: Path) -> &'static str {
    match path {
        Path::S3 => "c-named",
        _ => "c-new",
    }
}

/// A handoff ready for `path`'s words to go: S1 answered with fixes asked
/// for, S4 answered with no last lines, S2 and S3 opening.
fn prepared(path: Path) -> (tempfile::TempDir, Desk, Fake, String, Option<String>) {
    let (temp, desk) = desk();
    let lines = Fake::default();
    let (id, project) = match path {
        Path::S1 | Path::S4 => {
            let handoff = opened(&desk, &lines);
            let answer = match path {
                Path::S1 => "还差一点\n审查出口：返修\n结论：需修改",
                _ => "1. 都好",
            };
            desk.observe(&turn("complete", answer), 3);
            (handoff.id, None)
        }
        Path::S2 | Path::S3 => {
            let rule = Rule {
                conversation: matches!(path, Path::S3).then(|| "c-named".to_owned()),
                ..Rule::default()
            };
            let Started::Opening { handoff, project } = desk
                .start_ruled(
                    &lines,
                    "s1",
                    Some("/w"),
                    "修登录",
                    None,
                    "改动",
                    false,
                    &rule,
                    1,
                )
                .unwrap()
            else {
                panic!("a first brief opens");
            };
            (handoff.id, project)
        }
    };
    (temp, desk, lines, id, project)
}

/// `path`'s words, made to go.
fn send(
    path: Path,
    desk: &Desk,
    lines: &Fake,
    id: &str,
    project: Option<&str>,
) -> Result<(), String> {
    match path {
        Path::S1 => desk
            .start(
                lines,
                "s1",
                Some("/w"),
                "修登录",
                Some("按意见改完"),
                "第二轮",
                false,
                4,
            )
            .map(|_| ()),
        Path::S2 | Path::S3 => desk.open(lines, id, "改动", project, || 4).map(|_| ()),
        Path::S4 => {
            desk.drive(lines, 4);
            Ok(())
        }
    }
}

/// Words that went out to ChatGPT.
fn outbound(lines: &Fake) -> usize {
    let sent = lines.sent.borrow();
    sent.iter()
        .filter(|(kind, ..)| kind == "open" || kind == "send")
        .count()
}

/// A listener held on a message (`broken`: one whose booking panics), what
/// says it began, and what lets a held one go.
fn listener(desk: &Desk, broken: bool) -> (Box<dyn Fn(&Value)>, Receiver<()>, Sender<()>) {
    let (began, begins) = channel();
    let (release, released) = channel::<()>();
    let released = Mutex::new(released);
    let hear = hearing(
        desk.listener_progress(),
        move |_| {
            began.send(()).unwrap();
            if broken {
                panic!("the listener's booking broke");
            }
            let _ = released.lock().unwrap().recv();
            false
        },
        || {},
        || {},
    );
    (Box::new(hear), begins, release)
}

/// Until the listener is known broken.
fn known_broken(desk: &Desk) {
    for _ in 0..200 {
        if desk.listener_progress().broken() {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("the listener never broke");
}

/// Before words go: a listener broken, or behind, keeps every way's words
/// from going, and says why.
#[test]
fn a_broken_or_busy_listener_keeps_all_four_ways_from_sending() {
    for path in PATHS {
        for broken in [true, false] {
            let (_temp, desk, lines, id, project) = prepared(path);
            let before = outbound(&lines);
            let (hear, begins, release) = listener(&desk, broken);
            hear(&json!({"type":"turn","phase":"start","conversation":"c-other"}));
            begins.recv_timeout(Duration::from_secs(2)).unwrap();
            if broken {
                known_broken(&desk);
            }
            let why = if broken {
                guard::listener_broken()
            } else {
                guard::listener_busy()
            };
            let result = send(path, &desk, &lines, &id, project.as_deref());
            let case = format!("{path:?} broken={broken}");
            assert_eq!(outbound(&lines), before, "{case}: nothing went");
            let handoff = desk.lock().get(&id).cloned().unwrap();
            match path {
                Path::S4 => assert!(
                    handoff
                        .steps
                        .iter()
                        .any(|s| s.text.as_deref() == Some(why.as_str())),
                    "{case}: {:#?}",
                    handoff.steps
                ),
                _ => assert_eq!(result, Err(why.clone()), "{case}"),
            }
            if matches!(path, Path::S2 | Path::S3) {
                assert_eq!(handoff.status, Status::Failed, "{case}");
            }
            assert!(!handoff.unsure(), "{case}: nothing went, nothing is unsure");
            release.send(()).ok();
            drop(hear);
        }
    }
}

/// S4 skips its own answered review but still refuses another answer being
/// written in the same conversation; changing it to `None` lets this send
/// through and makes this test fail.
#[test]
fn format_mend_waits_for_other_writing_in_its_conversation() {
    let (_temp, desk, lines, id, _) = prepared(Path::S4);
    let before = outbound(&lines);
    desk.observe(
        &json!({"type":"turn","phase":"start","conversation":"c-new","tab":1}),
        4,
    );

    desk.drive(&lines, 4);

    assert_eq!(outbound(&lines), before, "format mend was not sent");
    let handoff = desk.lock().get(&id).cloned().unwrap();
    let why = guard::writing_other();
    assert!(
        handoff
            .steps
            .iter()
            .any(|step| { step.text.as_deref() == Some(why.as_str()) }),
        "stopped for another answer: {:#?}",
        handoff.steps
    );
    assert_eq!(
        lines
            .sent
            .borrow()
            .iter()
            .filter(|(kind, ..)| kind == "reread")
            .count(),
        1,
        "the held conversation was reread"
    );
}

/// Before words go, what the extension is telling now is let finish
/// (`settle`), on every way.
#[test]
fn every_way_lets_the_channel_settle_before_its_words_go() {
    for path in PATHS {
        let (_temp, desk, lines, id, project) = prepared(path);
        lines.events.borrow_mut().clear();
        let _ = send(path, &desk, &lines, &id, project.as_deref());
        let events = lines.events.borrow();
        let went = events
            .iter()
            .rposition(|e| *e == "open" || *e == "send")
            .unwrap_or_else(|| panic!("{path:?}: nothing went: {events:?}"));
        assert_eq!(
            events.get(went.wrapping_sub(1)),
            Some(&"settle"),
            "{path:?}: {events:?}"
        );
    }
}

#[derive(Clone, Copy, Debug)]
enum After {
    /// The send itself said it was not sure the words went in.
    SendUnsure,
    /// The send said so, but the extension's earlier word was not booked.
    ListenerBehind,
    /// The send said so, and the listener broke meanwhile.
    ListenerBroken,
}

/// After words go: never known to have gone in, whichever way they went
/// and whatever made it so, the handoff is bound to its conversation, kept
/// unsure, and an answer that passes ends nothing.
#[test]
fn words_never_known_to_have_gone_in_are_bound_and_cannot_pass_on_every_way() {
    for path in PATHS {
        for after in [
            After::SendUnsure,
            After::ListenerBehind,
            After::ListenerBroken,
        ] {
            // A new conversation is opened, or not: no unsure open.
            if matches!((path, after), (Path::S2, After::SendUnsure)) {
                continue;
            }
            let (_temp, desk, mut lines, id, project) = prepared(path);
            let mut release = None;
            match after {
                After::SendUnsure => lines.send_fails.set(true),
                After::ListenerBehind | After::ListenerBroken => {
                    let broken = matches!(after, After::ListenerBroken);
                    let (hear, begins, let_go) = listener(&desk, broken);
                    release = Some(let_go);
                    let during: Box<dyn Fn()> = Box::new(move || {
                        hear(&json!({"type":"turn","phase":"start","conversation":"c-other"}));
                        begins.recv_timeout(Duration::from_secs(2)).unwrap();
                    });
                    match path {
                        Path::S2 => lines.on_open = Some(during),
                        _ => lines.on_send = Some(during),
                    }
                }
            }
            let _ = send(path, &desk, &lines, &id, project.as_deref());
            if let Some(release) = release {
                release.send(()).ok();
            }
            let case = format!("{path:?} {after:?}");
            let handoff = desk.lock().get(&id).cloned().unwrap();
            assert_eq!(handoff.status, Status::Open, "{case}");
            assert_eq!(
                handoff.chatgpt_conversation.as_deref(),
                Some(conversation(path)),
                "{case}"
            );
            assert!(handoff.unsure(), "{case}: kept unsure");
            desk.observe(
                &json!({"type":"turn","phase":"complete","conversation":conversation(path),
                        "prompt":asked(),"messageId":"m-gate",
                        "reply":"检查完成\n未决：P0 0，P1 0\n审查出口：通过\n结论：通过"}),
                6,
            );
            desk.drive(&lines, 7);
            assert_eq!(
                desk.lock().get(&id).unwrap().status,
                Status::Open,
                "{case}: a pass cannot end it"
            );
        }
    }
}

/// #444 review round 8, P1-08: PostPane books writing by conversation,
/// whichever tab of it reports: a beginning told by any tab (here 7, not
/// the one words would go into) holds a review's next round and the ask to
/// mend alike, before the extension picks a tab at all.
#[test]
fn writing_told_by_any_tab_holds_a_bound_conversations_words() {
    for path in [Path::S1, Path::S4] {
        let (_temp, desk, lines, id, project) = prepared(path);
        let before = outbound(&lines);
        desk.observe(
            &json!({"type":"turn","phase":"start","conversation":"c-new","tab":7}),
            4,
        );
        let result = send(path, &desk, &lines, &id, project.as_deref());
        let why = guard::writing_other();
        assert_eq!(outbound(&lines), before, "{path:?}: nothing went");
        match path {
            Path::S1 => assert_eq!(result, Err(why), "{path:?}"),
            _ => assert!(
                desk.lock()
                    .get(&id)
                    .unwrap()
                    .steps
                    .iter()
                    .any(|s| s.text.as_deref() == Some(why.as_str())),
                "{path:?}"
            ),
        }
    }
}

/// The gap left to #662 (since #598, not this change's): the first brief
/// into a conversation the person named is not bound to it yet, so a
/// beginning told there is only kept early (`Desk::early`), and the words
/// go. When #662 holds them, this turns round.
#[test]
fn a_named_conversations_writing_before_its_first_brief_is_not_seen_yet() {
    let (_temp, desk, lines, id, project) = prepared(Path::S3);
    let before = outbound(&lines);
    desk.observe(
        &json!({"type":"turn","phase":"start","conversation":"c-named","tab":7}),
        3,
    );
    let _ = send(Path::S3, &desk, &lines, &id, project.as_deref());
    assert_eq!(outbound(&lines), before + 1, "the first brief went (#662)");
}
