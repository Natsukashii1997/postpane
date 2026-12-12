//! Back after a while away, PostPane judged the wait by what it last knew
//! (#669): as the machine woke (2026-12-11 18:59:21, another handoff stopped
//! that second, "midway"), as the extension connected again (review
//! PP670-P1-05), as the app started. What it last read is old then; one new
//! read is waited for, not for long.
use super::*;

const MIN: i64 = 60 * 1000;

fn read(outcome: &str) -> Value {
    json!({"type":"reread","conversation":"c-new","outcome":outcome})
}
fn reads(lines: &Fake) -> usize {
    sent_as(lines, "reread").len()
}
fn kept(desk: &Desk) -> Handoff {
    desk.lock().list.last().cloned().unwrap()
}
/// As `projection` does each time: read what is due, then judge and tell.
fn pass(desk: &Desk, lines: &Fake, now: i64) {
    desk.reread(lines, now);
    desk.tell(lines, now);
}
/// A review ChatGPT was last seen writing at minute 25.
fn writing(desk: &Desk, lines: &Fake) {
    opened(desk, lines);
    pass(desk, lines, 3 * MIN + 3);
    desk.observe(&read("streaming"), 3 * MIN + 4);
    pass(desk, lines, 25 * MIN);
    desk.observe(&read("streaming"), 25 * MIN + 1);
    assert!(kept(desk).auto);
}

#[test]
fn the_extension_back_is_read_before_the_wait_is_judged() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    lines.away.set(true);
    for minute in 26..=29 {
        pass(&desk, &lines, minute * MIN);
    }
    lines.away.set(false);
    let before = reads(&lines);
    // Past the half hour, the last word of writing long old.
    pass(&desk, &lines, 31 * MIN);
    assert_eq!(reads(&lines), before + 1, "asked at once");
    assert!(kept(&desk).auto, "not judged by what it knew while away");
    pass(&desk, &lines, 32 * MIN);
    assert!(kept(&desk).auto, "its answer is not in yet");
    // ChatGPT is at it still: waited on as ever.
    desk.observe(&read("streaming"), 32 * MIN + 1);
    pass(&desk, &lines, 35 * MIN);
    assert!(kept(&desk).auto);
}

#[test]
fn the_machine_awake_again_reads_before_it_judges_even_past_two_hours() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    // The lid closed at minute 26, opened 150 minutes later; Chrome not yet
    // connected as it wakes.
    lines.slept.set(150 * MIN);
    lines.away.set(true);
    pass(&desk, &lines, 176 * MIN);
    assert!(kept(&desk).auto, "woken this second");
    lines.away.set(false);
    pass(&desk, &lines, 176 * MIN + 5000);
    assert!(kept(&desk).auto);
    // The answer was done meanwhile.
    assert!(desk.observe(&turn("complete", "审查出口：返修\n结论：需修改"), 177 * MIN));
    assert!(kept(&desk).auto);
}

#[test]
fn what_still_cannot_be_read_stops_the_wait_with_its_reason() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    lines.slept.set(60 * MIN);
    pass(&desk, &lines, 86 * MIN);
    // Chrome starting may not have its tabs yet: read once more.
    desk.observe(&read("closed"), 86 * MIN + 1);
    let before = reads(&lines);
    pass(&desk, &lines, 86 * MIN + 30_000);
    assert!(kept(&desk).auto);
    pass(&desk, &lines, 87 * MIN + 1);
    assert_eq!(reads(&lines), before + 1);
    desk.observe(&read("closed"), 87 * MIN + 2);
    pass(&desk, &lines, 89 * MIN + 1);
    let after = kept(&desk);
    assert!(!after.auto, "three minutes at most");
    let halt = after.halt.unwrap_or_default();
    assert!(
        halt.contains("tab of this conversation was closed") || halt.contains("已经关了"),
        "{halt}"
    );
    // Asleep and awake by turns, it is not put off for ever.
    let (_temp, desk) = super::desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    for nap in 1..=6 {
        lines.slept.set(nap * 2 * MIN);
        pass(&desk, &lines, (30 + nap * 2) * MIN);
    }
    assert!(!kept(&desk).auto);
}

#[test]
fn asleep_twice_in_ten_minutes_it_is_read_first_each_time() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    lines.slept.set(10 * MIN);
    pass(&desk, &lines, 36 * MIN);
    desk.observe(&read("streaming"), 36 * MIN + 1);
    pass(&desk, &lines, 36 * MIN + 2);
    lines.slept.set(16 * MIN);
    pass(&desk, &lines, 43 * MIN);
    assert!(
        kept(&desk).auto,
        "the last word of writing is 7 minutes old"
    );
}

#[test]
fn awake_and_connected_all_along_the_wait_ends_as_before() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    for minute in 26..=30 {
        pass(&desk, &lines, minute * MIN);
    }
    assert!(kept(&desk).auto);
    pass(&desk, &lines, 31 * MIN);
    assert!(!kept(&desk).auto);
}

// Review PP670-P1-06: kept only in the run, the three minutes began again
// with each start of the app, nothing read in between.
#[test]
fn started_again_with_nothing_read_the_three_minutes_do_not_begin_again() {
    let (temp, desk) = desk();
    let data = temp.path().join("data");
    let lines = Fake::default();
    writing(&desk, &lines);
    lines.slept.set(60 * MIN);
    pass(&desk, &lines, 86 * MIN);
    assert!(kept(&desk).auto);
    let start = || {
        let mut desk = Desk::new(Some(data.clone()));
        desk.since = 0;
        desk
    };
    // Two minutes on, the app starts again: one minute is left.
    let again = start();
    pass(&again, &lines, 88 * MIN);
    assert!(kept(&again).auto);
    pass(&again, &lines, 89 * MIN + 1);
    assert!(!kept(&again).auto, "three minutes from when it first woke");
}

#[test]
fn started_again_after_a_read_it_is_given_them_anew() {
    let (temp, desk) = desk();
    let data = temp.path().join("data");
    let lines = Fake::default();
    writing(&desk, &lines);
    lines.slept.set(60 * MIN);
    pass(&desk, &lines, 86 * MIN);
    desk.observe(&read("streaming"), 86 * MIN + 1);
    let mut again = Desk::new(Some(data));
    again.since = 0;
    pass(&again, &lines, 92 * MIN);
    assert!(
        kept(&again).auto,
        "the last word of writing is 6 minutes old"
    );
    pass(&again, &lines, 95 * MIN + 1);
    assert!(!kept(&again).auto);
}

// Review PP670-P1-07: a tab only being made for the read says nothing of
// the page; the three minutes go on.
#[test]
fn a_tab_still_being_made_is_not_a_read() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    lines.slept.set(60 * MIN);
    pass(&desk, &lines, 86 * MIN);
    desk.observe(&read("unopened"), 86 * MIN + 1);
    pass(&desk, &lines, 86 * MIN + 30_000);
    assert!(kept(&desk).auto, "not read yet");
    // Nor is a page whose history is not drawn yet.
    desk.observe(&read("unloaded"), 86 * MIN + 30_001);
    pass(&desk, &lines, 86 * MIN + 40_000);
    assert!(kept(&desk).auto, "not read yet either");
    pass(&desk, &lines, 87 * MIN + 1);
    desk.observe(&read("streaming"), 87 * MIN + 2);
    pass(&desk, &lines, 89 * MIN + 1);
    assert!(kept(&desk).auto, "writing, as read since");
}

// Review PP670-P1-08: read so to the end of the three minutes, the stop said
// ChatGPT went quiet midway, or did not answer; it is the page that was not
// there to read.
#[test]
fn still_not_there_after_three_minutes_says_so_written_before_or_not() {
    for wrote in [true, false] {
        let (_temp, desk) = desk();
        let lines = Fake::default();
        if wrote {
            writing(&desk, &lines);
        } else {
            opened(&desk, &lines);
        }
        lines.slept.set(60 * MIN);
        pass(&desk, &lines, 86 * MIN);
        for (n, outcome) in ["unopened", "unloaded", "unopened"].iter().enumerate() {
            desk.observe(&read(outcome), 86 * MIN + 1 + n as i64 * 50_000);
        }
        pass(&desk, &lines, 89 * MIN + 1);
        let after = kept(&desk);
        assert!(!after.auto, "{wrote}");
        let halt = after.halt.unwrap_or_default();
        assert!(
            halt.contains("读不到这一轮的回答") || halt.contains("cannot read this answer"),
            "{wrote}: {halt}"
        );
        // Told as it stopped (`pass` tells).
        let told = sent_as(&lines, "reply").last().unwrap().1.clone();
        assert!(told.contains("读不到这一轮的回答"), "{told}");
    }
}

// Review PP670-P1-09: writing heard a minute before the machine slept is
// fresher than five minutes when the three minutes end; nothing read since,
// the wait still ends then, by what was read last.
#[test]
fn writing_heard_just_before_does_not_outlast_the_three_minutes() {
    let (_temp, desk) = desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    desk.observe(&read("streaming"), 29 * MIN);
    // Away a minute (the extension), back at 30: nothing there to read.
    lines.away.set(true);
    pass(&desk, &lines, 29 * MIN + 30_000);
    lines.away.set(false);
    pass(&desk, &lines, 30 * MIN + 30_000);
    desk.observe(&read("unopened"), 30 * MIN + 30_001);
    pass(&desk, &lines, 31 * MIN + 30_000);
    desk.observe(&read("unloaded"), 31 * MIN + 30_001);
    pass(&desk, &lines, 33 * MIN + 30_001);
    let after = kept(&desk);
    assert!(!after.auto, "three minutes from coming back");
    let halt = after.halt.unwrap_or_default();
    assert!(
        halt.contains("读不到这一轮的回答") || halt.contains("cannot read this answer"),
        "{halt}"
    );
    // Writing read again meanwhile: waited on, as ever.
    let (_temp, desk) = super::desk();
    let lines = Fake::default();
    writing(&desk, &lines);
    desk.observe(&read("streaming"), 29 * MIN);
    lines.away.set(true);
    pass(&desk, &lines, 29 * MIN + 30_000);
    lines.away.set(false);
    pass(&desk, &lines, 30 * MIN + 30_000);
    desk.observe(&read("streaming"), 31 * MIN);
    pass(&desk, &lines, 33 * MIN + 30_001);
    assert!(kept(&desk).auto);
}
