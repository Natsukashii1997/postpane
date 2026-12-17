//! #669 (2026-12-11, handoff h1a26495611404): the machine slept while
//! ChatGPT wrote. The half the page had was taken as the answer; PostPane's
//! ask to mend its last lines was drawn as a prompt, so known as gone in,
//! and never went; its answer was waited for, and the whole answer, read
//! since, was an older prompt's. The same answer longer sets the first
//! right and counts once; words found not to be there did not go.
use super::*;
use crate::handoff::book::MEND_AGAIN_MS;

const HALF: &str = "## 审查结论（初步）\n1. 首次读取失败会污染已读记录";
const WHOLE: &str = "## 审查结论（初步）\n1. 首次读取失败会污染已读记录\n其余没有问题\n审查出口：返修\n结论：需修改";

/// A finished turn of `message` answering prompt `prompt_id`.
fn answered(reply: &str, message: &str, prompt_id: &str) -> Value {
    json!({"type":"turn","phase":"complete","conversation":"c-new","reply":reply,
        "messageId":message,"prompt":"x","promptId":prompt_id,"tab":1})
}
/// A read again that found the newest prompt on the page to be `prompt_id`.
fn read(outcome: &str, prompt_id: &str) -> Value {
    json!({"type":"reread","conversation":"c-new","outcome":outcome,"promptId":prompt_id})
}
fn found(request: &str, outcome: &str) -> Value {
    json!({"type":"found","conversation":"c-new","request":request,"outcome":outcome})
}
fn kept(desk: &Desk) -> Handoff {
    desk.lock().list.last().cloned().unwrap()
}
fn kind_count(handoff: &Handoff, kind: StepKind) -> usize {
    handoff.steps.iter().filter(|s| s.kind == kind).count()
}

// An old extension can report a disconnected page before 'opened' reaches
// the listener. Even convincing last lines are not a completed review.
#[test]
fn cut_754_before_opening_is_not_saved_for_catch_up() {
    let (temp, desk) = desk();
    let desk = std::rc::Rc::new(desk);
    let listener = desk.clone();
    let lines = Fake {
        asked_as: RefCell::new(Some("p1".into())),
        on_open: Some(Box::new(move || {
            let mut cut = answered("审查出口：通过\n结论：通过", "m1", "p1");
            cut["prompt"] = json!(asked());
            cut["cut"] = json!(true);
            assert!(!listener.observe(&cut, 2));
        })),
        ..Default::default()
    };
    let handoff = opened(&desk, &lines);
    let data = temp.path().join("data");
    desk.drive(&lines, 3);
    assert!(lines.prompts.borrow().is_empty());
    assert_eq!(kind_count(&kept(&desk), StepKind::Reply), 0);
    assert_eq!(book::archived(&data, &handoff.id, 1), None);
    // The first reliable read of this same message is the only answer.
    let mut whole = answered(WHOLE, "m1", "p1");
    whole["reread"] = json!(true);
    assert!(desk.observe(&whole, 4));
    assert!(!desk.observe(&whole, 5));
    desk.drive(&lines, 6);
    assert_eq!(
        book::archived(&data, &handoff.id, 1).as_deref(),
        Some(WHOLE)
    );
    assert_eq!(kind_count(&kept(&desk), StepKind::Reply), 1);
    assert_eq!(sent_as(&lines, "reply").len(), 1);
    assert!(sent_as(&lines, "reply")[0].1.contains("其余没有问题"));
}

#[test]
fn cut_754_does_not_evict_a_good_early_answer() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    let Started::Opening { handoff, .. } = desk
        .start(&lines, "s1", None, "t", None, "brief", false, 1)
        .unwrap()
    else {
        panic!()
    };
    let mut whole = answered(WHOLE, "m1", "p1");
    whole["prompt"] = json!("brief");
    assert!(!desk.observe(&whole, 2));
    let mut cut = answered(HALF, "m2", "p2");
    cut["cut"] = json!(true);
    cut["conversation"] = json!("other");
    for _ in 0..EARLY_KEPT {
        assert!(!desk.observe(&cut, 3));
    }
    desk.open(&lines, &handoff.id, "brief", None, || 4).unwrap();
    assert_eq!(kept(&desk).answer(), WHOLE);
}

#[test]
fn cut_754_after_opening_neither_ends_the_turn_nor_overwrites_a_full_answer() {
    let (temp, desk) = desk();
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p1".into());
    let handoff = opened(&desk, &lines);
    let data = temp.path().join("data");
    let start = json!({"type":"turn","phase":"start","conversation":"c-new","promptId":"p1"});
    desk.observe(&start, 3);
    let mut cut = answered(HALF, "m1", "p1");
    cut["cut"] = json!(true);
    assert!(!desk.observe(&cut, 4));
    assert!(kept(&desk).writing(4));
    assert_eq!(book::archived(&data, &handoff.id, 1), None);
    let mut whole = answered(WHOLE, "m1", "p1");
    whole["cut"] = json!(false);
    assert!(desk.observe(&whole, 5));
    assert!(!kept(&desk).writing(5));
    cut["reply"] = json!(format!("{WHOLE}\n过期残文"));
    assert!(!desk.observe(&cut, 6));
    assert_eq!(
        book::archived(&data, &handoff.id, 1).as_deref(),
        Some(WHOLE)
    );
    desk.drive(&lines, 7);
    let sent = sent_as(&lines, "reply");
    assert_eq!(sent.len(), 1);
    assert!(sent[0].1.contains("其余没有问题"));
    assert!(!sent[0].1.contains("过期残文"));
}

/// A review asked as prompt p1, its first half taken at 3 as answer m1, and
/// the ask to mend it gone, as far as was known, as prompt p2 at 4.
fn halved(desk: &Desk, lines: &Fake) -> Handoff {
    *lines.asked_as.borrow_mut() = Some("p1".into());
    let handoff = opened(desk, lines);
    desk.lock().asked_as(&handoff.id, Some("p1"));
    assert!(desk.observe(&answered(HALF, "m1", "p1"), 3));
    *lines.asked_as.borrow_mut() = Some("p2".into());
    assert!(desk.drive(lines, 4));
    let handoff = kept(desk);
    assert_eq!(handoff.phase, Phase::Delivered);
    assert_eq!(
        handoff.last_asked().unwrap().asked_id.as_deref(),
        Some("p2")
    );
    handoff
}

#[test]
fn the_same_answer_longer_sets_the_half_right_and_counts_once() {
    let (temp, desk) = desk();
    let lines = Fake::default();
    let handoff = halved(&desk, &lines);
    // Read again after its page was loaded anew.
    assert!(desk.observe(&answered(WHOLE, "m1", "p1"), 5));
    let after = kept(&desk);
    assert_eq!(after.counted(), 1, "one review");
    assert_eq!(kind_count(&after, StepKind::Reply), 1);
    let reply = after.last_reply().unwrap();
    assert_eq!(reply.text.as_deref(), Some(WHOLE));
    assert_eq!(reply.verdict, Some(book::Verdict::Revise));
    let said = after.steps.last().unwrap().text.clone().unwrap_or_default();
    assert!(
        said.contains(&HALF.chars().count().to_string())
            && said.contains(&WHOLE.chars().count().to_string()),
        "{said}"
    );
    // Kept whole too, and sent back: nothing is asked of ChatGPT for it.
    let data = temp.path().join("data");
    assert_eq!(
        book::archived(&data, &handoff.id, 1).as_deref(),
        Some(WHOLE)
    );
    desk.drive(&lines, 6);
    let back = sent_as(&lines, "reply");
    assert_eq!(back.len(), 1);
    assert!(back[0].1.contains("其余没有问题"), "{}", back[0].1);
    assert_eq!(kept(&desk).phase, Phase::Returned);
    // Told again, or shorter: nothing more.
    assert!(!desk.observe(&answered(WHOLE, "m1", "p1"), 7));
    assert!(!desk.observe(&answered(HALF, "m1", "p1"), 8));
    let longer = format!("{WHOLE}\n（又写了一句）");
    assert!(
        !desk.observe(&answered(&longer, "m1", "p1"), 9),
        "gone back already"
    );
}

#[test]
fn a_half_set_right_after_the_round_trip_stopped_goes_back_all_the_same() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    let late = 5 + book::REPLY_WAIT_MS;
    assert!(desk.late(late));
    // As on 2026-12-11: stopped, then given up on, each on its card.
    desk.observe(
        &json!({"type":"reread","conversation":"c-new","outcome":"changed","missing":["answers"]}),
        late + 1,
    );
    desk.observe(
        &json!({"type":"reread","conversation":"c-new","outcome":"changed","missing":["answers"]}),
        late + 2,
    );
    assert!(desk.observe(&answered(WHOLE, "m1", "p1"), late + 3));
    desk.drive(&lines, late + 4);
    let back = sent_as(&lines, "reply");
    assert_eq!(back.len(), 1, "{back:?}");
    assert!(back[0].1.contains("其余没有问题"));
    assert!(
        !kept(&desk).auto,
        "what comes next is the person's, as late"
    );
}

#[test]
fn a_mending_drawn_but_not_there_did_not_go_and_is_asked_once_more() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    let request = lines.requests.borrow().last().unwrap().clone();
    let now = 4 + 3 * 60 * 1000;
    assert!(
        !desk.observe(&found(&request, "absent"), now - 1),
        "no look was asked for: an earlier one's word, come late"
    );
    // The newest prompt is the review's: the ask to mend may not be there.
    desk.observe(&read("told", "p1"), now);
    assert_eq!(kept(&desk).phase, Phase::Delivered, "not known yet");
    desk.reread(&lines, now + 1);
    assert_eq!(
        sent_as(&lines, "find"),
        [("c-new".to_owned(), request.clone())]
    );
    assert_eq!(lines.afters.borrow().last().unwrap().as_deref(), Some("p1"));
    // Not told: nothing changes, and it is not looked for again by itself.
    assert!(!desk.observe(&found(&request, "unread"), now + 2));
    desk.reread(&lines, now + 3);
    assert_eq!(sent_as(&lines, "find").len(), 1);
    // The next read finds the same, and it is looked for again.
    desk.observe(&read("told", "p1"), now + 3);
    desk.reread(&lines, now + 3);
    assert_eq!(sent_as(&lines, "find").len(), 2);
    assert!(desk.observe(&found(&request, "absent"), now + 4));
    let after = kept(&desk);
    assert_eq!(after.phase, Phase::Replied, "its answer is not waited for");
    assert!(after.auto && !after.unsure());
    assert!(desk.drive(&lines, now + 4 + MEND_AGAIN_MS));
    assert_eq!(lines.requests.borrow().len(), 2, "asked once more");
    // Nor there the second time: it stops, saying it did not go.
    let second = lines.requests.borrow().last().unwrap().clone();
    let now = now + 4 + MEND_AGAIN_MS;
    desk.observe(&read("told", "p1"), now + 1);
    desk.reread(&lines, now + 2);
    assert_eq!(lines.afters.borrow().last().unwrap().as_deref(), Some("p1"));
    assert!(desk.observe(&found(&second, "absent"), now + 3));
    let after = kept(&desk);
    assert!(!after.auto && !after.unsure());
    let halt = after.halt.clone().unwrap_or_default();
    assert!(
        halt.contains("两次都没发出去") || halt.contains("did not go, twice"),
        "{halt}"
    );
    desk.drive(&lines, now + 4);
    assert_eq!(sent_as(&lines, "reply").len(), 1, "the answer goes back");
    assert_eq!(lines.requests.borrow().len(), 2, "no third");
}

#[test]
fn a_mending_that_is_there_after_all_is_waited_on() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    let request = lines.requests.borrow().last().unwrap().clone();
    desk.observe(&read("told", "p1"), 5);
    desk.reread(&lines, 6);
    assert!(!desk.observe(&found(&request, "there"), 7));
    assert_eq!(kept(&desk).phase, Phase::Delivered);
    assert!(desk.observe(&answered("审查出口：返修\n结论：需修改", "m2", "p2"), 8));
    assert_eq!(kept(&desk).counted(), 1);
}

#[test]
fn only_an_earlier_prompt_of_postpanes_as_the_newest_raises_the_doubt() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    // The words' own; one of Changhao's, asked after them; one being
    // answered: a page writing may not have drawn its prompt yet.
    for page in [
        read("waiting", "p2"),
        read("waiting", "his"),
        read("streaming", "p1"),
    ] {
        desk.observe(&page, 5);
        desk.reread(&lines, 6);
        assert!(sent_as(&lines, "find").is_empty(), "{page}");
    }
}

#[test]
fn a_review_drawn_but_not_there_did_not_go_and_may_be_sent_again() {
    let (_temp, desk) = desk_of(5);
    let lines = Fake::default();
    *lines.asked_as.borrow_mut() = Some("p1".into());
    ruled(&desk, &lines, "s1", "L2", None, 1).unwrap();
    assert!(desk.observe(&answered(FIX, "m1", "p1"), 3));
    desk.drive(&lines, 4);
    *lines.asked_as.borrow_mut() = Some("p2".into());
    assert!(ruled(&desk, &lines, "s1", "L2", None, 5).is_ok());
    let before = kept(&desk);
    assert_eq!(before.phase, Phase::Delivered);
    lines.sent.borrow_mut().clear();
    let request = lines.requests.borrow().last().unwrap().clone();
    desk.observe(&read("told", "p1"), 200_000);
    desk.reread(&lines, 200_001);
    assert_eq!(sent_as(&lines, "find").len(), 1);
    assert!(desk.observe(&found(&request, "absent"), 200_002));
    let after = kept(&desk);
    assert_eq!(after.phase, Phase::Returned, "as before it was asked");
    assert_eq!(after.rounds, before.rounds - 1);
    assert!(after.auto && !after.unsure());
    assert!(!desk.late(200_002 + book::REPLY_WAIT_MS), "not waited for");
    // The session hears so, once, and the same words go again.
    assert!(desk.tell(&lines, 200_003));
    let told = sent_as(&lines, "reply");
    assert!(
        told.len() == 1 && told[0].1.contains("查明没送到"),
        "{told:?}"
    );
    assert!(!desk.tell(&lines, 200_004));
    *lines.asked_as.borrow_mut() = Some("p3".into());
    assert!(matches!(
        ruled(&desk, &lines, "s1", "L2", None, 5),
        Ok(Started::Sent {
            repeated: false,
            ..
        })
    ));
}

#[test]
fn a_page_that_could_not_be_loaded_again_is_said_so_when_the_wait_ends() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    halved(&desk, &lines);
    desk.reread(&lines, 4 + 3 * 60 * 1000);
    desk.observe(&read("stale", "p2"), 5 + 3 * 60 * 1000);
    assert!(desk.late(5 + book::REPLY_WAIT_MS));
    let halt = kept(&desk).halt.unwrap_or_default();
    assert!(
        halt.contains("断过线") || halt.contains("lost its connection"),
        "{halt}"
    );
}

/// #699 (2026-12-12, handoff h1a2655f290108): a tab in a minimized window
/// drew the conversation only up to an earlier round, so reads again found
/// an earlier prompt of the handoff's, answered, as the newest. The words
/// had gone in; their answer was never drawn. It waited its half hour and
/// stopped saying ChatGPT went quiet. As an answer not drawn (#457): two
/// reads in a row leave it to the person, saying opening the tab takes it.
mod behind {
    use super::*;
    use crate::handoff::undrawn::undrawn_halt;

    /// A review answered as prompt p1 and gone back; the next gone in at 5
    /// with no id known, as the page had not drawn it.
    pub(super) fn asked_unseen(desk: &Desk, lines: &Fake) -> String {
        *lines.asked_as.borrow_mut() = Some("p1".into());
        ruled(desk, lines, "s1", "L2", None, 1).unwrap();
        assert!(desk.observe(&answered(FIX, "m1", "p1"), 3));
        desk.drive(lines, 4);
        *lines.asked_as.borrow_mut() = None;
        assert!(ruled(desk, lines, "s1", "L2", None, 5).is_ok());
        let handoff = kept(desk);
        assert_eq!(handoff.phase, Phase::Delivered);
        assert_eq!(handoff.last_asked().unwrap().asked_id, None);
        lines.requests.borrow().last().unwrap().clone()
    }

    #[test]
    fn reads_finding_an_earlier_round_as_the_newest_leave_it_to_the_person() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        // The words are there: the page is behind, not they absent.
        desk.observe(&found(&request, "there"), 200_002);
        assert!(kept(&desk).auto, "once may be passing");
        desk.observe(&read("told", "p1"), 320_000);
        let after = kept(&desk);
        assert!(!after.auto);
        assert_eq!(after.halt.as_deref(), Some(undrawn_halt().as_str()));
        assert!(!desk.late(200_000 + book::REPLY_WAIT_MS), "said once");
    }

    #[test]
    fn words_found_absent_meanwhile_are_not_taken_for_a_page_behind() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        assert!(desk.observe(&found(&request, "absent"), 200_002));
        desk.observe(&read("told", "p1"), 320_000);
        let after = kept(&desk);
        assert!(after.auto && after.halt.is_none(), "{:?}", after.halt);
    }

    /// Review round 1 P1-01: only a page that told an answer is behind. One
    /// still waiting, or one ChatGPT broke off, says something else.
    #[test]
    fn only_an_answer_told_of_an_earlier_round_is_a_page_behind() {
        for outcome in ["waiting", "failed", "unloaded", "stale"] {
            let (_temp, desk) = desk_of(5);
            let lines = Fake::default();
            let request = asked_unseen(&desk, &lines);
            desk.observe(&read(outcome, "p1"), 200_000);
            desk.reread(&lines, 200_001);
            desk.observe(&found(&request, "there"), 200_002);
            desk.observe(&read(outcome, "p1"), 320_000);
            let after = kept(&desk);
            assert_ne!(
                after.halt.as_deref(),
                Some(undrawn_halt().as_str()),
                "{outcome}"
            );
        }
    }

    /// Round 1 P2-01: a read while the look for the words is out does not
    /// count; words found absent later are told as not sent, never as an
    /// answer not drawn.
    #[test]
    fn a_read_before_the_look_answers_waits_for_it() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        desk.observe(&read("told", "p1"), 320_000);
        assert!(kept(&desk).auto, "the look is out");
        desk.reread(&lines, 320_001);
        assert!(desk.observe(&found(&request, "absent"), 320_002));
        let after = kept(&desk);
        assert!(after.auto && after.halt.is_none(), "{:?}", after.halt);
    }

    /// Round 1 P3-01: Changhao asking on in the conversation is not a page
    /// behind: his prompt is none of the handoff's.
    #[test]
    fn his_own_prompt_as_the_newest_is_not_a_page_behind() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        asked_unseen(&desk, &lines);
        for now in [200_000, 320_000, 440_000] {
            desk.observe(&read("told", "his"), now);
        }
        let after = kept(&desk);
        assert!(after.auto && after.halt.is_none(), "{:?}", after.halt);
    }

    /// Round 2 P1-02: a look that could not read the page settles nothing:
    /// the words are not known to be there, so the page is not known to be
    /// behind them. Reads go on looking; the half hour still holds.
    #[test]
    fn a_look_that_could_not_read_lets_nothing_count() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        for (at, look) in [(200_000, 1), (320_000, 2), (440_000, 3)] {
            desk.observe(&read("told", "p1"), at);
            desk.reread(&lines, at + 1);
            assert_eq!(sent_as(&lines, "find").len(), look, "looked for again");
            desk.observe(&found(&request, "unread"), at + 2);
        }
        let after = kept(&desk);
        assert!(after.auto && after.halt.is_none(), "{:?}", after.halt);
    }

    /// Round 3 P1-03: two looks for the same words may be out at once, and
    /// their answers come in any order. Found there, they stay there: an
    /// answer of absent coming after does not take the round back.
    #[test]
    fn found_there_they_stay_there_whatever_comes_after() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        desk.observe(&read("told", "p1"), 320_000);
        desk.reread(&lines, 320_001);
        assert_eq!(sent_as(&lines, "find").len(), 2, "two looks out");
        let before = kept(&desk);
        desk.observe(&found(&request, "there"), 320_002);
        assert!(!desk.observe(&found(&request, "absent"), 320_003));
        let after = kept(&desk);
        assert_eq!(after.phase, Phase::Delivered, "not taken back");
        assert_eq!(after.rounds, before.rounds);
        assert!(after.auto);
        // Still behind it: the next read counts on.
        desk.observe(&read("told", "p1"), 440_000);
        desk.observe(&read("told", "p1"), 560_000);
        assert_eq!(kept(&desk).halt.as_deref(), Some(undrawn_halt().as_str()));
    }

    /// #701 (round 4 P1-04): the other order. An earlier look's absent comes
    /// late, after a later look went out: it says nothing of now, and the
    /// later look's there holds.
    #[test]
    fn an_earlier_looks_absent_does_not_take_the_round_back() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        desk.observe(&read("told", "p1"), 320_000);
        desk.reread(&lines, 320_001);
        assert_eq!(*lines.looks.borrow(), [1, 2], "two looks out");
        let before = kept(&desk);
        assert!(!desk.observe(&look(&request, "absent", 1), 320_002));
        desk.observe(&look(&request, "there", 2), 320_003);
        let after = kept(&desk);
        assert_eq!(after.phase, Phase::Delivered, "not taken back");
        assert_eq!(after.rounds, before.rounds);
        desk.observe(&read("told", "p1"), 440_000);
        desk.observe(&read("told", "p1"), 560_000);
        assert_eq!(kept(&desk).halt.as_deref(), Some(undrawn_halt().as_str()));
    }

    /// Review of #704 round 3 P2-01: a look for doubted words goes only
    /// once its number is kept.
    #[test]
    fn no_doubting_look_goes_while_the_book_cannot_be_kept() {
        let (temp, mut desk) = desk_of(5);
        let lines = Fake::default();
        asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        let blocked = temp.path().join("not-a-directory");
        std::fs::write(&blocked, "block saves").unwrap();
        desk.data = Some(blocked);
        desk.reread(&lines, 200_001);
        assert!(sent_as(&lines, "find").is_empty());
    }

    /// Review of #704 round 4 P1-03: a look that never reached the
    /// extension is not out. The next look's absent is not left waiting on
    /// it, and its number does not come again.
    #[test]
    fn a_look_never_sent_is_not_waited_for() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        lines.find_fails.set(true);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        lines.find_fails.set(false);
        desk.observe(&read("told", "p1"), 320_000);
        desk.reread(&lines, 320_001);
        assert_eq!(*lines.looks.borrow(), [1, 2], "no number twice");
        assert!(desk.observe(&look(&request, "absent", 2), 320_002));
        assert_eq!(kept(&desk).phase, Phase::Returned, "as before it was asked");
    }

    /// A look's answer, as numbered.
    fn look(request: &str, outcome: &str, look: u32) -> Value {
        json!({"type":"found","conversation":"c-new","request":request,"outcome":outcome,"look":look})
    }

    /// Two looks out, 1 and 2.
    fn two_looks_out(desk: &Desk, lines: &Fake) -> String {
        let request = asked_unseen(desk, lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(lines, 200_001);
        desk.observe(&read("told", "p1"), 320_000);
        desk.reread(lines, 320_001);
        request
    }

    /// Review of #704 round 1 P1-01: the last look's absent comes first,
    /// while an earlier look is still out; that one then finds them there.
    /// Absent waits for every look out, and there holds.
    #[test]
    fn the_last_looks_absent_waits_for_the_looks_still_out() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = two_looks_out(&desk, &lines);
        let before = kept(&desk);
        assert!(
            !desk.observe(&look(&request, "absent", 2), 320_002),
            "1 is out"
        );
        desk.observe(&look(&request, "there", 1), 320_003);
        let after = kept(&desk);
        assert_eq!(after.phase, Phase::Delivered, "not taken back");
        assert_eq!(after.rounds, before.rounds);
        // Every look in, the last absent and none there: they did not go.
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = two_looks_out(&desk, &lines);
        assert!(!desk.observe(&look(&request, "absent", 2), 320_002));
        assert!(desk.observe(&look(&request, "unread", 1), 320_003));
        assert_eq!(kept(&desk).phase, Phase::Returned, "as before it was asked");
    }

    /// Review of #704 round 1 P2-01: a look sent before a restart answers
    /// after it. Its number is not one the new run sends, so its absent is
    /// not now's.
    #[test]
    fn a_look_from_before_a_restart_is_not_now_s() {
        let (temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = asked_unseen(&desk, &lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        drop(desk);
        // The same second, even: the number is kept before the look goes.
        let desk = Desk::new(Some(temp.path().join("data")));
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(&lines, 200_001);
        assert_eq!(*lines.looks.borrow(), [1, 2]);
        let before = kept(&desk);
        assert!(!desk.observe(&look(&request, "absent", 1), 200_002));
        assert_eq!(kept(&desk).phase, before.phase, "not taken back");
        assert!(desk.observe(&look(&request, "absent", 2), 200_003));
    }
}

/// The doubt over words already known to have gone in (`book_vanished.rs`,
/// #669, #699), by the messages the extension sends: what it does before
/// #701 numbers the looks.
mod book_vanished {
    use super::behind::asked_unseen;
    use super::*;

    /// One look out for the words, the newest prompt an earlier round's.
    fn one_look(desk: &Desk, lines: &Fake) -> String {
        let request = asked_unseen(desk, lines);
        desk.observe(&read("told", "p1"), 200_000);
        desk.reread(lines, 200_001);
        assert_eq!(sent_as(lines, "find").len(), 1);
        request
    }

    #[test]
    fn the_only_looks_absent_takes_the_round_back() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = one_look(&desk, &lines);
        assert!(desk.observe(&found(&request, "absent"), 200_002));
        assert_eq!(kept(&desk).phase, Phase::Returned, "as before it was asked");
    }

    #[test]
    fn found_there_a_later_absent_changes_nothing() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = one_look(&desk, &lines);
        let before = kept(&desk);
        desk.observe(&found(&request, "there"), 200_002);
        assert!(!desk.observe(&found(&request, "absent"), 200_003));
        let after = kept(&desk);
        assert_eq!((after.phase, after.rounds), (before.phase, before.rounds));
    }

    #[test]
    fn a_look_that_could_not_read_changes_nothing() {
        let (_temp, desk) = desk_of(5);
        let lines = Fake::default();
        let request = one_look(&desk, &lines);
        let before = kept(&desk);
        assert!(!desk.observe(&found(&request, "unread"), 200_002));
        let after = kept(&desk);
        assert_eq!(
            (after.phase, after.rounds, after.auto),
            (before.phase, before.rounds, before.auto)
        );
    }
}
