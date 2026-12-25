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
    fn a_heading_after_code_is_one_again() {
        // Code closed before it hides neither where it starts nor where it ends.
        let kept = "## 问题台账\n| P1-01 | 待修复 |";
        for fence in ["```", "```sh"] {
            let code = format!("{fence}\n# 读取记录\n```");
            let reply = format!("# 审查\n{code}\n{kept}\n## 结论\n需修改");
            assert_eq!(given(&reply), kept, "{fence}");
        }
    }

    #[test]
    fn a_title_all_in_bold_heads_it_too() {
        // Under any heading (#792), so up to the next one; a smaller title within a
        // part starts none.
        let other = "## 三、其余问题台账\n| P2-01 | 已验证关闭 |\n**上一轮问题台账**\n| P2-02 | 已验证关闭 |";
        for title in [
            "**最终问题台账**",
            "****问题台账：****",
            "**问题台账（P0 0，P1 1）**：",
        ] {
            let kept = format!("{title}\n| P1-01 | 待复核 |");
            let reply = format!("{other}\n## 四、证据\n通过\n{kept}\n### 附录\n正文");
            assert_eq!(given(&reply), format!("{other}\n{kept}"), "{title}");
        }
        // What is said of it in bold is no title.
        for said in [
            "**没有要新增的问题台账项。**",
            "**另有一处缺口，见问题台账**",
            "**问题台账仍有 1 条待修复，不能合入**",
            "**问题台账**见上；**不再列**",
            "**问题台账和上轮一样\n没有新增**",
            "**另外两条\n都已写进问题台账**",
        ] {
            let reply = format!("{other}\n## 四、证据\n{said}\n正文\n{CLOSING}");
            assert_eq!(given(&reply), other, "{said}");
        }
    }

    #[test]
    fn a_title_in_bold_takes_nothing_from_a_ledger_under_no_heading() {
        // The ledger is where it is first named, though a title comes after it.
        let first = "问题台账：\n- P1-01：已验证关闭\n- P1-02：待修复";
        let last = "**上一轮问题台账**\n- P1-01：待修复";
        let closing = CLOSING.replace("P1 2", "P1 1");
        let reply = format!("## 审查意见\n{first}\n## 附录\n{last}\n{closing}");
        assert_eq!(given(&reply), first);
        assert_eq!(open_numbers(&reply), ["P1-02"]);
        // With no heading between, both go along, and neither state is taken for sure.
        let reply = format!("{first}\n{last}\n{closing}");
        assert_eq!(given(&reply), format!("{first}\n{last}"));
        assert!(open_numbers(&reply).is_empty());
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

/// The numbers a fix names from it (`gate/book_open.rs`, #788).
mod book_open {
    use super::{open_numbers, CLOSING};

    /// What is named of a ledger in two parts that leaves one P1 open.
    fn named(first: &str, second: &str) -> Vec<String> {
        let closing = CLOSING.replace("P1 2", "P1 1");
        open_numbers(&format!(
            "## 一、问题台账\n{first}\n{second}\n## 三、结论\n{closing}"
        ))
    }

    #[test]
    fn a_state_over_its_rows_in_a_later_part_names_none() {
        // P1-02 is the open one: the state after P1-01 is not its own, though the
        // counts agree (#792).
        for (shut, open) in [
            ("**已验证关闭**", "**待修复**"),
            ("已验证关闭：", "待修复："),
            ("### 已验证关闭", "### 待修复"),
            ("### 关闭", "### 待修复"),
        ] {
            let second =
                format!("## 二、本轮问题台账\n{shut}\n- P1-01：超时\n{open}\n- P1-02：重复写");
            for last in ["待修复", "已验证关闭"] {
                let first = format!("- P1-01：{last}");
                assert!(named(&first, &second).is_empty(), "{first}\n{second}");
            }
        }
        // Nor when the part has a row with its own state first, or is one with what
        // comes before; a table's head may stand between.
        for grouped in [
            "**已验证关闭**\n- P1-01：超时\n**待修复**\n- P1-02：重复写",
            "### 已验证关闭（1 条）\n| 编号 | 问题 |\n| --- | --- |\n| P1-01 | 超时 |\n### 待修复（1 条）\n| 编号 | 问题 |\n| --- | --- |\n| P1-02 | 重复写 |",
        ] {
            for part in ["## 二、本轮问题台账\n- P2-01：待修复", "### 本轮"] {
                let second = format!("{part}\n{grouped}");
                assert!(named("- P1-01：待修复", &second).is_empty(), "{second}");
            }
        }
        // Nor when it writes a state before the number it is of.
        for opening in ["", "- P1-01：没有再出现\n说明见上\n"] {
            let second =
                format!("## 二、本轮问题台账\n{opening}- 已验证关闭：P1-01\n- 待修复：P1-02");
            assert!(named("- P1-01：待修复", &second).is_empty(), "{second}");
        }
        // Nor is a state in the title of a part that of the row before it.
        let titled = "**本轮问题台账（待修复 1 条）**\n- P1-03：丢字";
        assert!(named("- P1-01：已验证关闭\n- P1-02：重复写", titled).is_empty());
    }

    #[test]
    fn one_settled_then_open_again_names_none() {
        // Last round's states may come after this one's: which stands is not told.
        for (this, last) in [
            ("已验证关闭", "待修复"),
            ("判定不成立", "待复核"),
            ("范围外转单", "待决策"),
        ] {
            let first = format!("- P1-01：{this}\n- P1-02：待修复");
            let second = format!("## 二、上一轮问题台账\n- P1-01：{last}\n- P1-02：已验证关闭");
            assert!(named(&first, &second).is_empty(), "{first}\n{second}");
        }
        // Waiting on the person is settled too: it is not the session's to fix.
        assert!(named("- P1-01：待决策", "## 二、上一轮问题台账\n- P1-01：待修复").is_empty());
    }

    #[test]
    fn what_later_parts_plainly_say_is_still_named() {
        let read =
            |first: &str, second: &str| named(first, &format!("## 二、本轮问题台账\n{second}"));
        // Settled since; said alike twice; or told of after the rows.
        for first in ["- P1-01：待修复", "- P1-01：待决策"] {
            let numbers = read(first, "- P1-01：待决策");
            assert_eq!(numbers, ["P1-01（待决策）"], "{first}");
        }
        for (first, second) in [
            ("- P1-01：待决策\n- P1-02：待修复", "- P1-01：已验证关闭"),
            (
                "- P1-01：已验证关闭",
                "- P1-02：待修复\n问题台账只剩这一条\n以上待修复 1 条",
            ),
            (
                "- P1-01：已验证关闭",
                "- P1-02：待修复\n### 判断\n1 条已验证关闭，1 条没有。\n1. P1-02：补重试",
            ),
            (
                "- P1-02：待修复",
                "- P1-01：已验证关闭\n以上已验证关闭 1 条",
            ),
            (
                "- P1-01：已验证关闭",
                "- P1-02：待修复\n以上 1 条待修复，做法见下\n1. P1-02：补重试",
            ),
        ] {
            assert_eq!(read(first, second), ["P1-02"], "{first}\n{second}");
        }
        // A count of the rows before it is over none after a heading, a new part or
        // a row with its own state.
        for next in ["### P1", "**新增问题台账**", "- P2-02：待修复"] {
            let second =
                format!("- P2-01：待修复\n以上待修复 1 条\n{next}\n- P1-02：重复写\n待修复");
            assert_eq!(read("- P1-01：已验证关闭", &second), ["P1-02"], "{second}");
        }
    }
}
