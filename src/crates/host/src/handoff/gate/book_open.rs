//! What an answer's problem ledger leaves open (#788): the numbers of its P0
//! and P1, by which a fix is asked for.
use super::{ledger, open_blockers};

/// The numbers of the P0 and P1 an answer's ledger leaves open (#788), one that
/// waits on a decision saying so. A row opens with its number, and its one state
/// stands beside it or on the line under it. None when the ledger is written
/// another way, or does not come to what 「未决」 counts: a number missed or
/// misread would send the session past a fix it owes.
pub fn open_numbers(reply: &str) -> Vec<String> {
    const OPEN: [&str; 3] = ["待修复", "待复核", "待决策"];
    const SHUT: [&str; 3] = ["已验证关闭", "判定不成立", "范围外转单"];
    let named = |text: &str| {
        text.split(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '#' | '-')))
            .find(|word| severity(word).is_some())
            .map(str::to_owned)
    };
    let (mut rows, mut above) = (std::collections::BTreeMap::new(), None);
    for line in ledger(reply).lines() {
        let line = line.replace(['*', '`'], "");
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        // Past the first word a number is one the row tells of, not its own.
        let words = line.find(|c: char| !c.is_ascii() && c.is_alphabetic());
        let number = named(&line[..words.unwrap_or(line.len())]);
        let told = number.is_none() && named(line).is_some();
        // A heading is over the rows after it, never the state of the one before.
        let under = above.take().filter(|_| !line.starts_with('#'));
        let states = OPEN.iter().chain(&SHUT).filter(|s| line.contains(**s));
        match (number.clone().or(under), &states.collect::<Vec<_>>()[..]) {
            (_, []) => above = number,
            (Some(number), [state]) if !told => {
                rows.insert(number, **state);
            }
            (None, _) if !rows.is_empty() => {}
            // Rows grouped under their states, last round's state beside this
            // one's, or another row told of under this one: which is whose, or
            // which stands, is not to be told here.
            _ => return Vec::new(),
        }
    }
    rows.retain(|_, state| OPEN.contains(state));
    let count = |level| rows.keys().filter(|n| severity(n) == Some(level)).count() as u32;
    if open_blockers(reply) != Some((count("P0"), count("P1"))) {
        return Vec::new();
    }
    rows.retain(|number, _| matches!(severity(number), Some("P0" | "P1")));
    rows.into_iter()
        .map(|(number, state)| match state {
            "待决策" => format!("{number}（待决策）"),
            _ => number,
        })
        .collect()
}

/// How severe a ledger number says it is: 「P1」 of 「P1-03」 or 「PP652-P1-01」.
fn severity(number: &str) -> Option<&str> {
    let (head, n) = number.rsplit_once('-')?;
    let level = head.rsplit('-').next()?;
    let counted = !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit());
    (counted && matches!(level, "P0" | "P1" | "P2" | "P3")).then_some(level)
}
