//! The review gate (#347, agent-kit 协同/审查契约.md): ChatGPT says whether a
//! review is done; PostPane keeps the hard rules only — a cap on the
//! reviews one leave of the person's gives (`reviewLimit`, 5 by default),
//! the review chain that counts across handoffs and pull requests, the
//! commit the answer says it reviewed, and one ask to mend an answer's last
//! lines. What the answers mean, PostPane does not judge.
use super::gate_io::{open_blockers, reviewed_commit, same_commit};
use super::{exit, review_exit, Exit, Flaw, Handoff, Next, Review, Step, StepKind};
use serde::{Deserialize, Serialize};

#[path = "../answers/book_checked.rs"]
mod checked;
#[path = "../answers/book_reread.rs"]
mod reading;
#[path = "../answers/book_resumed.rs"]
mod resumed;
#[path = "book_writing.rs"]
mod writing;
pub use checked::Checked;
pub use reading::{Reading, Waited, LIMITED_READ};

/// Reviews one leave of the person's gives, unless set otherwise.
pub const LIMIT: u32 = agent_hud_runtime::chatgpt::files::REVIEW_DEFAULT;
/// No cap: reviews go on until one passes or the person speaks up.
pub const UNLIMITED: u32 = agent_hud_runtime::chatgpt::files::REVIEW_UNLIMITED;
/// The choices Settings' 「跨AI审核轮数上限」 offers (owner 2026-12-01, #631:
/// 3, 5, 7, 10 or no limit; five unless set). A cap set before, 1 to 9, still
/// holds until changed.
pub const CHOICES: [u32; 5] = [3, 5, 7, 10, UNLIMITED];

/// What the gate keeps on a handoff, beside the rest.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Gate {
    /// Same-process hint only. A restart must use the durable queue receipt.
    #[serde(skip)]
    pub(super) origin: Option<super::doer::Origin>,
    /// The cap its reviews count against, as set when it last asked.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub limit: u32,
    /// The review chain it belongs to: one acceptance goal, across
    /// sessions, handoffs and pull requests.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chain: Option<String>,
    /// The chain's reviews before this handoff; never reset.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub chain_carried: u32,
    /// The commit under review, as the newest ask named it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub head: Option<String>,
    /// What the person is to be told of: a pass, or the cap reached.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice: Option<Notice>,
    /// When it reached its cap (L3 P2-07): what a later review here is
    /// measured against, as later steps move `updated_at` on.
    #[serde(default, skip_serializing_if = "is_zero_at")]
    pub top_at: i64,
    /// A review asked and not yet known to have gone in (L3 P1-10): kept
    /// before it is sent, so a restart cannot lose it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending: Option<super::unsure::Pending>,
    /// PostPane's ask to mend the last lines, sent and not yet known to
    /// have gone in: kept apart, so word of it never clears the review's
    /// (round 4 P1-10).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mending: Option<super::unsure::Pending>,
    /// An answer heard to begin in its conversation, and not since to end,
    /// and the last prompt whose end was heard (`book_writing.rs`). Of this run only.
    #[serde(skip)]
    pub writing: writing::Pen,
    /// Its last words may not have gone in after all (`book_vanished.rs`,
    /// #669). Of this run only: a read raises it again.
    #[serde(skip)]
    pub doubted: Option<super::vanished::Doubt>,
    /// How many looks for doubted words went out, kept before each goes, so
    /// no number comes again after a restart (#701, review of #704 P2-01).
    #[serde(default, skip_serializing_if = "is_zero")]
    pub looked: u32,
    /// The check of the newest answer before it is mended (#669,
    /// `book_checked.rs`). Of this run only: checked again after a restart.
    #[serde(skip)]
    pub check: Option<checked::Check>,
    /// When it was last come back to after a while away (#669,
    /// `book_resumed.rs`). Kept, so a start of the app does not begin its
    /// three minutes again (review PP670-P1-06).
    #[serde(default, skip_serializing_if = "resumed::Resumed::never")]
    pub resumed: resumed::Resumed,
    /// 自动重读的进度：重启后保留次数、间隔和停读状态（#433）。
    #[serde(default)]
    pub rereading: Reading,
}

fn is_zero_at(at: &i64) -> bool {
    *at == 0
}

fn is_zero(n: &u32) -> bool {
    *n == 0
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Notice {
    /// The review passed: the person hears of every pass.
    Passed,
    /// The cap was reached without a pass: the person steps in.
    Top,
}

impl Handoff {
    /// The cap its reviews count against.
    pub fn budget(&self) -> u32 {
        match self.gate.limit {
            0 => LIMIT,
            limit => limit,
        }
    }
    /// Reviews since the person's newest leave (#258: they spoke up, or
    /// allowed more): earlier handoffs' of the same chain too, unless its
    /// rounds began again here. A review counts once ChatGPT answered it,
    /// one that paused for evidence too; an answer only mending its last
    /// lines does not.
    pub fn counted(&self) -> u32 {
        // `allow_extra` can start a new period before the new handoff has
        // any steps, so `rounds_from == 0` alone does not mean it was never
        // reset. `extra` also preserves that boundary after a restart.
        let reset = self.rounds_from > 0 || self.extra > 0;
        let carried = if reset { 0 } else { self.carried };
        carried + reviewed(&self.steps[self.rounds_from.min(self.steps.len())..])
    }
    /// The review chain's reviews so far, this handoff's included; never reset.
    pub fn total(&self) -> u32 {
        self.gate.chain_carried + reviewed(&self.steps)
    }
    /// Its reviews have a cap: the person did not choose 「不限」 (#631).
    pub fn capped(&self) -> bool {
        self.budget() != UNLIMITED
    }
    /// No review is left for it: another needs the person's leave.
    pub fn spent(&self) -> bool {
        self.counted() >= self.budget()
    }
    /// The newest answer only mends the last lines of the one before.
    pub fn mended(&self) -> bool {
        let Some(at) = self.steps.iter().rposition(|s| s.kind == StepKind::Reply) else {
            return false;
        };
        self.steps[..at]
            .iter()
            .rev()
            .find(|s| matches!(s.kind, StepKind::Ask | StepKind::Format))
            .is_some_and(|s| s.kind == StepKind::Format)
    }
    /// The answer as it goes back: one that only mended its last lines
    /// goes with the answer it mended.
    pub fn answer(&self) -> String {
        let mut replies = self
            .steps
            .iter()
            .rev()
            .filter(|s| s.kind == StepKind::Reply);
        let newest = replies
            .next()
            .and_then(|s| s.text.clone())
            .unwrap_or_default();
        match replies.next().and_then(|s| s.text.as_deref()) {
            Some(before) if self.mended() => {
                format!("{before}\n\n（驿窗请 ChatGPT 补写的末尾几行）\n{newest}")
            }
            _ => newest,
        }
    }
    /// What the newest answer comes to (`Handoff::outcome`).
    pub(super) fn decide(&self) -> Next {
        let reply = self
            .last_reply()
            .and_then(|s| s.text.as_deref())
            .unwrap_or_default();
        let (mended, more) = (self.mended(), self.counted() < self.budget());
        if self.thinking() {
            return match exit(reply) {
                Ok(Exit::Mature | Exit::OtherPath) => Next::Close,
                Ok(Exit::Escalate) => Next::Escalate,
                Ok(Exit::Deepen | Exit::NeedEvidence) if !more => Next::Limit,
                Ok(Exit::Deepen) => Next::Back,
                Ok(Exit::NeedEvidence) => Next::Pause,
                Err(_) if !mended => Next::Format,
                Err(flaw) => Next::Invalid(flaw),
            };
        }
        let way = match review_exit(reply) {
            Ok(Some(way)) => way,
            Err(_) | Ok(None) if !mended => return Next::Format,
            Ok(None) if self.last_reply().is_some_and(|s| s.verdict.is_none()) => {
                return Next::NoVerdict
            }
            Ok(None) => return Next::BadTail(Flaw::NoExit),
            Err(flaw) => return Next::BadTail(flaw),
        };
        // The commit it says it reviewed (review contract §4): a pass holds for that
        // one only.
        if let Some(head) = &self.gate.head {
            match reviewed_commit(reply) {
                None if !mended => return Next::Format,
                None if way == Review::Pass => return Next::BadTail(Flaw::NoVersion),
                Some(commit) if way == Review::Pass && !same_commit(&commit, head) => {
                    return Next::Stale
                }
                _ => {}
            }
        }
        // The way out its own open P0/P1 deny (#651): judged again once, never
        // taken as written.
        if self.blockers_denied() {
            return if mended {
                Next::BadTail(Flaw::Blockers)
            } else {
                Next::Format
            };
        }
        // Asked to judge again, it must say what is open (PP652-P1-01): leaving
        // 「未决」 out never lets the denied way out through.
        let asked_again = self.substantive().and_then(|(_, s)| s.text.as_deref());
        if mended && asked_again.is_some_and(denies) && open_blockers(reply).is_none() {
            return Next::BadTail(Flaw::Blockers);
        }
        match way {
            Review::Pass => Next::Pass,
            Review::Escalate => Next::Escalate,
            _ if !more => Next::Limit,
            Review::NeedEvidence => Next::Pause,
            Review::Fix => Next::Back,
        }
    }
    /// Whether the newest answer's way out and its open P0/P1 deny each
    /// other (#651, review contract §5.3): 返修 with none open, or 通过
    /// with some. With no 「未决」 line there is nothing to deny.
    pub fn blockers_denied(&self) -> bool {
        let reply = self.last_reply().and_then(|s| s.text.as_deref());
        !self.thinking() && reply.is_some_and(denies)
    }
    /// The newest answer that reviewed, and which answer it is (1 first),
    /// as kept in `replies/`: not one only mending the last lines (#347).
    pub fn substantive(&self) -> Option<(usize, &Step)> {
        let (mut mending, mut n, mut found) = (false, 0, None);
        for step in &self.steps {
            match step.kind {
                StepKind::Format => mending = true,
                StepKind::Ask => mending = false,
                StepKind::Reply => {
                    n += 1;
                    if !mending {
                        found = Some((n, step));
                    }
                    mending = false;
                }
                _ => {}
            }
        }
        found
    }
    /// The next review is the last its leave gives.
    pub fn last_round_next(&self) -> bool {
        self.counted() + 1 == self.budget()
    }
}

/// Answers among `steps` that count as reviews: all but those that only
/// mended the last lines of the one before.
fn reviewed(steps: &[Step]) -> u32 {
    let mut count = 0;
    let mut mending = false;
    for step in steps {
        match step.kind {
            StepKind::Format => mending = true,
            StepKind::Ask => mending = false,
            StepKind::Reply => {
                if !mending {
                    count += 1;
                }
                mending = false;
            }
            _ => {}
        }
    }
    count
}

/// Whether an engineering answer's way out and its 「未决」 deny each other.
fn denies(reply: &str) -> bool {
    let (Ok(Some(way)), Some((p0, p1))) = (review_exit(reply), open_blockers(reply)) else {
        return false;
    };
    match way {
        Review::Fix => p0 + p1 == 0,
        Review::Pass => p0 + p1 > 0,
        Review::NeedEvidence | Review::Escalate => false,
    }
}

#[cfg(test)]
mod tests {
    use super::super::*;

    const FIX: &str = "台账\n审查出口：返修\n结论：需修改";
    const HEAD: &str = "0123456789abcdef0123456789abcdef01234567";

    /// An engineering handoff of pull request `pr`, its conversation `c-<session>` open.
    fn open(book: &mut Book, session: &str, pr: Option<&str>, chain: Option<&str>) -> String {
        let h = book.begin(session, None, "修登录", None, "请审核", 1);
        assert!(book.rule(&h.id, Some(Risk::L2), pr, chain));
        book.opened(&h.id, &format!("c-{session}"), 2);
        h.id
    }
    /// Claude hands over again and ChatGPT answers `reply`.
    fn round(book: &mut Book, id: &str, session: &str, reply: &str, n: i64) {
        if book
            .get(id)
            .unwrap()
            .steps
            .iter()
            .any(|s| s.kind == StepKind::Reply)
        {
            book.asked(id, None, &format!("第 {n} 轮"), n * 10);
        }
        book.replied(
            &format!("c-{session}"),
            reply,
            Some(&format!("m{n}")),
            n * 10 + 1,
        );
    }

    #[test]
    fn five_reviews_by_one_leave_then_the_person_steps_in() {
        let mut book = Book::default();
        let id = open(&mut book, "s1", None, None);
        for n in 1..=3 {
            round(&mut book, &id, "s1", FIX, n);
            assert_eq!(book.get(&id).unwrap().next(), Some(Next::Back), "round {n}");
        }
        // A pause counts too, and warns the next is the last.
        round(
            &mut book,
            &id,
            "s1",
            "缺日志\n审查出口：证据不足暂停\n结论：需修改",
            4,
        );
        let kept = book.get(&id).unwrap();
        assert_eq!((kept.next(), kept.counted()), (Some(Next::Pause), 4));
        assert!(kept.last_round_next());
        round(&mut book, &id, "s1", FIX, 5);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Limit));
        // The fifth passing ends it as any pass does.
        let mut book = Book::default();
        let id = open(&mut book, "s2", None, None);
        for n in 1..=4 {
            round(&mut book, &id, "s2", FIX, n);
        }
        round(&mut book, &id, "s2", "审查出口：通过\n结论：通过", 5);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Pass));
        // A 思维评审 shares the cap: still deepening at five is the top.
        let mut book = Book::default();
        let t = book.begin("s3", None, "思维评审｜驿窗｜门", None, "b", 1);
        book.opened(&t.id, "c-s3", 2);
        for n in 1..=5 {
            round(
                &mut book,
                &t.id,
                "s3",
                "评审出口：继续深化\n结论：需修改",
                n,
            );
        }
        assert_eq!(book.get(&t.id).unwrap().next(), Some(Next::Limit));
        assert!(
            !book.carry(&t.id, &|_, _| None).contains("台账"),
            "no ledger for a 思维评审"
        );
    }

    #[test]
    fn no_limit_reviews_on_until_a_pass() {
        // 「不限」 (owner 2026-12-01, #631): never the top, never a last round.
        let mut book = Book::default();
        let id = open(&mut book, "s1", None, None);
        assert!(book.set_limit(&id, UNLIMITED));
        for n in 1..=12 {
            round(&mut book, &id, "s1", FIX, n);
            let kept = book.get(&id).unwrap();
            assert_eq!(kept.next(), Some(Next::Back), "round {n}");
            assert!(!kept.capped() && !kept.spent() && !kept.last_round_next());
        }
        let note = book.carry(&id, &|_, _| None);
        assert!(note.contains("第 13 轮（不限轮数）"), "{note}");
        round(&mut book, &id, "s1", "审查出口：通过\n结论：通过", 13);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Pass));
        // A cap shows as before.
        let mut book = Book::default();
        let id = open(&mut book, "s2", None, None);
        round(&mut book, &id, "s2", FIX, 1);
        assert!(book.get(&id).unwrap().capped());
        assert!(book
            .carry(&id, &|_, _| None)
            .contains("第 2 轮（上限 5 轮）"));
    }

    #[test]
    fn a_chain_counts_on_across_pull_requests_and_never_resets() {
        let mut book = Book::default();
        let first = open(&mut book, "s1", Some("a/b#1"), None);
        round(&mut book, &first, "s1", FIX, 1);
        round(&mut book, &first, "s1", FIX, 2);
        let chain = book.get(&first).unwrap().gate.chain.clone().unwrap();
        // Split off to another pull request, the chain named: it counts on.
        let split = open(&mut book, "s2", Some("a/b#2"), Some(&chain));
        let kept = book.get(&split).unwrap();
        assert_eq!((kept.counted(), kept.total()), (2, 2));
        assert_eq!(kept.gate.chain.as_deref(), Some(chain.as_str()));
        // The person's leave begins the rounds again; the chain's stay.
        assert!(book.allow_extra(&split, "常浩：再审", 3));
        round(&mut book, &split, "s2", FIX, 3);
        let kept = book.get(&split).unwrap();
        assert_eq!((kept.counted(), kept.total()), (1, 3));
        assert!(book.chain_last("r-none").is_none());
        // The carried note names the round and brings the ledger as written.
        let note = book.carry(&split, &|_, _| None);
        assert!(
            note.contains("第 2 轮") && note.contains(&chain) && note.contains("累计第 4 轮"),
            "{note}"
        );
        assert!(note.contains("台账"), "{note}");
    }

    #[test]
    fn a_pass_holds_for_the_commit_under_review_only() {
        let mut book = Book::default();
        let id = open(&mut book, "s1", None, None);
        assert!(book.set_head(&id, Some(HEAD)));
        round(
            &mut book,
            &id,
            "s1",
            "受审版本：0123456\n审查出口：通过\n结论：通过",
            1,
        );
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Pass));
        let id = open(&mut book, "s2", None, None);
        book.set_head(&id, Some(HEAD));
        round(
            &mut book,
            &id,
            "s2",
            "受审版本：fedcba9\n审查出口：通过\n结论：通过",
            1,
        );
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Stale));
        // No version line: mended once, then a pass without it does not hold.
        let id = open(&mut book, "s3", None, None);
        book.set_head(&id, Some(HEAD));
        round(&mut book, &id, "s3", "全文\n审查出口：通过\n结论：通过", 1);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Format));
        assert!(book.format_asked(&id, "请补写", 20));
        book.replied("c-s3", "审查出口：通过\n结论：通过", Some("m9"), 21);
        let kept = book.get(&id).unwrap();
        assert_eq!(kept.next(), Some(Next::BadTail(Flaw::NoVersion)));
        assert_eq!(kept.counted(), 1, "mending is no review");
        assert!(
            kept.answer().starts_with("全文"),
            "the mended answer goes along"
        );
    }

    #[test]
    fn commits_ledgers_and_the_cap_read_as_written() {
        assert_eq!(
            head_in(&format!("repo x\nhead_sha {HEAD}\nbase 1111111")),
            Some(HEAD.to_owned())
        );
        assert_eq!(head_in("没有提交"), None);
        let reply =
            "正文\n**受审版本：** `ABCDEF1234`\n未决：P0 0，P1 1\n审查出口：返修\n结论：需修改";
        assert_eq!(reviewed_commit(reply).as_deref(), Some("abcdef1234"));
        assert!(same_commit("abcdef1", "ABCDEF1234") && !same_commit("abc", "abcdef1"));
        let reply = "# 审查\n## 问题台账\n| P1-01 | 待修复 |\n## 其他\n受审版本：abcdef1";
        assert_eq!(ledger(reply), "## 问题台账\n| P1-01 | 待修复 |");
        // Grouped under smaller headings, it stays whole (Fable review #12).
        let grouped = "## 四、问题台账\n### P1\n| P1-10 | 待修复 |\n### P2\n| P2-01 | 已验证关闭 |\n## 五、其他\n受审版本：abcdef1";
        assert_eq!(
            ledger(grouped),
            "## 四、问题台账\n### P1\n| P1-10 | 待修复 |\n### P2\n| P2-01 | 已验证关闭 |"
        );
        let bold = "**问题台账**\n| P1-01 | 待修复 |\n# 附录\n正文";
        assert_eq!(ledger(bold), "**问题台账**\n| P1-01 | 待修复 |");
        assert_eq!(ledger("没有台账"), "没有台账");
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path();
        assert_eq!(review_limit(data), LIMIT);
        // 3, 5, 7, 10 or no limit, five unless set (owner 2026-12-01, #631).
        assert_eq!(LIMIT, 5);
        assert_eq!(set_review_limit(data, 10), Ok(10));
        assert_eq!(review_limit(data), 10);
        for refused in [0, 1, 4, 9, 11] {
            assert!(set_review_limit(data, refused).is_err(), "{refused}");
        }
        assert_eq!(set_review_limit(data, UNLIMITED), Ok(UNLIMITED));
        assert_eq!(review_limit(data), UNLIMITED);
        assert_eq!(
            agent_hud_runtime::chatgpt::files::config(data)["reviewLimit"],
            serde_json::Value::Null,
            "no limit is null"
        );
        // A cap set before #631 (1 to 9) holds until changed.
        agent_hud_runtime::chatgpt::files::set_config(data, "reviewLimit", serde_json::json!(4))
            .unwrap();
        assert_eq!(review_limit(data), 4);
        agent_hud_runtime::chatgpt::files::set_config(data, "reviewLimit", serde_json::json!(12))
            .unwrap();
        assert_eq!(review_limit(data), LIMIT, "a cap no one could set");
        assert_eq!(set_review_limit(data, 3), Ok(3));
        set_project(data, "").unwrap();
        assert_eq!(review_limit(data), 3, "setting the project keeps the cap");
        archive(data, "h1", 1, "全文").unwrap();
    }

    #[test]
    fn a_way_out_that_its_open_blockers_deny_is_judged_again_once() {
        // 返修 with no P0/P1 open (#651): asked once to judge again, not sent back.
        let mut book = Book::default();
        let id = open(&mut book, "s1", None, None);
        let fix = "全文\n未决：P0 0，P1 0\n审查出口：返修\n结论：需修改";
        round(&mut book, &id, "s1", fix, 1);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Format));
        assert!(book.format_asked(&id, "请重判", 20));
        // Judged again to a pass: it ends as one.
        book.replied(
            "c-s1",
            "未决：P0 0，P1 0\n审查出口：通过\n结论：通过",
            Some("m9"),
            21,
        );
        let kept = book.get(&id).unwrap();
        assert_eq!(kept.next(), Some(Next::Pass));
        assert_eq!(kept.counted(), 1, "judging again is no review");
        // Still 返修 with none open: left to the person, never sent back.
        let id = open(&mut book, "s2", None, None);
        round(&mut book, &id, "s2", fix, 1);
        assert!(book.format_asked(&id, "请重判", 20));
        book.replied(
            "c-s2",
            "未决：P0 0, P1 0\n审查出口：返修\n结论：需修改",
            Some("m9"),
            21,
        );
        assert_eq!(
            book.get(&id).unwrap().next(),
            Some(Next::BadTail(Flaw::Blockers))
        );
        // A pass with a P1 still open is judged again too.
        let id = open(&mut book, "s3", None, None);
        round(
            &mut book,
            &id,
            "s3",
            "全文\n**未决：** P0 0，P1 1\n审查出口：通过\n结论：通过",
            1,
        );
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Format));
        // Open blockers that agree, or a way out that may keep them, go on as before.
        for (session, reply, next) in [
            (
                "s4",
                "未决：P0 0，P1 2\n审查出口：返修\n结论：需修改",
                Next::Back,
            ),
            (
                "s5",
                "未决：P0 0，P1 0\n审查出口：证据不足暂停\n结论：需修改",
                Next::Pause,
            ),
            (
                "s6",
                "未决：P0 0，P1 0\n审查出口：决策升级\n结论：需修改",
                Next::Escalate,
            ),
            ("s7", FIX, Next::Back),
            (
                "s8",
                "未决：P0：0，P1：0\n审查出口：返修\n结论：需修改",
                Next::Format,
            ),
        ] {
            let id = open(&mut book, session, None, None);
            round(&mut book, &id, session, reply, 1);
            assert_eq!(book.get(&id).unwrap().next(), Some(next), "{reply}");
        }
    }

    #[test]
    fn judged_again_it_must_say_what_is_open() {
        // Asked to judge again (PP652-P1-01): an answer leaving out 「未决」, or
        // with one that cannot be read, never passes.
        let mut book = Book::default();
        for (session, mended) in [
            ("s1", "审查出口：通过\n结论：通过"),
            ("s2", "未决：见台账\n审查出口：通过\n结论：通过"),
        ] {
            let id = open(&mut book, session, None, None);
            let pass = "全文\n未决：P0 0，P1 1\n审查出口：通过\n结论：通过";
            round(&mut book, &id, session, pass, 1);
            assert!(book.format_asked(&id, "请重判", 20));
            book.replied(&format!("c-{session}"), mended, Some("m9"), 21);
            let next = book.get(&id).unwrap().next();
            assert_eq!(next, Some(Next::BadTail(Flaw::Blockers)), "{mended}");
        }
        // Mended for another flaw, an answer with no 「未决」 goes on as before.
        let id = open(&mut book, "s3", None, None);
        round(&mut book, &id, "s3", "全文\n审查出口：通过", 1);
        assert!(book.format_asked(&id, "请补写", 20));
        book.replied("c-s3", "审查出口：通过\n结论：通过", Some("m9"), 21);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Pass));
    }

    #[test]
    fn only_the_newest_open_line_counts() {
        // An unreadable newest 「未决」 is not stood in for by an older one.
        let reply = "未决：P0 0，P1 0\n正文\n未决：见上\n审查出口：返修\n结论：需修改";
        assert_eq!(super::open_blockers(reply), None);
        assert_eq!(
            super::open_blockers("**未决：** P0 1，P1 2\n结论"),
            Some((1, 2))
        );
    }

    #[test]
    fn open_numbers_are_read_as_the_ledger_writes_them() {
        let read = |rows: &str, open: &str| {
            open_numbers(&format!(
                "先说 P1-09 待修复\n## 问题台账\n{rows}\n## 其他\n未决：{open}\n审查出口：返修\n结论：需修改"
            ))
        };
        // A table: the state in any column; closed, moved out and P2 rows left out.
        let table = "| 编号 | 级别 | 问题 | 状态 |\n| --- | --- | --- | --- |\n| PP1-P1-01 | P1 | 由 P1-07 拆出 | 已验证关闭 |\n| PP1-P1-02 | P1 | 重复写 | **待修复** |\n| PP1-P0-01 | P0 | 丢数据 | 待复核 |\n| PP1-P1-03 | P1 | 另一处 | 范围外转单 |\n| PP1-P2-01 | P2 | 由 PP1-P1-04 降级 | 待修复 |";
        assert_eq!(read(table, "P0 1，P1 1"), ["PP1-P0-01", "PP1-P1-02"]);
        // Headed rows: the state beside the number, or on the line under it. One
        // waiting on a decision says so: it is not the session's to settle.
        let headed = "### `#7-P1-01`｜待修复｜重复写\n正文\n**P1-02：丢字**\n\n待决策\n- P2-01：命名\n待修复";
        assert_eq!(read(headed, "P0 0，P1 2"), ["#7-P1-01", "P1-02（待决策）"]);
        // The first number is the row's own, and the newest state stands.
        for shut in ["已验证关闭", "判定不成立", "范围外转单"] {
            let twice =
                format!("| P1-01 | 待修复 |\n| P1-02 | P1-01 | 待修复 |\nP1-01 复核后{shut}");
            assert_eq!(read(&twice, "P0 0，P1 1"), ["P1-02"], "{twice}");
        }
        // Grouped under their states, by a heading or a bold line: a state is not
        // the row's before it, though the counts agree.
        for (shut, open) in [("**已验证关闭**", "**待修复**"), ("### 关闭", "### 待修复")]
        {
            let grouped = format!("{shut}\n- P1-01：超时\n{open}\n- P1-02：重复写");
            assert!(read(&grouped, "P0 0，P1 1").is_empty(), "{grouped}");
        }
        // A number after words is one the row tells of, not its own; and of last
        // round's state beside this one's, which stands is not told. None of them
        // is named: it may be closed, or the person's to settle.
        for rows in [
            "- P1-01：已验证关闭\n- 待修复：P1-01 拆出的 P1-04",
            "- P1-01：已验证关闭\n- 由 P1-01 拆出的 P1-04：待修复",
            "- P1-01 已关闭\n- 待修复：P1-02",
            "| 编号 | 上轮 | 本轮 |\n| P1-01 | 待修复 | 已验证关闭 |",
            "| 编号 | 上轮 | 本轮 |\n| P1-01 | 待修复 | 待决策 |",
            "- P1-01：重复写\n已验证关闭\n待修复 1 条，见下节",
            "- P1-01：上轮待修复，本轮已验证关闭\n- 新增 P1-02：待修复",
        ] {
            assert!(read(rows, "P0 0，P1 1").is_empty(), "{rows}");
        }
        // Not as many as counted, of each severity by itself, or no count: none.
        for (rows, open) in [
            (table, "P0 1，P1 2"),
            (table, "P0 2，P1 0"),
            (table, "见台账"),
            ("- P1-01：状态没写", "P0 0，P1 1"),
            ("- P1-01：状态没写\n正文\n待修复", "P0 0，P1 1"),
            ("- P1-01：状态没写\n- P2-01：待修复", "P0 0，P1 1"),
        ] {
            assert!(read(rows, open).is_empty(), "{rows} {open}");
        }
    }

    #[test]
    fn the_ledger_comes_from_the_answer_that_reviewed_not_its_mending() {
        let mut book = Book::default();
        let id = open(&mut book, "s1", None, None);
        let full = "## 问题台账\n| P1-01 | 待修复 |\n## 其他\n正文";
        round(&mut book, &id, "s1", full, 1);
        assert_eq!(book.get(&id).unwrap().next(), Some(Next::Format));
        assert!(book.format_asked(&id, "请补写", 20));
        book.replied("c-s1", "审查出口：返修\n结论：需修改", Some("m9"), 21);
        let note = book.carry(&id, &|_, _| None);
        assert!(note.contains("P1-01 | 待修复"), "{note}");
        // Kept in full wins over what the handoff has.
        let note = book.carry(&id, &|h, n| {
            (h == id && n == 1).then(|| "## 问题台账\n| P1-09 |".to_owned())
        });
        assert!(note.contains("P1-09") && !note.contains("P1-01"), "{note}");
    }

    #[test]
    fn a_pass_held_back_keeps_its_rounds_on_the_chain() {
        let mut book = Book::default();
        let id = open(&mut book, "s1", Some("a/b#1"), None);
        round(&mut book, &id, "s1", FIX, 1);
        round(&mut book, &id, "s1", "审查出口：通过\n结论：通过", 2);
        let chain = book.get(&id).unwrap().gate.chain.clone().unwrap();
        assert!(book.stop(&id, "版本待核", true, 30));
        for named in [None, Some(chain.as_str())] {
            let e = book.earlier("", Some("a/b#1"), named).unwrap();
            assert_eq!((e.period, e.total), (2, 2), "{named:?}");
        }
    }

    #[test]
    fn an_unreadable_book_is_set_aside_and_open_ones_move_over_counted() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path();
        let path = folder(data).join("handoffs.json");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, b"{not json").unwrap();
        assert!(load(data).list.is_empty());
        assert!(!path.exists(), "moved aside, not left to be written over");
        let aside = std::fs::read_dir(path.parent().unwrap())
            .unwrap()
            .flatten()
            .find(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("handoffs.unreadable-")
            })
            .unwrap();
        assert_eq!(std::fs::read(aside.path()).unwrap(), b"{not json");
        // One open from before the gate gets a chain and a step saying its count.
        let mut book = Book::default();
        let h = book.begin("s1", None, "旧单", None, "b", 1);
        book.opened(&h.id, "c-s1", 2);
        book.replied("c-s1", "1. 要改\n结论：需修改", Some("m1"), 3);
        assert!(book.adopt(4) && !book.adopt(5), "once");
        let kept = book.get(&h.id).unwrap();
        assert_eq!(kept.gate.chain.as_deref(), Some(chain_id(&h.id).as_str()));
        assert!(kept
            .steps
            .last()
            .unwrap()
            .text
            .as_deref()
            .unwrap()
            .contains("已审 1 轮"));
    }
}
