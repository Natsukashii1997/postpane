//! What the next review is given of the last one's problem ledger
//! (docs/chatgpt-channel.md「台账带入」).
use crate::handoff::book::Book;

/// What stands under the note's 「上一轮问题台账」 once ChatGPT answered `reply`.
fn given(reply: &str) -> String {
    let mut book = Book::default();
    let id = book.begin("s1", None, "修登录", None, "请审核", 1).id;
    assert!(book.opened(&id, "c1", 2));
    book.replied("c1", reply, Some("m1"), 3);
    let note = book.carry(&id, &|_, _| None);
    let (_, ledger) = note.split_once("漏掉的按未关闭处理）：\n").unwrap();
    ledger.to_owned()
}

/// Kept in one place (`gate/book_io.rs`, #347).
mod book_io {
    use super::given;

    #[test]
    fn it_ends_at_a_heading_as_high_as_its_own_or_at_the_closing_lines() {
        let kept = "## 四、问题台账\n### P1\n| P1-01 | 待修复 |\n### P2\n| P2-01 | 待修复 |";
        for rest in [
            "## 五、结论\n需修改",
            "# 附录\n正文",
            "受审版本：abcdef1\n结论：需修改",
        ] {
            assert_eq!(
                given(&format!("# 审查\n正文\n{kept}\n{rest}")),
                kept,
                "{rest}"
            );
        }
    }

    #[test]
    fn under_no_heading_it_goes_from_where_it_is_named_to_any_heading() {
        let kept = "**问题台账**\n| P1-01 | 待修复 |";
        assert_eq!(
            given(&format!("正文\n{kept}\n### 附录\n问题台账到此为止")),
            kept
        );
    }

    #[test]
    fn an_answer_that_names_none_goes_along_whole() {
        let reply = "要改超时\n审查出口：返修\n结论：需修改";
        assert_eq!(given(reply), reply);
    }

    #[test]
    fn a_long_one_is_cut_and_says_so() {
        let cut = "…（过长，已截断）";
        let kept = given(&format!("## 问题台账\n{}", "字".repeat(40_000)));
        assert!(kept.starts_with("## 问题台账\n字") && kept.ends_with(&format!("字{cut}")));
        assert_eq!(kept.chars().count(), 32 * 1024 + cut.chars().count());
    }
}
