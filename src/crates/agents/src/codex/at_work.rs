//! The threads OpenAI's desktop app has a turn running in, by its own word
//! (#796): asleep, or waiting for the model, a turn can write nothing to its
//! log for an hour, and the log alone does not tell it from an abandoned one.
use crate::claude::processes::process_runs;
use crate::sqlite::rows;
use std::{collections::HashSet, path::Path, time::Duration};

/// Each thread with the folder of the app's profile that runs it. The app
/// writes them anew as a turn starts or ends, and takes those a crash left
/// behind away as it next starts.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct AtWork(Vec<(String, String)>);

impl AtWork {
    /// As the app's `database` has them; none in one from before 2026-10-28,
    /// which keeps no such table.
    pub fn read(database: &Path, wait: Duration) -> Self {
        let threads = "SELECT profile, thread_id FROM active_chat_turns ORDER BY 1, 2";
        let read = rows(database, threads, &[], wait).unwrap_or_default();
        let text = |row: &[serde_json::Value], at: usize| Some(row.get(at)?.as_str()?.to_owned());
        Self(
            read.iter()
                .filter_map(|row| Some((text(row, 0)?, text(row, 1)?)))
                .collect(),
        )
    }

    /// The threads whose app still runs.
    pub fn threads(&self) -> HashSet<String> {
        self.threads_of(process_runs)
    }

    fn threads_of(&self, runs: impl Fn(i32) -> bool) -> HashSet<String> {
        let mut last = None;
        let mut threads = HashSet::new();
        for (profile, thread) in &self.0 {
            let open = match last {
                Some((known, open)) if known == profile => open,
                _ => holder(Path::new(profile)).is_some_and(&runs),
            };
            last = Some((profile, open));
            if open {
                threads.insert(thread.clone());
            }
        }
        threads
    }
}

/// The process that has the profile open, as Chromium marks it there: a link
/// to `<host>-<pid>`, which a crash leaves behind.
fn holder(profile: &Path) -> Option<i32> {
    let mark = std::fs::read_link(profile.join("SingletonLock")).ok()?;
    mark.to_str()?.rsplit('-').next()?.parse().ok()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    const WAIT: Duration = Duration::from_millis(250);

    /// The app's database under `home`, with one thread at work in each profile.
    fn database(home: &Path, at_work: &[(&Path, &str)]) -> std::path::PathBuf {
        let path = home.join("codex.db");
        let database = rusqlite::Connection::open(&path).unwrap();
        database
            .execute_batch("CREATE TABLE active_chat_turns (profile TEXT, thread_id TEXT);")
            .unwrap();
        for (profile, thread) in at_work {
            let row = [profile.to_str().unwrap(), thread];
            database
                .execute("INSERT INTO active_chat_turns VALUES (?1, ?2)", row)
                .unwrap();
        }
        path
    }

    #[test]
    fn a_thread_is_at_work_only_while_the_app_that_runs_it_does() {
        let home = tempfile::tempdir().unwrap();
        let profile = |name: &str, mark: Option<&str>| {
            let path = home.path().join(name);
            std::fs::create_dir_all(&path).unwrap();
            if let Some(mark) = mark {
                std::os::unix::fs::symlink(mark, path.join("SingletonLock")).unwrap();
            }
            path
        };
        let open = profile("open", Some("nats-mac.local-947"));
        let crashed = profile("crashed", Some("nats-mac.local-948"));
        let closed = profile("closed", None);
        let path = database(
            home.path(),
            &[
                (&open, "one"),
                (&crashed, "two"),
                (&closed, "three"),
                (&open, "four"),
            ],
        );
        let read = AtWork::read(&path, WAIT);
        let threads = read.threads_of(|pid| pid == 947);
        assert_eq!(threads, ["one", "four"].map(str::to_owned).into());
        assert!(read.threads_of(|_| false).is_empty());
    }

    #[test]
    fn an_app_that_keeps_no_list_has_none_at_work() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("codex.db");
        assert_eq!(AtWork::read(&path, WAIT), AtWork::default());
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE automations (id TEXT);")
            .unwrap();
        assert_eq!(AtWork::read(&path, WAIT), AtWork::default());
    }
}
