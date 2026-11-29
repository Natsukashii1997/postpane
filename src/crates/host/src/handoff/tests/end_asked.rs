//! #439: an agent session lists the handoffs still open and ends them; the
//! card says who ended each and why, and one with words on their way is
//! left as the button leaves it. #587: without the person's word the agent
//! still ends them, on its own, which settles no cap.
use super::*;

/// A second handoff, of session `s2`, failed to open.
fn failed(desk: &Desk, lines: &Fake) -> Handoff {
    let Started::Opening { handoff, .. } = desk
        .start(lines, "s2", Some("/v"), "修首页", None, "改动", false, 5)
        .unwrap()
    else {
        panic!("a first brief opens a conversation");
    };
    desk.change(|book| book.failed(&handoff.id, "打不开", 6));
    handoff
}

#[test]
fn the_open_handoffs_are_listed_with_the_session_that_began_each() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let live = opened(&desk, &lines);
    let broken = failed(&desk, &lines);
    let gone = desk
        .start(&lines, "s3", None, "旧活", None, "改动", false, 7)
        .unwrap();
    let Started::Opening { handoff: gone, .. } = gone else {
        panic!()
    };
    desk.act(&lines, &gone.id, "end", 8).unwrap();
    let listed = desk.endable(8 + 3 * 60 * 1000);
    let ids: Vec<&str> = listed.iter().map(|h| h["id"].as_str().unwrap()).collect();
    // Newest change first; the ended one not at all.
    assert_eq!(ids, [broken.id.as_str(), live.id.as_str()]);
    let first = &listed[1];
    assert_eq!(first["title"], "修登录");
    assert_eq!(first["session"], "s1");
    assert_eq!(first["client"], "claude");
    assert_eq!(first["cwd"], "/w");
    assert_eq!(listed[0]["phase"], "failed");
    assert_eq!(listed[0]["quietMinutes"], 3);
}

/// Past the wait for an answer to words delivered at 2.
const LATE: i64 = 3 + book::REPLY_WAIT_MS;

#[test]
fn without_the_person_s_word_an_agent_ends_it_on_its_own() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let live = opened(&desk, &lines);
    let broken = failed(&desk, &lines);
    // Not told, or another agent's labelled message: ended all the same,
    // said to be the agent's own doing.
    for (handoff, opener) in [
        (&live, None),
        (
            &broken,
            Some((
                Opener::Plugin("[Agent HUD · from Codex · t · m-1]\n\n结束".into()),
                2,
            )),
        ),
    ] {
        *lines.opener.borrow_mut() = opener;
        // Past the wait: no longer a review awaited (#587 review P1-02).
        let answer = desk
            .end_asked(
                &lines,
                CLAUDE,
                "s9",
                &[handoff.id.clone()],
                "回信是空的",
                LATE,
            )
            .unwrap();
        assert_eq!(answer["ended"], json!([handoff.id]));
        assert_eq!(answer["byPerson"], false);
        let book = desk.lock();
        let ended = book.get(&handoff.id).unwrap();
        assert_eq!(ended.phase, Phase::Ended);
        let last = ended.steps.last().unwrap();
        assert_eq!(
            (last.kind, last.auto, last.agent),
            (StepKind::End, false, true)
        );
        let text = last.text.as_deref().unwrap();
        assert!(text.contains("s9"), "{text}");
        assert!(
            text.contains("自行结束") || text.contains("on its own"),
            "{text}"
        );
        assert!(!text.contains("常浩") && !text.contains("person"), "{text}");
    }
    // It asked about the caller's own turn, not the handoff's session.
    assert_eq!(lines.opener_asked.borrow()[0], "claude|s9");
}

#[test]
fn the_person_s_word_ends_each_handoff_named_and_says_why_others_stay() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let live = opened(&desk, &lines);
    let broken = failed(&desk, &lines);
    let busy = desk
        .start(&lines, "s4", None, "送话中", None, "改动", false, 7)
        .unwrap();
    let Started::Opening { handoff: busy, .. } = busy else {
        panic!()
    };
    *lines.opener.borrow_mut() = Some((Opener::Person, 8));
    let sending = desk.claim(&busy.id).unwrap();
    let ids = [
        &live.id,
        &broken.id,
        &busy.id,
        &live.id,
        &"h-none".to_owned(),
    ]
    .map(|id| id.to_string())
    .to_vec();
    let answer = desk
        .end_asked(&lines, CODEX, "thread-1", &ids, " PR 已合并 ", 9)
        .unwrap();
    drop(sending);
    assert_eq!(lines.opener_asked.borrow()[0], "codex|thread-1");
    assert_eq!(answer["ended"], json!([live.id, broken.id]));
    assert_eq!(answer["byPerson"], true);
    let refused = answer["refused"].as_array().unwrap();
    assert_eq!(refused.len(), 2, "{refused:?}");
    assert_eq!(refused[0]["id"], busy.id);
    let why = refused[0]["why"].as_str().unwrap();
    assert!(
        why.contains("还在送") || why.contains("still on their way"),
        "{why}"
    );
    assert_eq!(refused[1]["id"], "h-none");
    let book = desk.lock();
    for id in [&live.id, &broken.id] {
        let ended = book.get(id).unwrap();
        assert_eq!(ended.phase, Phase::Ended);
        let last = ended.steps.last().unwrap();
        assert_eq!(
            (last.kind, last.auto, last.agent),
            (StepKind::End, false, false)
        );
        let text = last.text.as_deref().unwrap();
        assert!(
            text.contains("Codex") && text.contains("thread-1"),
            "{text}"
        );
        assert!(text.contains("常浩") || text.contains("person"), "{text}");
        assert!(
            text.ends_with(": PR 已合并") || text.ends_with("：PR 已合并"),
            "{text}"
        );
    }
    assert_ne!(book.get(&busy.id).unwrap().phase, Phase::Ended);
    drop(book);
    // Asked again, the ended ones are said to be ended already.
    let again = desk
        .end_asked(&lines, CLAUDE, "s9", &[live.id.clone()], "再来", 10)
        .unwrap();
    assert_eq!(again["ended"], json!([]));
    let why = again["refused"][0]["why"].as_str().unwrap();
    assert!(
        why.contains("已经结束") || why.contains("has ended"),
        "{why}"
    );
}

#[test]
fn a_reason_is_required() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    *lines.opener.borrow_mut() = Some((Opener::Person, 2));
    assert!(desk
        .end_asked(&lines, CLAUDE, "s9", &[handoff.id.clone()], "  ", 3)
        .is_err());
    assert!(desk
        .end_asked(&lines, CLAUDE, "s9", &[], "已合并", 3)
        .is_err());
}

/// The words `Book::person_began` tells apart as PostPane's own are the
/// words the host leaves: a trouble notice, a swipe's request.
#[test]
fn postpane_s_own_words_are_known_by_how_they_are_written() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    let notice =
        super::super::notice::notice_text(&handoff, &crate::handoff::book::Trouble::Unconfirmed);
    let swipe = super::super::launch_text("review", "L1").unwrap();
    for words in [notice, swipe] {
        let turn = (Opener::Plugin(words.clone()), 9);
        assert!(!desk.lock().person_began(Some(&turn)), "{words}");
    }
}

/// #439 review P1-01: words back go in before the book writes them down, so
/// a turn they began reads as the person's meanwhile. The session calling
/// then ends only on its own (#587): not its handoff with words on their
/// way, and the other one with no cap settled.
#[test]
fn words_on_their_way_to_the_caller_are_not_the_person_s_word() {
    let (_temp, desk) = desk();
    let desk: &'static Desk = Box::leak(Box::new(desk));
    let mut lines = Fake::default();
    let own = opened(desk, &lines);
    let other = failed(desk, &lines);
    desk.observe(
        &turn("complete", "1. 少一项\n审查出口：返修\n结论：需修改"),
        4,
    );
    let ids: &'static [String] =
        Box::leak(vec![own.id.clone(), other.id.clone()].into_boxed_slice());
    let answer: &'static RefCell<Option<Result<Value, String>>> =
        Box::leak(Box::new(RefCell::new(None)));
    lines.on_reply = Some(Box::new(move || {
        // The session took the words up: its turn begins with them, not
        // yet in the book, unlabelled as a sidebar reply.
        let caller = Fake::default();
        *caller.opener.borrow_mut() = Some((
            Opener::Plugin("ChatGPT 对「修登录」的审核意见：1. 少一项".into()),
            4,
        ));
        *answer.borrow_mut() = Some(desk.end_asked(&caller, CLAUDE, "s1", ids, "都结束", 4));
    }));
    assert!(desk.drive(&lines, 4));
    lines.on_reply = None;
    let answer = answer
        .borrow_mut()
        .take()
        .expect("asked while sending")
        .unwrap();
    assert_eq!(answer["byPerson"], false);
    assert_eq!(answer["ended"], json!([other.id]));
    assert_eq!(answer["refused"][0]["id"], own.id);
    let book = desk.lock();
    assert_ne!(book.get(&own.id).unwrap().phase, Phase::Ended);
    assert!(book.get(&other.id).unwrap().steps.last().unwrap().agent);
    // Once written down, the same words are PostPane's: on its own still.
    drop(book);
    let back = lines
        .sent
        .borrow()
        .iter()
        .find(|(how, ..)| how == "reply")
        .map(|(.., text)| text.clone())
        .unwrap();
    let caller = Fake::default();
    *caller.opener.borrow_mut() = Some((Opener::Plugin(back), 5));
    let answer = desk
        .end_asked(&caller, CLAUDE, "s1", ids, "都结束", 5)
        .unwrap();
    assert_eq!(answer["byPerson"], false);
    assert_eq!(answer["ended"], json!([own.id]));
    assert!(
        desk.lock()
            .get(&own.id)
            .unwrap()
            .steps
            .last()
            .unwrap()
            .agent
    );
}

/// #587 review P1-02: a review ChatGPT is still answering, within the wait,
/// is no agent's to end on its own: its answer would be lost. Past the wait,
/// or at the person's word, it ends.
#[test]
fn a_review_still_awaited_is_not_ended_by_an_agent_on_its_own() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let awaited = opened(&desk, &lines);
    let ids = vec![awaited.id.clone()];
    let answer = desk
        .end_asked(&lines, CLAUDE, "s9", &ids, "看着卡住了", 3)
        .unwrap();
    assert_eq!(answer["ended"], json!([]));
    assert_eq!(answer["refused"][0]["id"], awaited.id);
    let why = answer["refused"][0]["why"].as_str().unwrap();
    assert!(why.contains("ChatGPT"), "{why}");
    assert_ne!(desk.lock().get(&awaited.id).unwrap().phase, Phase::Ended);
    // At the person's word it ends.
    *lines.opener.borrow_mut() = Some((Opener::Person, 3));
    let answer = desk
        .end_asked(&lines, CLAUDE, "s9", &ids, "常浩说不要了", 4)
        .unwrap();
    assert_eq!(answer["ended"], json!([awaited.id]));
    // Another one, past the wait, ends on the agent's own.
    let (_temp, desk) = super::desk();
    let lines = Fake::default();
    let late = opened(&desk, &lines);
    let answer = desk
        .end_asked(&lines, CLAUDE, "s9", &[late.id.clone()], "等到头了", LATE)
        .unwrap();
    assert_eq!(answer["ended"], json!([late.id]), "{answer}");
}

/// #587 review P2-01: words on their way to ChatGPT for a handoff of the
/// calling session are not words to it: the person's word stands.
#[test]
fn words_on_their_way_to_chatgpt_leave_the_person_s_word_as_it_is() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let own = opened(&desk, &lines);
    let other = failed(&desk, &lines);
    let _sending = desk.claim(&own.id).unwrap();
    *lines.opener.borrow_mut() = Some((Opener::Person, 8));
    let answer = desk
        .end_asked(&lines, CLAUDE, "s1", &[other.id.clone()], "不要了", 9)
        .unwrap();
    assert_eq!(answer["byPerson"], true);
    assert_eq!(answer["ended"], json!([other.id]));
    assert!(
        !desk
            .lock()
            .get(&other.id)
            .unwrap()
            .steps
            .last()
            .unwrap()
            .agent
    );
}

/// #587 review round 2 P2-01: words back to the calling session cannot set
/// off while its turn and the book are told: a `claim_back` tried from
/// another thread meanwhile waits until the telling is done, so the turn
/// read is the turn as it stands.
#[test]
fn words_back_cannot_set_off_while_the_person_s_word_is_told() {
    use std::sync::mpsc;
    use std::time::Duration;
    let (_temp, desk) = desk();
    let desk: &'static Desk = Box::leak(Box::new(desk));
    let mut lines = Fake::default();
    let own = opened(desk, &lines);
    let other = failed(desk, &lines);
    let own_id: &'static str = Box::leak(own.id.clone().into_boxed_str());
    let raced: &'static RefCell<Option<bool>> = Box::leak(Box::new(RefCell::new(None)));
    let (go_tx, go_rx) = mpsc::channel::<()>();
    let go_rx = Box::leak(Box::new(std::sync::Mutex::new(Some(go_rx))));
    let claimer: &'static RefCell<Option<std::thread::JoinHandle<()>>> =
        Box::leak(Box::new(RefCell::new(None)));
    let locked: &'static RefCell<Option<bool>> = Box::leak(Box::new(RefCell::new(None)));
    lines.on_opener = Some(Box::new(move || {
        // The sending map is held while the turn is read (round 3: told
        // straight, not by a thread's timing).
        *locked.borrow_mut() = Some(desk.sending.try_lock().is_err());
        // A send back to the caller begins while its turn is read: its
        // thread says it is under way before it claims.
        let (started_tx, started_rx) = mpsc::channel::<()>();
        let (got_tx, got_rx) = mpsc::channel::<()>();
        let go = go_rx.lock().unwrap().take().unwrap();
        *claimer.borrow_mut() = Some(std::thread::spawn(move || {
            started_tx.send(()).unwrap();
            let held = desk.claim_back(own_id).unwrap();
            // Unheard once the telling gave up waiting for it.
            let _ = got_tx.send(());
            go.recv().unwrap();
            drop(held);
        }));
        started_rx.recv().unwrap();
        let landed = got_rx.recv_timeout(Duration::from_millis(300)).is_ok();
        *raced.borrow_mut() = Some(landed);
    }));
    *lines.opener.borrow_mut() = Some((Opener::Person, 8));
    let answer = desk
        .end_asked(&lines, CLAUDE, "s1", &[other.id.clone()], "不要了", 9)
        .unwrap();
    go_tx.send(()).unwrap();
    claimer.borrow_mut().take().unwrap().join().unwrap();
    assert_eq!(
        *locked.borrow(),
        Some(true),
        "the map let go while the turn was read"
    );
    assert_eq!(*raced.borrow(), Some(false), "words back set off midway");
    // The turn as it stood was the person's: theirs the end.
    assert_eq!(answer["byPerson"], true);
    assert_eq!(answer["ended"], json!([other.id]));
}

/// #587 review round 2 P2-02: each way a review is still awaited or no
/// longer is, as an agent's own end sees it.
#[test]
fn an_agent_s_own_end_waits_for_each_review_still_awaited() {
    const MIN: i64 = 60 * 1000;
    // The two hours at most it is waited on while writing (`REPLY_MOST_MS`).
    const MOST: i64 = 120 * MIN;
    // Read again at `at`, ChatGPT found writing.
    fn writing(desk: &Desk, id: &str, at: i64) {
        desk.change(|book| {
            let h = book.list.iter_mut().find(|h| h.id == id).unwrap();
            h.gate.rereading.at = 0;
            book.read_again(id, at, || Ok(()));
            assert!(book.reread_result(id, Some("streaming"), at));
        });
    }
    // Whether it ended; one not ended is refused as still awaited, and
    // left as it was.
    let end = |desk: &Desk, lines: &Fake, id: &str, now: i64| {
        let answer = desk
            .end_asked(lines, CLAUDE, "s9", &[id.to_owned()], "看着卡住了", now)
            .unwrap();
        let ended = answer["ended"] == json!([id]);
        if !ended {
            assert_eq!(answer["refused"][0]["id"], id, "{answer}");
            let why = answer["refused"][0]["why"].as_str().unwrap();
            assert!(why.contains("ChatGPT"), "{why}");
            assert_ne!(desk.lock().get(id).unwrap().phase, Phase::Ended);
        }
        ended
    };
    // Not yet opened: ChatGPT may be opening it still.
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let Started::Opening {
        handoff: opening, ..
    } = desk
        .start(&lines, "s1", Some("/w"), "修登录", None, "改动", false, 1)
        .unwrap()
    else {
        panic!("a first brief opens a conversation");
    };
    assert!(!end(&desk, &lines, &opening.id, 2), "opening");
    // Delivered, its answer not in: waited on, then past the wait it ends.
    let (_temp, desk) = super::desk();
    let delivered = opened(&desk, &lines);
    assert_eq!(
        desk.lock().get(&delivered.id).unwrap().phase,
        Phase::Delivered
    );
    assert!(
        !end(&desk, &lines, &delivered.id, 2 + 29 * MIN),
        "delivered"
    );
    assert!(
        end(&desk, &lines, &delivered.id, LATE),
        "delivered, waited out"
    );
    // Paused by hand: PostPane waits no more, so an agent may end it.
    let (_temp, desk) = super::desk();
    let paused = opened(&desk, &lines);
    desk.act(&lines, &paused.id, "pause", 3).unwrap();
    assert!(end(&desk, &lines, &paused.id, 4), "paused");
    // Past half an hour and writing within five minutes: waited on.
    let (_temp, desk) = super::desk();
    let long = opened(&desk, &lines);
    writing(&desk, &long.id, 2 + 28 * MIN);
    writing(&desk, &long.id, 2 + 31 * MIN);
    assert!(!end(&desk, &lines, &long.id, 2 + 35 * MIN), "writing on");
    assert!(
        !end(&desk, &lines, &long.id, 2 + 36 * MIN),
        "five minutes to the dot"
    );
    // Five minutes with no word of writing: it stopped midway.
    assert!(
        end(&desk, &lines, &long.id, 2 + 37 * MIN),
        "writing gone quiet"
    );
    // Writing still, past the two hours at most: no longer waited on.
    let (_temp, desk) = super::desk();
    let longest = opened(&desk, &lines);
    let mut at = 2 + 28 * MIN;
    while at <= 2 + MOST {
        writing(&desk, &longest.id, at);
        at += 2 * MIN;
    }
    assert!(
        !end(&desk, &lines, &longest.id, 2 + MOST),
        "within two hours"
    );
    assert!(end(&desk, &lines, &longest.id, 3 + MOST), "past two hours");
}

/// #587 review round 3 P2-02: words sent after an answer and never known to
/// have gone in (`unanswered`) keep a review awaited whatever its phase: no
/// agent ends it on its own within the wait.
#[test]
fn an_unconfirmed_pending_review_cannot_be_ended_by_an_agent_on_its_own() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let handoff = opened(&desk, &lines);
    desk.observe(
        &turn("complete", "1. 少一项\n审查出口：返修\n结论：需修改"),
        4,
    );
    assert!(desk.change(|book| book.ask_pending(
        &handoff.id,
        book::Pending {
            request: "r-again".into(),
            ..Default::default()
        }
    )));
    {
        let book = desk.lock();
        let h = book.get(&handoff.id).unwrap();
        assert!(
            !matches!(h.phase, Phase::Sending | Phase::Delivered | Phase::Working),
            "{:?}",
            h.phase
        );
        assert!(h.unanswered().is_some());
        assert!(h.halt.is_none());
    }
    let answer = desk
        .end_asked(&lines, CLAUDE, "s9", &[handoff.id.clone()], "看着卡住了", 5)
        .unwrap();
    assert_eq!(answer["ended"], json!([]));
    assert_eq!(answer["refused"][0]["id"], handoff.id);
    let why = answer["refused"][0]["why"].as_str().unwrap();
    assert!(why.contains("ChatGPT"), "{why}");
    assert_ne!(desk.lock().get(&handoff.id).unwrap().phase, Phase::Ended);
}
