//! What a self-check found, kept in `<数据目录>/self-check/`: `<日期>.json`
//! for the command to say, `<日期>.md` for the person to read. A day not run
//! is kept the same way, with why.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

/// One thing looked at: what it is, whether it stands, and what was found.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(super) struct Finding {
    pub(super) name: String,
    pub(super) ok: bool,
    pub(super) text: String,
}
impl Finding {
    pub(super) fn new(name: &str, ok: bool, text: impl Into<String>) -> Self {
        Self {
            name: name.to_owned(),
            ok,
            text: text.into(),
        }
    }
}

/// A day's result: passed, failed, or (`passed: None`) not run.
#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Outcome {
    pub(super) date: String,
    pub(super) at: String,
    pub(super) passed: Option<bool>,
    pub(super) summary: String,
    #[serde(default)]
    pub(super) findings: Vec<Finding>,
}
impl Outcome {
    /// From what was found: passed when every finding stands.
    pub(super) fn of(date: &str, at: &str, findings: Vec<Finding>) -> Self {
        let failed: Vec<_> = findings.iter().filter(|f| !f.ok).collect();
        let summary = if failed.is_empty() {
            findings
                .iter()
                .filter(|f| f.name != STOPS)
                .map(|f| f.text.as_str())
                .collect::<Vec<_>>()
                .join("；")
        } else {
            failed
                .iter()
                .map(|f| format!("{}：{}", f.name, f.text))
                .collect::<Vec<_>>()
                .join("；")
        };
        Self {
            date: date.to_owned(),
            at: at.to_owned(),
            passed: Some(failed.is_empty()),
            summary,
            findings,
        }
    }
    /// The one line the command says of it. A failed day says 失败, which
    /// the automation checkup picks out of the command's log.
    pub(super) fn line(&self) -> String {
        let verdict = match self.passed {
            Some(true) => "通过",
            Some(false) => "失败",
            None => "没跑成",
        };
        format!("{} 结果{}：{}", self.date, verdict, self.summary)
    }
    fn markdown(&self) -> String {
        let mut text = format!(
            "# 驿窗自检 {}\n\n- 时间：{}\n- 结论：{}\n\n",
            self.date,
            self.at,
            self.line()
        );
        for finding in &self.findings {
            let mark = if finding.ok { "✅" } else { "❌" };
            text.push_str(&format!("- {mark} {}：{}\n", finding.name, finding.text));
        }
        text
    }
}

/// The name of the finding that only lists what PostPane stopped on its own.
pub(super) const STOPS: &str = "驿窗自己停下的地方";

pub(super) fn folder(data: &Path) -> PathBuf {
    data.join("self-check")
}

/// Writes `bytes` to `path` whole, readable by this user only.
pub(super) fn save(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let parent = path.parent().ok_or("no folder")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let temporary = path.with_extension("tmp");
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    crate::system::private_output(&mut options);
    let mut file = options.open(&temporary).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    fs::rename(&temporary, path).map_err(|e| e.to_string())
}

/// Keeps `outcome` as its day's result.
pub(super) fn write(data: &Path, outcome: &Outcome) -> Result<(), String> {
    let folder = folder(data);
    let json = serde_json::to_vec_pretty(outcome).map_err(|e| e.to_string())?;
    save(&folder.join(format!("{}.json", outcome.date)), &json)?;
    save(
        &folder.join(format!("{}.md", outcome.date)),
        outcome.markdown().as_bytes(),
    )
}

/// Keeps `day` as not run, for `why`; a day already kept is left.
pub(super) fn missed(data: &Path, day: &str, why: &str) {
    if folder(data).join(format!("{day}.json")).exists() {
        return;
    }
    let outcome = Outcome {
        date: day.to_owned(),
        at: super::gate::stamp(),
        passed: None,
        summary: why.to_owned(),
        findings: vec![],
    };
    if let Err(error) = write(data, &outcome) {
        println!("{day} 没跑成的记录没写下（{error}）");
    }
}

/// The newest day kept, with the line the command says of it.
pub(super) fn newest(data: &Path) -> Option<(String, String)> {
    let days = fs::read_dir(folder(data)).ok()?;
    let newest = days
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter_map(|name| name.strip_suffix(".json").map(str::to_owned))
        .filter(|day| day.len() == 10 && day.as_bytes()[4] == b'-')
        .max()?;
    let bytes = fs::read(folder(data).join(format!("{newest}.json"))).ok()?;
    let outcome: Outcome = serde_json::from_slice(&bytes).ok()?;
    Some((newest, outcome.line()))
}
