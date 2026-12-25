//! The ChatGPT conversations OpenAI's desktop app lists (#796). They run on
//! OpenAI's servers, so no log of theirs is on this computer. For its own
//! sidebar the app keeps a catalogue of them, brought up to date while it is
//! in use, and for each turn it sends a record to take the answer up again
//! with. Both are read as they stand. Of a record only its conversation and
//! its end are read: the rest of it is a key to the conversation.
use super::{conversation_id, session_id};
use crate::codex::at_work::AtWork;
use crate::l10n;
use crate::naming::surfaces::{Category, Surface};
use crate::sqlite::{rows, DatabaseFailure};
use crate::transcript::live::ABANDONED_MS;
use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    time::{Duration, SystemTime},
};

/// The app, which opens a conversation's address on chatgpt.com by itself.
pub const BUNDLE: &str = "com.openai.codex";
/// The navigation target of a conversation in the app.
pub const NAVIGATION_KIND: &str = "chatgpt-app-conversation";

/// How long after its turn was sent a record ends.
const RECORD_MS: i64 = 4 * 3_600_000;
/// The catalogue's `chatgpt_async_status` of a conversation at work:
/// streaming, or in a voice call; 4 is an answer not read yet.
const WORKING: [i64; 3] = [3, 5, 6];
/// The `conversation_origin` of the app's Work conversations. The app itself
/// goes by the status of these alone: an ordinary chat can keep a stale one.
const WORK: &str = "tpp";
/// A busy app may hold its database this long before a read gives up.
const WAIT: Duration = Duration::from_millis(250);

/// The app's files, in Codex's home, which it shares with Codex.
#[derive(Clone, Debug, PartialEq)]
pub struct Files {
    catalogue: PathBuf,
    state: PathBuf,
}

/// What tells whether the files changed: each one's time and size, a
/// database's write-ahead log included.
pub type Stamp = [Option<(SystemTime, u64)>; 4];

impl Files {
    /// The files beside the first of Codex's session folders in `roots`.
    pub fn beside(roots: &[(PathBuf, &'static str)]) -> Option<Self> {
        let home = roots
            .iter()
            .find(|(path, source)| *source == crate::codex::AGENT.id && path.ends_with("sessions"))
            .and_then(|(path, _)| path.parent())?;
        Some(Self {
            catalogue: home.join("sqlite/codex.db"),
            state: home.join(".codex-global-state.sqlite"),
        })
    }

    pub fn stamp(&self) -> Stamp {
        let logged = |path: &Path| {
            let mut name = path.as_os_str().to_owned();
            name.push("-wal");
            PathBuf::from(name)
        };
        [
            self.catalogue.clone(),
            logged(&self.catalogue),
            self.state.clone(),
            logged(&self.state),
        ]
        .map(|path| {
            let metadata = path.metadata().ok()?;
            Some((metadata.modified().ok()?, metadata.len()))
        })
    }

    /// The Codex threads the app has at work.
    pub fn at_work(&self) -> Result<AtWork, DatabaseFailure> {
        AtWork::read(&self.catalogue, WAIT)
    }

    /// The conversations that changed since `since`, or that the app sent a
    /// turn in since. A Mac without the app has none; any other failure
    /// means the app keeps them otherwise than this reads them.
    pub fn read(&self, since: i64, now: i64) -> Result<Vec<Conversation>, DatabaseFailure> {
        if !self.catalogue.is_file() {
            return Ok(vec![]);
        }
        let mut sent = self.sent(since, now)?;
        let named = json!(sent.keys().collect::<Vec<_>>()).to_string();
        let seconds = (since / 1000).to_string();
        let mut found = Vec::new();
        for row in rows(&self.catalogue, CATALOGUE, &[&seconds, &named], WAIT)? {
            let [id, title, project, origin, updated, status, deleted] = row.as_slice() else {
                continue;
            };
            let Some(id) = id.as_str().filter(|id| conversation_id(id)) else {
                continue;
            };
            let text = |value: &Value| {
                let text = value.as_str().map(str::trim)?;
                (!text.is_empty()).then(|| text.to_owned())
            };
            let sent = sent.remove(id);
            if deleted == 1 {
                continue;
            }
            found.push(Conversation {
                id: id.to_owned(),
                title: text(title),
                project: text(project),
                work: origin == WORK,
                updated: updated.as_f64().map(|at| (at * 1000.0) as i64),
                working: origin == WORK && status.as_i64().is_some_and(|at| WORKING.contains(&at)),
                sent,
            });
        }
        found.extend(sent.into_iter().map(|(id, at)| Conversation {
            id,
            sent: Some(at),
            ..Conversation::default()
        }));
        Ok(found)
    }

    /// When the app last sent a turn in each conversation it holds a record
    /// of. One that would have been sent after `now` ends on other terms
    /// than those known here, and says nothing.
    fn sent(&self, since: i64, now: i64) -> Result<HashMap<String, i64>, DatabaseFailure> {
        let records = match rows(&self.state, RECORDS, &[], WAIT) {
            Err(DatabaseFailure::Missing) => vec![],
            records => records?,
        };
        let sent = records.iter().filter_map(|record| {
            let id = record.first()?.as_str().filter(|id| conversation_id(id))?;
            let at = record.get(1)?.as_i64()? - RECORD_MS;
            (since..=now + 60_000)
                .contains(&at)
                .then(|| (id.to_owned(), at))
        });
        Ok(sent.collect())
    }
}

/// The catalogue's conversations changed since a time (in seconds), and those
/// of the ids given.
const CATALOGUE: &str = "SELECT thread_id, display_title, project_id, conversation_origin, \
     source_updated_at, chatgpt_async_status, missing_candidate FROM local_thread_catalog \
     WHERE source_kind = 'chatgpt' AND (source_updated_at >= ?1 \
     OR thread_id IN (SELECT value FROM json_each(?2)))";
/// Each record's conversation, the second word of its key, and its end.
const RECORDS: &str =
    "SELECT CASE WHEN json_valid(record.key) THEN json_extract(record.key, '$[1]') END, \
     json_extract(record.value, '$.expiresAtMs') \
     FROM settings, json_each(settings.value) AS record \
     WHERE settings.key = 'chatgpt-conversation-resume-tokens-v1'";

/// A conversation as the app last knew it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Conversation {
    pub id: String,
    /// None while the app has not catalogued a new conversation yet.
    pub title: Option<String>,
    pub project: Option<String>,
    /// A Work conversation: its status says whether it is at work.
    pub work: bool,
    /// When it last changed on the server.
    pub updated: Option<i64>,
    /// Whether the server had it at work then.
    pub working: bool,
    /// When this app last sent a turn in it.
    pub sent: Option<i64>,
}

/// How a conversation's latest turn stands.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Turn {
    /// At work since the time given, when that is known.
    Working(Option<i64>),
    /// Whether it still is, nobody here can tell: it was when last heard of,
    /// half an hour ago or more; or it is an ordinary chat's, whose end the
    /// app never tells.
    Unsure,
    /// Answered, with when it was sent if this app sent it: a Work
    /// conversation the app has at work no more.
    Answered(Option<i64>),
    /// Nothing is known of one: an ordinary chat that changed, by an answer
    /// or as it was renamed or moved.
    Unknown,
}

impl Conversation {
    /// The time of the newest thing known of it.
    pub fn heard(&self) -> i64 {
        self.updated.max(self.sent).unwrap_or(0)
    }

    pub fn turn(&self, now: i64) -> Turn {
        // Sent since the server's last word, which is of the turn before.
        let ahead = self.sent > self.updated;
        // The turn sent here, while its record would still be kept.
        let sent = self.sent.filter(|sent| self.heard() - sent < RECORD_MS);
        let lately = now - self.heard() < ABANDONED_MS;
        match (ahead || self.working, lately) {
            (true, true) => Turn::Working(sent),
            (true, false) if self.work => Turn::Unsure,
            (false, _) if self.work => Turn::Answered(sent),
            // An ordinary chat's status can be a stale one, and the time it
            // changed is as well that of its answer's first words.
            (false, true) if sent.is_some() => Turn::Unsure,
            _ => Turn::Unknown,
        }
    }

    /// When `turn` next changes with nothing new heard.
    pub fn next_change(&self, now: i64) -> Option<i64> {
        let due = self.heard() + ABANDONED_MS;
        (due > now && self.turn(due) != self.turn(now)).then_some(due)
    }

    /// Its row in the session list; none for one not catalogued half an hour
    /// after its turn was sent, as a temporary chat: the app keeps it nowhere.
    pub fn row(&self, now: i64) -> Option<Value> {
        let turn = self.turn(now);
        if self.updated.is_none() && turn == Turn::Unknown {
            return None;
        }
        let id = session_id(&self.id);
        let heard = iso(self.heard());
        let mut facts = json!({"turnId": null, "turnStartedAt": null, "outcome": null, "endedAt": null,
            "limitedUntil": null, "observedAt": heard, "lastEventAt": heard, "activity": null, "requests": []});
        let state = match turn {
            Turn::Working(_) => "running",
            Turn::Unsure => "unverified",
            Turn::Answered(_) | Turn::Unknown => "idle",
        };
        // A receipt tells of a turn with an id: of one sent here alone.
        if let Turn::Working(Some(sent)) | Turn::Answered(Some(sent)) = turn {
            facts["turnId"] = json!(format!("sent-{sent}"));
            facts["turnStartedAt"] = json!(iso(sent));
        }
        if let Turn::Answered(_) = turn {
            facts["outcome"] = json!("completed");
            facts["endedAt"] = json!(heard);
        }
        let title = self.title.clone();
        let origin = Surface::new(Category::Desktop, super::AGENT.id).tag();
        Some(json!({
            "id": id,
            "source": super::AGENT.id,
            "title": title.unwrap_or_else(|| l10n::text("新对话", "New chat")),
            "model": "Unknown",
            "cwd": null,
            "updatedAt": heard,
            "lastMessageAt": heard,
            "state": state,
            "tokens": 0,
            "cost": null,
            "contextPercent": null,
            "logPath": null,
            "parentId": null,
            "usageStatus": "unavailable",
            "evidence": "chatgpt-app",
            "review": false,
            "origins": {"init": origin, "latest": origin},
            "navigationTarget": {"kind": NAVIGATION_KIND, "id": self.id},
            "liveFacts": facts,
        }))
    }
}

fn iso(at: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(at)
        .unwrap_or_default()
        .to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    const MINUTE: i64 = 60_000;
    const NOW: i64 = 1_798_000_000_000;

    fn app(home: &Path) -> (Connection, Connection) {
        std::fs::create_dir_all(home.join("sqlite")).unwrap();
        let catalogue = Connection::open(home.join("sqlite/codex.db")).unwrap();
        catalogue
            .execute_batch(
                "CREATE TABLE local_thread_catalog (host_id TEXT NOT NULL, thread_id TEXT NOT NULL,
                 display_title TEXT NOT NULL, source_updated_at REAL NOT NULL, source_kind TEXT NOT NULL,
                 missing_candidate INTEGER NOT NULL DEFAULT 0, project_id TEXT, conversation_origin TEXT,
                 chatgpt_async_status INTEGER, PRIMARY KEY (host_id, thread_id));",
            )
            .unwrap();
        let state = Connection::open(home.join(".codex-global-state.sqlite")).unwrap();
        state
            .execute_batch(
                "CREATE TABLE settings (scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
                 PRIMARY KEY (scope, key)) WITHOUT ROWID;",
            )
            .unwrap();
        (catalogue, state)
    }

    fn files(home: &Path) -> Files {
        Files::beside(&[
            (home.join("session_index.jsonl"), "codex-index"),
            (home.join("sessions"), "codex"),
        ])
        .unwrap()
    }

    #[allow(clippy::too_many_arguments)]
    fn list(
        catalogue: &Connection,
        id: &str,
        updated: i64,
        kind: &str,
        origin: Option<&str>,
        project: Option<&str>,
        status: Option<i64>,
        missing: i64,
    ) {
        catalogue
            .execute(
                "INSERT OR REPLACE INTO local_thread_catalog VALUES ('h', ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                rusqlite::params![id, format!("对话 {id}"), updated as f64 / 1000.0, kind, missing, project, origin, status],
            )
            .unwrap();
    }

    fn records(state: &Connection, sent: &[(&str, i64)]) {
        let value = sent
            .iter()
            .map(|(id, at)| {
                let key = json!([r#"["user-1","account-1"]"#, id]).to_string();
                let record = json!({"expiresAtMs": at + RECORD_MS, "promptMessageId": "m", "token": "secret", "turnTraceId": "t"});
                (key, record)
            })
            .collect::<serde_json::Map<_, _>>();
        state
            .execute(
                "INSERT OR REPLACE INTO settings VALUES ('owner', 'chatgpt-conversation-resume-tokens-v1', ?1)",
                [Value::Object(value).to_string()],
            )
            .unwrap();
    }

    #[test]
    fn the_catalogue_and_the_records_say_what_each_conversation_last_did() {
        let home = tempfile::tempdir().unwrap();
        let (catalogue, state) = app(home.path());
        let hour = 60 * MINUTE;
        list(
            &catalogue,
            "work",
            NOW - hour,
            "chatgpt",
            Some("tpp"),
            None,
            Some(3),
            0,
        );
        list(
            &catalogue,
            "read",
            NOW - hour,
            "chatgpt",
            Some("tpp"),
            Some("g-p-1"),
            None,
            0,
        );
        list(
            &catalogue,
            "unread",
            NOW - hour,
            "chatgpt",
            Some("tpp"),
            None,
            Some(4),
            0,
        );
        // An ordinary chat keeps a status nobody clears.
        list(
            &catalogue,
            "stuck",
            NOW - hour,
            "chatgpt",
            None,
            None,
            Some(3),
            0,
        );
        list(
            &catalogue,
            "old",
            NOW - 90 * 24 * hour,
            "chatgpt",
            None,
            None,
            None,
            0,
        );
        // Long untouched, and taken up again a minute ago.
        list(
            &catalogue,
            "again",
            NOW - 90 * 24 * hour,
            "chatgpt",
            None,
            None,
            None,
            0,
        );
        list(
            &catalogue,
            "deleted",
            NOW - hour,
            "chatgpt",
            None,
            None,
            None,
            1,
        );
        list(
            &catalogue,
            "thread",
            NOW - hour,
            "vscode",
            None,
            None,
            None,
            0,
        );
        records(
            &state,
            &[
                ("work", NOW - 61 * MINUTE),
                ("again", NOW - MINUTE),
                ("new", NOW - MINUTE),
                // Not four hours to its end: the app keeps them otherwise now.
                ("odd", NOW + hour),
            ],
        );
        let mut read = files(home.path()).read(NOW - 30 * 24 * hour, NOW).unwrap();
        read.sort_by(|a, b| a.id.cmp(&b.id));
        let conversation =
            |id: &str, updated: Option<i64>, working: bool, sent: Option<i64>| Conversation {
                id: id.into(),
                title: updated.map(|_| format!("对话 {id}")),
                project: (id == "read").then(|| "g-p-1".into()),
                work: ["read", "unread", "work"].contains(&id),
                updated,
                working,
                sent,
            };
        let recent = Some(NOW - hour);
        assert_eq!(
            read,
            [
                conversation(
                    "again",
                    Some(NOW - 90 * 24 * hour),
                    false,
                    Some(NOW - MINUTE)
                ),
                conversation("new", None, false, Some(NOW - MINUTE)),
                conversation("read", recent, false, None),
                conversation("stuck", recent, false, None),
                conversation("unread", recent, false, None),
                conversation("work", recent, true, Some(NOW - 61 * MINUTE)),
            ]
        );
    }

    #[test]
    fn a_mac_without_the_app_has_none_and_an_app_that_changed_says_so() {
        let home = tempfile::tempdir().unwrap();
        assert_eq!(files(home.path()).read(0, NOW), Ok(vec![]));
        let (catalogue, _state) = app(home.path());
        assert_eq!(files(home.path()).read(0, NOW), Ok(vec![]));
        catalogue
            .execute_batch("DROP TABLE local_thread_catalog;")
            .unwrap();
        assert_eq!(
            files(home.path()).read(0, NOW),
            Err(DatabaseFailure::Unrecognized)
        );
    }

    #[test]
    fn a_turn_works_until_the_app_hears_it_ended_and_not_forever() {
        // As one real turn went: over 34 minutes after it was sent, and heard
        // of by the app 3 seconds, 13 minutes and 47 minutes after.
        let sent = NOW;
        let known = |updated: i64, working: bool| Conversation {
            id: "c".into(),
            work: true,
            updated: Some(updated),
            working,
            sent: Some(sent),
            ..Conversation::default()
        };
        let before = known(sent - 19 * MINUTE, false);
        assert_eq!(before.turn(sent + 13 * MINUTE), Turn::Working(Some(sent)));
        let begun = known(sent + 3_000, true);
        assert_eq!(begun.turn(sent + 13 * MINUTE), Turn::Working(Some(sent)));
        let later = known(sent + 13 * MINUTE, true);
        assert_eq!(later.turn(sent + 34 * MINUTE), Turn::Working(Some(sent)));
        assert_eq!(
            later.next_change(sent + 34 * MINUTE),
            Some(sent + 43 * MINUTE)
        );
        assert_eq!(later.turn(sent + 43 * MINUTE), Turn::Unsure);
        assert_eq!(later.next_change(sent + 43 * MINUTE), None);
        let over = known(sent + 34 * MINUTE, false);
        assert_eq!(over.turn(sent + 47 * MINUTE), Turn::Answered(Some(sent)));
        assert_eq!(over.next_change(sent + 47 * MINUTE), None);
        assert_eq!(over.heard(), sent + 34 * MINUTE);
        // Sent from a phone hours after this app's own turn: nobody here
        // knows since when it works.
        let elsewhere = |working| known(sent + 5 * 60 * MINUTE, working);
        let then = sent + 5 * 60 * MINUTE + 1;
        assert_eq!(elsewhere(true).turn(then), Turn::Working(None));
        assert_eq!(elsewhere(false).turn(then), Turn::Answered(None));
    }

    #[test]
    fn nothing_says_that_an_ordinary_chat_is_answered() {
        let sent = NOW;
        let known = |updated: i64| Conversation {
            id: "c".into(),
            updated: Some(updated),
            sent: Some(sent),
            ..Conversation::default()
        };
        let asked = known(sent - 19 * MINUTE);
        assert_eq!(asked.turn(sent + 1_000), Turn::Working(Some(sent)));
        // The catalogue moves as the answer begins, seconds later, and may
        // not move again as it ends.
        let begun = known(sent + 3_000);
        let due = sent + 3_000 + 30 * MINUTE;
        assert_eq!(begun.turn(sent + 4_000), Turn::Unsure);
        assert_eq!(begun.next_change(sent + 4_000), Some(due));
        assert_eq!(begun.turn(due), Turn::Unknown);
        assert_eq!(begun.next_change(due), None);
        assert_eq!(asked.turn(sent + 30 * MINUTE), Turn::Unknown);
        // Renamed, or moved, with no turn of this app's behind it.
        let renamed = Conversation {
            sent: None,
            ..begun
        };
        assert_eq!(renamed.turn(sent + 4_000), Turn::Unknown);
        assert_eq!(renamed.next_change(sent + 4_000), None);
    }

    #[test]
    fn a_row_says_no_more_than_is_known() {
        let c = Conversation {
            id: "00000000-0796".into(),
            title: Some("整理周报".into()),
            work: true,
            updated: Some(NOW + 3_000),
            working: true,
            sent: Some(NOW),
            ..Conversation::default()
        };
        let row = c.row(NOW + 5 * MINUTE).unwrap();
        assert_eq!(row["id"], "chatgpt:00000000-0796");
        assert_eq!(row["source"], "chatgpt");
        assert_eq!(row["title"], "整理周报");
        assert_eq!(row["state"], "running");
        assert_eq!(
            row["liveFacts"]["turnStartedAt"],
            "2026-12-23T04:26:40.000Z"
        );
        assert_eq!(row["liveFacts"]["lastEventAt"], "2026-12-23T04:26:43.000Z");
        assert_eq!(
            row["navigationTarget"],
            json!({"kind": "chatgpt-app-conversation", "id": "00000000-0796"})
        );
        // Nothing heard for half an hour: neither at work nor answered.
        let quiet = c.row(NOW + 40 * MINUTE).unwrap();
        assert_eq!(quiet["state"], "unverified");
        assert_eq!(quiet["liveFacts"]["outcome"], Value::Null);
        let over = Conversation {
            updated: Some(NOW + 34 * MINUTE),
            working: false,
            ..c.clone()
        };
        let answered = over.row(NOW + 47 * MINUTE).unwrap();
        assert_eq!(answered["state"], "idle");
        assert_eq!(answered["liveFacts"]["outcome"], "completed");
        assert_eq!(answered["liveFacts"]["turnId"], row["liveFacts"]["turnId"]);
        assert_eq!(answered["liveFacts"]["endedAt"], "2026-12-23T05:00:40.000Z");
        // Its record gone, it is answered still: only which turn was sent
        // here, and so what a receipt would tell of, is not known.
        let later = Conversation {
            sent: None,
            ..over.clone()
        }
        .row(NOW + 5 * 60 * MINUTE)
        .unwrap();
        assert_eq!(later["liveFacts"]["outcome"], "completed");
        assert_eq!(later["liveFacts"]["endedAt"], "2026-12-23T05:00:40.000Z");
        assert_eq!(later["liveFacts"]["turnId"], Value::Null);
        assert_eq!(later["liveFacts"]["turnStartedAt"], Value::Null);
        let chat = Conversation {
            work: false,
            ..over
        };
        for (after, state) in [(47, "unverified"), (64, "idle")] {
            let row = chat.row(NOW + after * MINUTE).unwrap();
            assert_eq!(row["state"], state);
            assert_eq!(row["liveFacts"]["outcome"], Value::Null);
            assert_eq!(row["liveFacts"]["turnId"], Value::Null);
        }
        let new = Conversation {
            title: None,
            work: false,
            updated: None,
            working: false,
            ..c
        };
        let untitled = new.row(NOW).unwrap();
        assert_eq!(untitled["state"], "running");
        assert!(!untitled["title"].as_str().unwrap().is_empty());
        // One the app catalogues nowhere is a temporary chat, or put away.
        assert!(new.row(NOW + 30 * MINUTE).is_none());
    }
}
