//! The threads OpenAI's desktop app has a turn running in, by its own word
//! (#796): asleep, or waiting for the model, a turn can write nothing to its
//! log for an hour, and the log alone does not tell it from an abandoned one.
use crate::claude::processes::process_runs;
use crate::sqlite::{rows, DatabaseFailure};
use std::{collections::HashSet, path::Path, time::Duration};

/// Each thread with the folder of the app's profile that runs it. The app
/// writes them anew as a turn starts or ends, and takes those a crash left
/// behind away as it next starts.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct AtWork(Vec<(String, String)>);

impl AtWork {
    /// As the app's `database` has them: none on a Mac without the app. One
    /// that cannot be read now, or keeps no such list, as the app's before
    /// 2026-10-28, says nothing of them.
    pub fn read(database: &Path, wait: Duration) -> Result<Self, DatabaseFailure> {
        let threads = "SELECT profile, thread_id FROM active_chat_turns ORDER BY 1, 2";
        let read = match rows(database, threads, &[], wait) {
            Err(DatabaseFailure::Missing) => vec![],
            read => read?,
        };
        let text = |row: &[serde_json::Value], at: usize| Some(row.get(at)?.as_str()?.to_owned());
        let threads = read
            .iter()
            .filter_map(|row| Some((text(row, 0)?, text(row, 1)?)));
        Ok(Self(threads.collect()))
    }

    /// The threads whose app still runs.
    pub fn threads(&self) -> HashSet<String> {
        self.threads_of(|profile| {
            let mark = std::fs::read_link(profile.join("SingletonLock"));
            mark.is_ok_and(|mark| holder(&mark).is_some_and(process_runs))
        })
    }

    fn threads_of(&self, runs: impl Fn(&Path) -> bool) -> HashSet<String> {
        let mut last = None;
        let mut threads = HashSet::new();
        for (profile, thread) in &self.0 {
            let open = match last {
                Some((known, open)) if known == profile => open,
                _ => runs(Path::new(profile)),
            };
            last = Some((profile, open));
            if open {
                threads.insert(thread.clone());
            }
        }
        threads
    }
}

/// The process that has a profile open, by the mark Chromium keeps in it: a
/// link to `<host>-<pid>`, which a crash leaves behind.
fn holder(mark: &Path) -> Option<i32> {
    mark.to_str()?.rsplit('-').next()?.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const WAIT: Duration = Duration::from_millis(250);

    #[test]
    fn a_thread_is_at_work_only_while_the_app_that_runs_it_does() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("codex.db");
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute_batch(
                "CREATE TABLE active_chat_turns (profile TEXT, thread_id TEXT); \
                 INSERT INTO active_chat_turns VALUES \
                 ('open', 'one'), ('gone', 'two'), ('open', 'three');",
            )
            .unwrap();
        let read = AtWork::read(&path, WAIT).unwrap();
        let threads = read.threads_of(|profile| profile == Path::new("open"));
        assert_eq!(threads, ["one", "three"].map(str::to_owned).into());
        assert!(read.threads_of(|_| false).is_empty());
        assert!(read.threads().is_empty(), "no app has marked either");
    }

    #[test]
    fn a_profile_s_mark_names_the_process_that_has_it_open() {
        assert_eq!(holder(Path::new("a-mac.local-947")), Some(947));
        assert_eq!(holder(Path::new("a-mac.local")), None);
    }

    #[test]
    fn a_mac_without_the_app_has_none_at_work_and_a_list_kept_otherwise_is_unread() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("codex.db");
        assert_eq!(AtWork::read(&path, WAIT), Ok(AtWork::default()));
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE automations (id TEXT);")
            .unwrap();
        assert_eq!(
            AtWork::read(&path, WAIT),
            Err(DatabaseFailure::Unrecognized)
        );
    }
}
