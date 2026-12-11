//! Hermes.
mod chats;
pub mod transcript;

use crate::Agent;
use crate::Discovery;
use crate::{Location, Source};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, SystemTime};

static SOURCES: [Source; 1] = [Source {
    reads_as: "hermes",
    location: Location::home(&["HERMES_HOME"], &[".hermes"], ""),
}];
static DISCOVERY: Discovery = Discovery {
    storage: &[
        Location::home(&["HERMES_HOME"], &[".hermes"], "state.db"),
        Location::home(&["HERMES_HOME"], &[".hermes"], "profiles"),
    ],
    settings: &[
        Location::home(&["HERMES_HOME"], &[".hermes"], "config.yaml"),
        Location::home(&["HERMES_HOME"], &[".hermes"], "config.json"),
    ],
    sessions: &[
        Location::home(&["HERMES_HOME"], &[".hermes"], "state.db"),
        Location::home(&["HERMES_HOME"], &[".hermes"], "profiles"),
    ],
    commands: &["hermes"],
    ..Discovery::NONE
};

pub static AGENT: Agent = Agent {
    id: "hermes",
    name: "Hermes",
    sessions: true,
    hooks: None,
    observer: None,
    channel: None,
    program: None,
    replies: None,
    turns: None,
    items: None,
    sources: crate::everywhere(&SOURCES),
    discovery: &DISCOVERY,
};

/// Which Hermes bot a session belongs to: one `HERMES_HOME`, the default
/// one or a profile under `profiles/`, each its own gateway (a Feishu bot).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bot {
    /// `default`, or the profile's folder name (`agumon`).
    pub id: String,
    /// What its `SOUL.md` calls it (`# 猛鬼兽 · SOUL`), else its id.
    pub name: String,
}

/// The bot behind a session read from `log_path`: its `state.db`, or a
/// session inside it (`state.db#hud-session-…`). None for other paths.
pub fn bot(log_path: &str) -> Option<Bot> {
    let db = Path::new(log_path.split('#').next()?);
    if db.file_name()? != "state.db" {
        return None;
    }
    let home = db.parent()?;
    let id = if home.parent().and_then(Path::file_name) == Some("profiles".as_ref()) {
        home.file_name()?.to_string_lossy().into_owned()
    } else {
        "default".to_owned()
    };
    let name = soul_name_cached(&home.join("SOUL.md")).unwrap_or_else(|| id.clone());
    Some(Bot { id, name })
}

/// Names are read once per file: a bot is renamed rarely, and the session
/// list is rebuilt often.
fn soul_name_cached(path: &Path) -> Option<String> {
    use std::collections::HashMap;
    use std::path::PathBuf;
    use std::sync::{Mutex, OnceLock, PoisonError};
    static NAMES: OnceLock<Mutex<HashMap<PathBuf, Option<String>>>> = OnceLock::new();
    let mut names = NAMES
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(PoisonError::into_inner);
    names
        .entry(path.to_owned())
        .or_insert_with(|| {
            std::fs::read_to_string(path)
                .ok()
                .and_then(|t| soul_name(&t))
        })
        .clone()
}

/// The name in a `SOUL.md`'s first heading: `# 猛鬼兽 · SOUL` → `猛鬼兽`.
pub fn soul_name(text: &str) -> Option<String> {
    let heading = text.lines().find(|line| !line.trim().is_empty())?;
    let title = heading.trim().strip_prefix('#')?.trim_start_matches('#');
    let name = title.split('·').next()?.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_soul_heading_names_the_bot() {
        assert_eq!(
            soul_name("# 猛鬼兽 · SOUL\n\n你是猛鬼兽").as_deref(),
            Some("猛鬼兽")
        );
        assert_eq!(soul_name("\n# 亚古兽·SOUL").as_deref(), Some("亚古兽"));
        assert_eq!(soul_name("# Agumon").as_deref(), Some("Agumon"));
        assert_eq!(soul_name("你是猛鬼兽"), None);
        assert_eq!(soul_name("# · SOUL"), None);
        assert_eq!(soul_name(""), None);
    }

    #[test]
    fn a_profile_folder_is_its_own_bot() {
        let root = std::env::temp_dir().join(format!("hermes-bot-{}", std::process::id()));
        let profile = root.join("profiles").join("agumon");
        std::fs::create_dir_all(&profile).unwrap();
        std::fs::write(root.join("SOUL.md"), "# 猛鬼兽 · SOUL\n").unwrap();
        std::fs::write(profile.join("SOUL.md"), "# 亚古兽 · SOUL\n").unwrap();
        let main = format!("{}#hud-session-6869", root.join("state.db").display());
        assert_eq!(
            bot(&main),
            Some(Bot {
                id: "default".into(),
                name: "猛鬼兽".into()
            })
        );
        assert_eq!(
            bot(&profile.join("state.db").to_string_lossy()),
            Some(Bot {
                id: "agumon".into(),
                name: "亚古兽".into()
            })
        );
        let bare = root.join("profiles").join("nameless");
        std::fs::create_dir_all(&bare).unwrap();
        assert_eq!(
            bot(&bare.join("state.db").to_string_lossy()).map(|b| b.name),
            Some("nameless".into())
        );
        assert_eq!(bot("/tmp/other.db"), None);
        let _ = std::fs::remove_dir_all(&root);
    }
}

/// Why a Hermes gateway cannot answer, as its `gateway_state.json` says.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Down {
    /// Running, but its Feishu connection is not up or needs attention.
    Feishu,
    /// Not running, or silent for longer than it ever is while it runs.
    Stopped,
}

/// One Hermes gateway: a Feishu bot and whether it is down.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gateway {
    pub bot: Bot,
    pub down: Option<Down>,
    /// Since when it has been down (ms), as far as its state says.
    pub down_since: Option<i64>,
    /// Its Hermes home, where its `state.db` is.
    pub home: std::path::PathBuf,
}

/// A running gateway rewrites its state every few seconds.
const SILENT_MS: i64 = 10 * 60_000;

/// The gateways under a Hermes home: its own and each profile's.
pub fn gateways(home: &Path, now: i64) -> Vec<Gateway> {
    let profiles = std::fs::read_dir(home.join("profiles"))
        .map(|dirs| dirs.flatten().map(|dir| dir.path()).collect::<Vec<_>>())
        .unwrap_or_default();
    let mut homes = vec![home.to_path_buf()];
    homes.extend(profiles);
    homes
        .into_iter()
        .filter_map(|dir| {
            let text = std::fs::read_to_string(dir.join("gateway_state.json")).ok()?;
            let state = serde_json::from_str::<serde_json::Value>(&text).ok()?;
            let down = down(&state, now);
            Some(Gateway {
                bot: bot(&dir.join("state.db").to_string_lossy())?,
                down,
                down_since: down_since(&state, down),
                home: dir,
            })
        })
        .collect()
}

/// The navigation kind of a Feishu chat: it opens in the Feishu app.
pub const NAVIGATION_KIND: &str = "feishu-chat";

/// Whether `id` is a Feishu chat id (`oc_` and letters, digits or `_`).
pub fn feishu_chat_id(id: &str) -> bool {
    id.len() <= 64
        && id.strip_prefix("oc_").is_some_and(|rest| {
            !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        })
}

/// Where a Feishu chat opens.
pub fn chat_target(id: &str) -> Option<serde_json::Value> {
    feishu_chat_id(id).then(|| serde_json::json!({"kind": NAVIGATION_KIND, "id": id}))
}

/// One Hermes scheduled task (`cron/jobs.json`) and how its last run went.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CronJob {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    /// Why it was paused (`paused_reason`), when whoever paused it said; a
    /// task turned off without a reason is not shown (owner, 2026-11-18).
    pub paused_reason: Option<String>,
    /// Its last run failed (`last_status` "error"); a task never run is not.
    pub failed: bool,
    /// When its last run was (ms).
    pub last_run_at: Option<i64>,
    /// When it runs next (ms).
    pub next_run_at: Option<i64>,
    /// How often it runs: its cron expression (`45 7 * * 1`), or the
    /// schedule as Hermes prints it when it has none.
    pub schedule: Option<String>,
    /// The Feishu chat it delivers to (`deliver: feishu:oc_…`), when it does.
    pub delivers_to: Option<String>,
}

fn millis(value: &serde_json::Value) -> Option<i64> {
    value
        .as_str()
        .and_then(|at| chrono::DateTime::parse_from_rfc3339(at).ok())
        .map(|at| at.timestamp_millis())
}

/// The scheduled tasks in a `cron/jobs.json` (`{"jobs": [...]}`); None when
/// it cannot be read, so a file caught mid-write is not taken for no tasks.
pub fn cron_jobs(text: &str) -> Option<Vec<CronJob>> {
    let value = serde_json::from_str::<serde_json::Value>(text).ok()?;
    let jobs = value["jobs"].as_array()?;
    Some(
        jobs.iter()
            .filter_map(|job| {
                Some(CronJob {
                    id: job["id"].as_str()?.to_string(),
                    name: job["name"].as_str().unwrap_or_default().to_string(),
                    enabled: job["enabled"].as_bool().unwrap_or(true),
                    paused_reason: job["paused_reason"]
                        .as_str()
                        .map(str::trim)
                        .filter(|reason| !reason.is_empty())
                        .map(str::to_string),
                    failed: job["last_status"] == "error",
                    last_run_at: millis(&job["last_run_at"]),
                    next_run_at: millis(&job["next_run_at"]),
                    schedule: [
                        &job["schedule"]["expr"],
                        &job["schedule_display"],
                        &job["schedule"]["display"],
                    ]
                    .into_iter()
                    .find_map(|text| text.as_str().filter(|text| !text.trim().is_empty()))
                    .map(str::to_string),
                    delivers_to: job["deliver"]
                        .as_str()
                        .and_then(|to| to.strip_prefix("feishu:"))
                        .and_then(|to| to.split(':').next())
                        .filter(|id| feishu_chat_id(id))
                        .map(str::to_string),
                })
            })
            .collect(),
    )
}

impl Gateway {
    /// Its scheduled tasks; None when its `cron/jobs.json` cannot be read.
    pub fn cron_jobs(&self) -> Option<Vec<CronJob>> {
        cron_jobs(&std::fs::read_to_string(self.home.join("cron").join("jobs.json")).ok()?)
    }

    /// The latest `limit` things the person asked its bot in Feishu, at
    /// `now` (ms); none when its database cannot be read.
    pub fn asks(&self, now: i64, limit: usize) -> Vec<transcript::Ask> {
        crate::sqlite::ReadOnlyDatabase::open(&self.home.join("state.db"))
            .and_then(|db| transcript::recent_asks(&db.connection, now, limit))
            .unwrap_or_default()
    }

    /// Its bot's Feishu activity since `since` (ms); none when its database
    /// cannot be read.
    pub fn activity(&self, since: i64) -> transcript::Activity {
        let database = self.home.join("state.db");
        remembered(&database, since, || {
            crate::sqlite::ReadOnlyDatabase::open(&database)
                .and_then(|db| transcript::activity(&db.connection, since))
        })
    }
}

/// When a file was last written and how long it is, as its folder lists it.
type Listed = (SystemTime, u64);
/// A `state.db` and the write-ahead log beside it, where there is one:
/// Hermes writing changes one of the two.
type Stamp = (Listed, Option<Listed>);

/// None when a write could not be told by it: the database's own listing
/// cannot be read, or the log is there and its listing cannot.
fn stamp(database: &Path) -> Option<Stamp> {
    let listed = |file: &Path| {
        let metadata = std::fs::metadata(file)?;
        Ok::<Listed, std::io::Error>((metadata.modified()?, metadata.len()))
    };
    let mut log = database.as_os_str().to_owned();
    log.push("-wal");
    let log = match listed(Path::new(&log)) {
        Ok(log) => Some(log),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => return None,
    };
    Some((listed(database).ok()?, log))
}

/// A file's clock can tick slower than two writes follow each other: its
/// stamp is trusted only once it has been quiet this long.
const SETTLED: Duration = Duration::from_secs(2);

/// `read`'s answer for `database` since `since`, read again only once the
/// database changed: every snapshot asks, and the read goes through the
/// whole text of each Feishu message. A read that failed is not kept, nor
/// one of a database no write could be told by.
fn remembered(
    database: &Path,
    since: i64,
    read: impl FnOnce() -> rusqlite::Result<transcript::Activity>,
) -> transcript::Activity {
    type Kept = BTreeMap<PathBuf, (Stamp, i64, transcript::Activity)>;
    static KEPT: Mutex<Kept> = Mutex::new(BTreeMap::new());
    let kept = || KEPT.lock().unwrap_or_else(PoisonError::into_inner);
    // Taken before the read: a write during it shows as a change next time.
    let now = stamp(database);
    let before = kept().get(database).copied();
    if let Some((_, _, activity)) =
        before.filter(|(at, from, _)| (Some(at), from) == (now.as_ref(), &since))
    {
        return activity;
    }
    let activity = read();
    let quiet = |(written, _): Listed| written.elapsed().is_ok_and(|quiet| quiet >= SETTLED);
    match (activity, now) {
        (Ok(activity), Some(now)) if quiet(now.0) && now.1.is_none_or(quiet) => {
            kept().insert(database.to_path_buf(), (now, since, activity));
            activity
        }
        (activity, _) => {
            kept().remove(database);
            activity.unwrap_or_default()
        }
    }
}

/// Since when a gateway that is `down` has been: its Feishu connection's
/// retries or last change, or the gateway's last word when it stopped.
pub fn down_since(state: &serde_json::Value, down: Option<Down>) -> Option<i64> {
    let feishu = &state["platforms"]["feishu"];
    match down? {
        Down::Feishu => millis(&feishu["retrying_since"]).or_else(|| millis(&feishu["updated_at"])),
        Down::Stopped => millis(&state["updated_at"]),
    }
}

/// Whether a gateway state says it is down at `now` (ms).
pub fn down(state: &serde_json::Value, now: i64) -> Option<Down> {
    let updated = state["updated_at"]
        .as_str()
        .and_then(|at| chrono::DateTime::parse_from_rfc3339(at).ok())
        .map(|at| at.timestamp_millis());
    if state["gateway_state"] != "running" || updated.is_none_or(|at| now - at > SILENT_MS) {
        return Some(Down::Stopped);
    }
    let feishu = &state["platforms"]["feishu"];
    (feishu.is_object() && (feishu["state"] != "connected" || feishu["needs_attention"] == true))
        .then_some(Down::Feishu)
}

#[cfg(test)]
mod gateway_tests {
    use super::*;
    use serde_json::json;

    const NOW: i64 = 1_793_870_000_000;

    fn state(gateway: &str, feishu: &str, attention: bool, ago_ms: i64) -> serde_json::Value {
        let at = chrono::DateTime::from_timestamp_millis(NOW - ago_ms).unwrap();
        json!({"gateway_state": gateway, "updated_at": at.to_rfc3339(),
            "platforms": {"feishu": {"state": feishu, "needs_attention": attention}}})
    }

    #[test]
    fn a_gateway_is_down_when_feishu_drops_or_it_stops() {
        assert_eq!(
            down(&state("running", "connected", false, 5_000), NOW),
            None
        );
        assert_eq!(
            down(&state("running", "disconnected", false, 5_000), NOW),
            Some(Down::Feishu)
        );
        assert_eq!(
            down(&state("running", "connected", true, 5_000), NOW),
            Some(Down::Feishu)
        );
        assert_eq!(
            down(&state("stopped", "connected", false, 5_000), NOW),
            Some(Down::Stopped)
        );
        assert_eq!(
            down(&state("running", "connected", false, SILENT_MS + 1), NOW),
            Some(Down::Stopped)
        );
    }

    #[test]
    fn an_ask_opens_its_group_or_the_owners_own_private_chat() {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(
            home.path().join("config.yaml"),
            "platforms:\n  feishu:\n    enabled: true\n    home_channel:\n      platform: feishu\n      chat_id: oc_mine\n      user_id: ou_me\n",
        )
        .unwrap();
        let db = rusqlite::Connection::open(home.path().join("state.db")).unwrap();
        db.execute_batch(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, chat_type TEXT, title TEXT, chat_id TEXT, user_id TEXT);
             CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL);
             INSERT INTO sessions VALUES
               ('mine','feishu','dm','我问的','oc_mine','ou_me'),
               ('theirs','feishu','dm','同事问的','oc_theirs','ou_colleague'),
               ('grp','feishu','group','群里问的','oc_grp','ou_colleague'),
               ('odd','feishu','group','怪 id','oc_a/b','ou_me'),
               ('alias','feishu','dm','换了 id 也是我','oc_mine','e9cgcf77');
             INSERT INTO messages (session_id,role,content,timestamp) VALUES
               ('alias','user','换了 id 也是我',50),
               ('mine','user','我问的',40),('theirs','user','同事问的',30),
               ('grp','user','群里问的',20),('odd','user','怪 id',10);",
        )
        .unwrap();
        drop(db);
        let gateway = Gateway {
            bot: Bot {
                id: "default".into(),
                name: "猛鬼兽".into(),
            },
            down: None,
            down_since: None,
            home: home.path().to_path_buf(),
        };
        let chats = gateway
            .asks_with_chats(NOW, 5)
            .into_iter()
            .map(|(ask, chat)| (ask.session, chat))
            .collect::<Vec<_>>();
        // Hermes once recorded the owner under another id (2026-11-19): the
        // private chat its config names is theirs all the same.
        assert_eq!(
            chats,
            vec![
                ("alias".into(), Some("oc_mine".into())),
                ("mine".into(), Some("oc_mine".into())),
                ("theirs".into(), None),
                ("grp".into(), Some("oc_grp".into())),
                ("odd".into(), None),
            ]
        );
        // Without a home channel no private chat is known to be the owner's.
        std::fs::write(home.path().join("config.yaml"), "platforms: {}\n").unwrap();
        assert_eq!(gateway.asks_with_chats(NOW, 1)[0].1, None);
    }

    #[test]
    fn a_session_opens_its_feishu_chat_or_where_its_scheduled_task_delivers() {
        let home = tempfile::tempdir().unwrap();
        let profile = home.path().join("profiles").join("agumon");
        std::fs::create_dir_all(profile.join("cron")).unwrap();
        std::fs::write(
            profile.join("config.yaml"),
            "platforms:\n  feishu:\n    home_channel:\n      chat_id: oc_mine\n      user_id: ou_me\n",
        )
        .unwrap();
        std::fs::write(
            profile.join("cron").join("jobs.json"),
            json!({"jobs": [
                {"id": "da4fac30ca49", "name": "需求反馈", "deliver": "feishu:oc_mine"},
                {"id": "b1", "name": "写稿", "deliver": "local"},
                {"id": "c2", "name": "怪投递", "deliver": "feishu:oc_a/b"}]})
            .to_string(),
        )
        .unwrap();
        let db = rusqlite::Connection::open(profile.join("state.db")).unwrap();
        db.execute_batch(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, chat_type TEXT, chat_id TEXT, user_id TEXT);
             INSERT INTO sessions VALUES
               ('mine','feishu','dm','oc_mine','e9cgcf77'),
               ('theirs','feishu','dm','oc_theirs','ou_colleague'),
               ('grp','feishu','group','oc_grp','ou_colleague'),
               ('cron_da4fac30ca49_20261119_180002','cron',NULL,NULL,NULL),
               ('cron_b1_20261119_091500','cron',NULL,NULL,NULL),
               ('cron_c2_20261119_091500','cron',NULL,NULL,NULL),
               ('cron_gone_20261119_091500','cron',NULL,NULL,NULL),
               ('20261119_180404_f9e1ad','tool',NULL,NULL,NULL);",
        )
        .unwrap();
        drop(db);
        let gateway = Gateway {
            bot: Bot {
                id: "agumon".into(),
                name: "亚古兽".into(),
            },
            down: None,
            down_since: None,
            home: profile,
        };
        let mut chats = gateway.session_chats().into_iter().collect::<Vec<_>>();
        chats.sort();
        assert_eq!(
            chats,
            vec![
                (
                    "hermes:agumon:cron_da4fac30ca49_20261119_180002".to_string(),
                    "oc_mine".to_string()
                ),
                ("hermes:agumon:grp".to_string(), "oc_grp".to_string()),
                ("hermes:agumon:mine".to_string(), "oc_mine".to_string()),
            ]
        );
    }

    #[test]
    fn only_a_feishu_chat_id_becomes_a_target() {
        assert_eq!(
            chat_target("oc_08a1_B2"),
            Some(json!({"kind": "feishu-chat", "id": "oc_08a1_B2"}))
        );
        for id in [
            "",
            "oc_",
            "ou_08a1",
            "oc_a/b",
            "oc_a?x=1",
            "oc_a b",
            &format!("oc_{}", "a".repeat(62)),
        ] {
            assert_eq!(chat_target(id), None, "{id}");
        }
    }

    #[test]
    fn a_cron_job_failed_only_when_its_last_run_errored() {
        let text = json!({"jobs": [
            {"id": "a", "name": "周报", "enabled": true, "last_status": "error",
             "last_run_at": "2026-11-02T09:14:01.841135+08:00",
             "next_run_at": "2026-11-09T07:45:00+08:00"},
            {"id": "b", "name": "日报", "enabled": true, "last_status": "ok",
             "last_run_at": "2026-11-05T07:36:39+08:00"},
            {"id": "c", "name": "卡片", "enabled": true, "last_status": null, "last_run_at": null},
            {"name": "没有 id"}
        ], "updated_at": "2026-11-05T09:50:50+08:00"})
        .to_string();
        let jobs = cron_jobs(&text).unwrap();
        assert_eq!(
            jobs.iter()
                .map(|j| (j.id.as_str(), j.failed))
                .collect::<Vec<_>>(),
            vec![("a", true), ("b", false), ("c", false)]
        );
        assert_eq!(jobs[0].last_run_at, Some(1_793_582_041_841));
        assert_eq!(jobs[0].next_run_at, Some(1_794_181_500_000));
        assert_eq!(jobs[2].last_run_at, None);
        assert_eq!(cron_jobs("{\"jobs\": [{\"id\""), None);
    }

    #[test]
    fn a_cron_job_carries_its_schedule() {
        let text = json!({"jobs": [
            {"id": "a", "schedule": {"kind": "cron", "expr": "45 7 * * 1", "display": "45 7 * * 1"}},
            {"id": "b", "schedule_display": "every 30m"},
            {"id": "c"}
        ]})
        .to_string();
        let jobs = cron_jobs(&text).unwrap();
        assert_eq!(
            jobs.iter()
                .map(|j| j.schedule.as_deref())
                .collect::<Vec<_>>(),
            vec![Some("45 7 * * 1"), Some("every 30m"), None]
        );
    }

    #[test]
    fn a_paused_cron_job_keeps_the_reason_it_was_paused_for() {
        let text = json!({"jobs": [
            {"id": "a", "enabled": false, "state": "paused", "paused_reason": "等新版上线"},
            {"id": "b", "enabled": false, "state": "paused", "paused_reason": null},
            {"id": "c", "enabled": false, "state": "paused", "paused_reason": "  "},
            {"id": "d", "enabled": true}
        ]})
        .to_string();
        let jobs = cron_jobs(&text).unwrap();
        assert_eq!(
            jobs.iter()
                .map(|j| (j.enabled, j.paused_reason.as_deref()))
                .collect::<Vec<_>>(),
            vec![
                (false, Some("等新版上线")),
                (false, None),
                (false, None),
                (true, None)
            ]
        );
    }

    #[test]
    fn a_down_gateway_says_since_when() {
        let mut feishu = state("running", "disconnected", false, 5_000);
        let at = |ago: i64| {
            chrono::DateTime::from_timestamp_millis(NOW - ago)
                .unwrap()
                .to_rfc3339()
        };
        feishu["platforms"]["feishu"]["updated_at"] = json!(at(720_000));
        assert_eq!(down_since(&feishu, Some(Down::Feishu)), Some(NOW - 720_000));
        feishu["platforms"]["feishu"]["retrying_since"] = json!(at(900_000));
        assert_eq!(down_since(&feishu, Some(Down::Feishu)), Some(NOW - 900_000));
        let stopped = state("running", "connected", false, SILENT_MS + 60_000);
        assert_eq!(
            down_since(&stopped, Some(Down::Stopped)),
            Some(NOW - SILENT_MS - 60_000)
        );
        assert_eq!(down_since(&stopped, None), None);
    }

    #[test]
    fn every_profile_has_its_own_gateway() {
        let root = std::env::temp_dir().join(format!("hermes-gw-{}", std::process::id()));
        let profile = root.join("profiles").join("agumon");
        std::fs::create_dir_all(&profile).unwrap();
        std::fs::write(root.join("SOUL.md"), "# 猛鬼兽 · SOUL\n").unwrap();
        std::fs::write(profile.join("SOUL.md"), "# 亚古兽 · SOUL\n").unwrap();
        let write = |dir: &Path, value: serde_json::Value| {
            std::fs::write(dir.join("gateway_state.json"), value.to_string()).unwrap()
        };
        write(&root, state("running", "connected", false, 1_000));
        write(&profile, state("running", "disconnected", false, 1_000));
        let mut found = gateways(&root, NOW);
        found.sort_by(|a, b| a.bot.id.cmp(&b.bot.id));
        assert_eq!(
            found
                .iter()
                .map(|g| (g.bot.name.as_str(), g.down))
                .collect::<Vec<_>>(),
            vec![("亚古兽", Some(Down::Feishu)), ("猛鬼兽", None)]
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_database_hermes_left_alone_is_not_read_again() {
        use std::time::{Duration, SystemTime};
        use transcript::Activity;
        let home = tempfile::tempdir().unwrap();
        let database = home.path().join("state.db");
        let log = home.path().join("state.db-wal");
        let touch = |file: &Path, ago: u64| {
            std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(file)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(ago))
                .unwrap();
        };
        let reads = std::cell::Cell::new(0);
        let read = |since: i64, turns: Option<u32>| {
            remembered(&database, since, || {
                reads.set(reads.get() + 1);
                turns
                    .map(|turns| Activity {
                        turns,
                        last_reply: None,
                    })
                    .ok_or(rusqlite::Error::QueryReturnedNoRows)
            })
            .turns
        };
        // Written this instant: another write could follow within one tick
        // of the file's clock, so nothing is kept yet.
        touch(&database, 0);
        assert_eq!((read(0, Some(1)), read(0, Some(2))), (1, 2));
        // Quiet for a minute: read once, then kept.
        touch(&database, 60);
        assert_eq!((read(0, Some(3)), read(0, Some(4))), (3, 3));
        assert_eq!(reads.get(), 3);
        // Another moment to count from is another question.
        assert_eq!((read(5, Some(5)), read(5, Some(6))), (5, 5));
        // Hermes writing to the log beside the database reads again.
        touch(&log, 30);
        assert_eq!((read(5, Some(7)), read(5, Some(8))), (7, 7));
        // So does the database itself changing.
        touch(&database, 40);
        assert_eq!((read(5, Some(9)), read(5, Some(10))), (9, 9));
        // A read that failed is not kept, nor is what was kept before it.
        touch(&database, 50);
        assert_eq!((read(5, None), read(5, Some(11))), (0, 11));
        assert_eq!(reads.get(), 8);
    }

    #[test]
    fn nothing_is_kept_for_a_database_no_write_can_be_told_by() {
        use transcript::Activity;
        let home = tempfile::tempdir().unwrap();
        let database = home.path().join("state.db");
        let reads = std::cell::Cell::new(0);
        let read = |turns: u32| {
            remembered(&database, 0, || {
                reads.set(reads.get() + 1);
                Ok(Activity {
                    turns,
                    last_reply: None,
                })
            })
            .turns
        };
        // No file to tell a write by, though the read answers: each asking reads.
        assert_eq!(stamp(&database), None);
        assert_eq!((read(1), read(2)), (1, 2));
        // The database alone, quiet for a minute: told by, and kept.
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        let file = std::fs::File::create(&database).unwrap();
        file.set_modified(old).unwrap();
        assert_eq!(stamp(&database), Some(((old, 0), None)));
        assert_eq!((read(3), read(4)), (3, 3));
        assert_eq!(reads.get(), 3);
    }

    #[test]
    fn a_gateways_activity_follows_what_hermes_writes() {
        use transcript::Activity;
        let home = tempfile::tempdir().unwrap();
        let gateway = Gateway {
            bot: Bot {
                id: "default".into(),
                name: "猛鬼兽".into(),
            },
            down: None,
            down_since: None,
            home: home.path().to_path_buf(),
        };
        // No database yet: nothing, and nothing stays once there is one.
        assert_eq!(gateway.activity(100_000), Activity::default());
        // Hermes keeps its database open and writes to the log beside it.
        let db = rusqlite::Connection::open(home.path().join("state.db")).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT);
             CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL);
             INSERT INTO sessions VALUES ('chat','feishu');
             INSERT INTO messages (session_id,role,content,timestamp) VALUES ('chat','user','第一句',110);",
        )
        .unwrap();
        let say = |role: &str, words: &str, at: i64| {
            db.execute(
                "INSERT INTO messages (session_id,role,content,timestamp) VALUES ('chat',?1,?2,?3)",
                rusqlite::params![role, words, at],
            )
            .unwrap();
        };
        let turns = |turns, last_reply| Activity { turns, last_reply };
        assert_eq!(gateway.activity(100_000), turns(1, None));
        // Read again with nothing written: the same.
        assert_eq!(gateway.activity(100_000), turns(1, None));
        say("user", "第二句", 120);
        assert_eq!(gateway.activity(100_000), turns(2, None));
        say("assistant", "好的", 130);
        assert_eq!(gateway.activity(100_000), turns(2, Some(130_000)));
        // The day turning asks from a later moment.
        assert_eq!(gateway.activity(115_000), turns(1, Some(130_000)));
        assert_eq!(gateway.activity(100_000), turns(2, Some(130_000)));
    }
}
