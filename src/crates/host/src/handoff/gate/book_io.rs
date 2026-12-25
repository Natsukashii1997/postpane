//! What the review gate reads and keeps (#347): an answer's problem ledger
//! and the commit it says it reviewed, the brief's commit, the review cap
//! set in `<data>/chatgpt/config.json`, and every answer kept in full.
use super::gate::{CHOICES, UNLIMITED};
use super::{folder, key, write_private};
use agent_hud_runtime::chatgpt::files::set_config;
use serde_json::Value;
use std::path::Path;

/// The longest problem ledger carried into the next review.
const LEDGER_KEPT: usize = 32 * 1024;

/// An answer's problem ledger: all it keeps under headings naming 「问题台账」
/// (last round's settled under one, the new ones under another), each part up to
/// the next heading as high as its own; smaller ones within it (grouping by
/// severity) stay in. Under no such heading, from where it is first named up to
/// any heading; the whole answer when it names none.
pub fn ledger(reply: &str) -> String {
    let named = |line: &str| line.contains("问题台账");
    // Each line with how high a heading it is, 0 when none: a number opening a
    // line (「#12-P1-01」), figures alone (「# **43**」) and code only look like one.
    let mut code = false;
    let lines = reply.lines().map(|line| {
        let mark = line.trim_start();
        code ^= mark.starts_with("```");
        let words = mark.trim_start_matches('#');
        let heads = !code && words.starts_with(' ') && words.chars().any(char::is_alphabetic);
        (line, if heads { mark.len() - words.len() } else { 0 })
    });
    let lines = lines.collect::<Vec<_>>();
    let headed = lines.iter().any(|(l, at)| *at > 0 && named(l));
    // Of the commits an answer names, the last is in its closing lines.
    let commit = |l: &str| l.trim().starts_with("受审版本");
    let closing = lines.iter().rposition(|(l, _)| commit(l));
    let (mut text, mut own) = (Vec::new(), 0);
    for (n, (line, at)) in lines.into_iter().enumerate() {
        if (1..=own).contains(&at) || closing == Some(n) {
            own = 0;
        }
        if own == 0 && named(line) && (at > 0 || !headed && text.is_empty()) {
            own = if at > 0 { at } else { usize::MAX };
        }
        if own > 0 {
            text.push(line);
        }
    }
    let text = match text.is_empty() {
        true => reply.to_owned(),
        false => text.join("\n"),
    };
    let text = text.trim();
    if text.chars().count() <= LEDGER_KEPT {
        return text.to_owned();
    }
    let cut = text.chars().take(LEDGER_KEPT).collect::<String>();
    format!("{cut}…（过长，已截断）")
}

/// The commit an answer says it reviewed: 「受审版本：<sha>」 among its last lines.
pub fn reviewed_commit(reply: &str) -> Option<String> {
    reply
        .lines()
        .rev()
        .map(|l| l.replace("**", "").replace('`', ""))
        .filter(|l| !l.trim().is_empty())
        .take(6)
        .find_map(|l| {
            let rest = l.trim().strip_prefix("受审版本")?;
            commit_in(rest)
        })
}

/// The P0 and P1 an answer says are still open, from its 「未决：P0 n，P1 n」
/// line among the last few (review contract §4); None when there is none,
/// or when the newest such line cannot be read (an older one never stands in).
pub fn open_blockers(reply: &str) -> Option<(u32, u32)> {
    let count = |text: &str, tag: &str| -> Option<u32> {
        let rest = &text[text.find(tag)? + tag.len()..];
        let digits: String = rest
            .trim_start_matches(|c: char| c.is_whitespace() || matches!(c, ':' | '：' | '='))
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        digits.parse().ok()
    };
    reply
        .lines()
        .rev()
        .map(|l| l.replace("**", "").replace('`', ""))
        .filter(|l| !l.trim().is_empty())
        .take(6)
        .find_map(|l| l.trim().strip_prefix("未决").map(str::to_ascii_uppercase))
        .and_then(|rest| Some((count(&rest, "P0")?, count(&rest, "P1")?)))
}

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

/// The commit a brief names for review: a full hash on a line about the head.
pub fn head_in(brief: &str) -> Option<String> {
    brief
        .lines()
        .filter(|l| l.to_ascii_lowercase().contains("head"))
        .find_map(|l| commit_in(l).filter(|c| c.len() == 40))
}

/// The first commit hash in `text`, 7 to 40 hex digits.
fn commit_in(text: &str) -> Option<String> {
    text.split(|c: char| !c.is_ascii_hexdigit())
        .find(|w| (7..=40).contains(&w.len()) && w.chars().any(|c| c.is_ascii_digit()))
        .map(str::to_ascii_lowercase)
}

/// Whether two hashes name the same commit: one starts the other, seven
/// digits at least.
pub fn same_commit(a: &str, b: &str) -> bool {
    let (a, b) = (a.to_ascii_lowercase(), b.to_ascii_lowercase());
    a.len().min(b.len()) >= 7 && (a.starts_with(&b) || b.starts_with(&a))
}

/// The cap set in `<data>/chatgpt/config.json`, read where messages read it too.
pub use agent_hud_runtime::chatgpt::files::review_limit;
/// Sets the cap, one of `CHOICES` (#631).
pub fn set_review_limit(data: &Path, limit: u32) -> Result<u32, String> {
    if !CHOICES.contains(&limit) {
        return Err("跨AI审核轮数上限只能选 3、5、7、10 轮或不限".to_string());
    }
    let value = if limit == UNLIMITED {
        Value::Null
    } else {
        serde_json::json!(limit)
    };
    set_config(data, "reviewLimit", value)?;
    Ok(limit)
}

/// Keeps answer `n` of handoff `id` in full, in `<data>/chatgpt/replies/`.
pub fn archive(data: &Path, id: &str, n: usize, reply: &str) -> Result<(), String> {
    let directory = folder(data).join("replies");
    agent_hud_runtime::chatgpt::files::private_directory(&directory)?;
    let name = format!("{}{}.md", reply_prefix(id, n), &key(reply)[..8]);
    write_private(data, "reply", reply.as_bytes(), &directory.join(name))
}

fn reply_prefix(id: &str, n: usize) -> String {
    format!("{id}-{n:02}-")
}

pub(in crate::handoff) fn persist(data: &Path, book: &mut super::Book) -> Result<(), String> {
    slim_kept(data, book);
    let saved = super::save(data, book);
    book.save_pending = saved.is_err();
    saved
}

/// Ended handoffs keep their answers as excerpts (#347), so the file stays
/// small enough to read back: each kept whole in `replies/` first, and
/// one that cannot be kept stays whole (P2-05).
pub fn slim_kept(data: &Path, book: &mut super::Book) {
    let mut paths = None;
    for h in book.list.iter_mut().filter(|h| !h.live()) {
        let replies = h
            .steps
            .iter_mut()
            .filter(|s| s.kind == super::StepKind::Reply);
        for (n, step) in replies.enumerate() {
            let Some(text) = step.text.as_mut() else {
                continue;
            };
            let chars = text.chars().count();
            if chars <= super::EXCERPT {
                continue;
            }
            // Only enumerate the directory once, and only if an answer needs checking.
            let paths = paths.get_or_insert_with(|| {
                std::fs::read_dir(folder(data).join("replies"))
                    .into_iter()
                    .flatten()
                    .flatten()
                    .map(|entry| {
                        (
                            entry.file_name().to_string_lossy().into_owned(),
                            entry.path(),
                        )
                    })
                    .collect::<std::collections::BTreeMap<_, _>>()
            });
            // A full archive can cover either kind of excerpt already in the book.
            // A shorter copy does not justify cutting a full reply that is still here.
            let excerpt_prefix = if chars == super::EXCERPT + 1 || chars == super::REPLY_KEPT + 1 {
                text.strip_suffix('…')
            } else {
                None
            };
            let prefix = reply_prefix(&h.id, n + 1);
            let kept = paths
                .range(prefix.clone()..)
                .take_while(|(name, _)| name.starts_with(&prefix))
                .filter_map(|(_, file)| std::fs::read_to_string(file).ok())
                .any(|saved| {
                    saved == *text
                        || excerpt_prefix.is_some_and(|start| {
                            saved.len() > start.len() && saved.starts_with(start)
                        })
                });
            if kept || archive(data, &h.id, n + 1, text).is_ok() {
                *text = super::excerpt(text, super::EXCERPT);
            }
        }
    }
}
/// Answer `n` of handoff `id` as kept in full, when it is.
pub fn archived(data: &Path, id: &str, n: usize) -> Option<String> {
    let prefix = reply_prefix(id, n);
    // Kept twice (an answer cut before it was kept, L3 P2-10): the whole
    // one is the longest.
    std::fs::read_dir(folder(data).join("replies"))
        .ok()?
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with(&prefix))
        .filter_map(|e| std::fs::read_to_string(e.path()).ok())
        .max_by_key(String::len)
}
/// Moves an unreadable `handoffs.json` aside, beside it, so it is never
/// written over: what it held stays for the person to look at.
pub(super) fn set_aside(path: &Path) {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let aside = path.with_file_name(format!("handoffs.unreadable-{stamp}.json"));
    match std::fs::rename(path, &aside) {
        Ok(()) => agent_hud_runtime::note!(
            "handoffs.json could not be read; kept as {}",
            aside.display()
        ),
        Err(error) => {
            agent_hud_runtime::note!("handoffs.json could not be read nor set aside: {error}")
        }
    }
}
