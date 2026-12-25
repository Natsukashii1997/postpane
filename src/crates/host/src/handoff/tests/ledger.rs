//! What the next review is given of the last one's problem ledger
//! (docs/chatgpt-channel.md「台账带入」), and the numbers a fix names from it.
use crate::handoff::book::{open_numbers, Book};

const CLOSING: &str = "受审版本：abcdef1\n未决：P0 0，P1 2\n审查出口：返修\n结论：需修改";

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

/// Taken whole wherever the answer keeps it, and only it (#790).
mod whole {
    use super::{given, open_numbers, CLOSING};

    #[test]
    fn named_in_passing_first_it_is_where_a_heading_says() {
        let kept = "## 二、问题台账\n| P1-01 | 待修复 |";
        let reply = format!(
            "边界见后面的问题台账 P2-09。\n## 一、测试证据\n通过\n{kept}\n## 三、结论\n需修改"
        );
        assert_eq!(given(&reply), kept);
    }

    #[test]
    fn in_parts_each_goes_along_in_order_without_what_stands_between() {
        // A heading with nothing under it hides none; a part may be headed higher
        // or lower than the one before.
        let parts = [
            "## 一、最终问题台账",
            "## 二、上一轮问题台账对账\n| P1-01 | 待修复 |",
            "# 三、测试证据\n通过",
            "### 四、新增问题台账\n| P1-02 | 待决策 |",
            "## 五、结论\n需修改",
        ];
        let kept = [parts[0], parts[1], parts[3]].join("\n");
        assert_eq!(given(&format!("{}\n{CLOSING}", parts.join("\n"))), kept);
    }

    #[test]
    fn named_again_by_a_smaller_heading_within_it_is_one_part_still() {
        let kept = "## 问题台账\n| P1-01 | 待修复 |\n### 问题台账处理要求\n先修 P1-01\n### P2\n| P2-01 | 待修复 |";
        assert_eq!(given(&format!("{kept}\n## 结论\n需修改")), kept);
    }

    #[test]
    fn what_only_looks_like_its_end_does_not_end_it() {
        // The commit named within it; figures alone; a number opening a line; a
        // note in code.
        for row in [
            "受审版本：abcdef1",
            "# **0**",
            "#7-P1-02 的失败路径：",
            "```python\n# 读取记录\n```",
        ] {
            let kept = format!("## 问题台账\n| P1-01 | 待修复 |\n{row}\n| P1-02 | 待修复 |");
            assert_eq!(given(&format!("{kept}\n{CLOSING}")), kept);
        }
        // Closing lines written at the head of the answer end nothing after them.
        let kept = "## 问题台账\n| P1-01 | 待修复 |";
        assert_eq!(given(&format!("{CLOSING}\n{kept}")), kept);
    }

    #[test]
    fn a_fix_names_what_is_open_across_its_parts() {
        // Of one in both, the later state stands.
        let last = "## 上一轮问题台账对账\n- P1-01：待修复\n- P1-02：待修复";
        let new = "## 问题台账\n- P1-01：已验证关闭\n- P1-03：待修复";
        let reply = format!("先看问题台账。\n{last}\n## 证据\n通过\n{new}\n{CLOSING}");
        assert_eq!(open_numbers(&reply), ["P1-02", "P1-03"]);
    }
}
