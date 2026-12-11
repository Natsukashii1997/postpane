//! The app's own log lines. An app started from Finder has nowhere to write
//! what goes wrong, so the host points its standard error at a file (platform
//! `app_log`); a line written with `note!` starts with when it was written,
//! so one moment's lines can be told from another's.
use chrono::{DateTime, Local, TimeZone};
use std::io::Write;

/// When a line was written: the local date, the time to the millisecond and
/// the offset from UTC, as `2026-11-20 21:51:03.123 +0800`.
pub fn stamp_of<Tz: TimeZone>(time: &DateTime<Tz>) -> String
where
    Tz::Offset: std::fmt::Display,
{
    time.format("%Y-%m-%d %H:%M:%S%.3f %z").to_string()
}

/// `stamp_of` for now.
pub fn stamp() -> String {
    stamp_of(&Local::now())
}

/// Writes `words` and a line end to standard error, at once. What cannot be
/// written (the disk is full) is let go: `eprintln!` would panic, ending the
/// thread that only had something to say (#676).
pub fn line(words: std::fmt::Arguments) {
    let _ = std::io::stderr().write_all(format!("{words}\n").as_bytes());
}

/// A line for the app's log, with the time in front.
#[macro_export]
macro_rules! note {
    ($($arg:tt)*) => {
        $crate::app_log::line(format_args!("{} {}", $crate::app_log::stamp(), format_args!($($arg)*)))
    };
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    #[test]
    fn a_stamp_reads_as_local_time_to_the_millisecond_with_its_offset() {
        let beijing = FixedOffset::east_opt(8 * 3600).unwrap();
        let time = beijing.with_ymd_and_hms(2026, 11, 20, 21, 51, 3).unwrap()
            + chrono::Duration::milliseconds(123);
        assert_eq!(stamp_of(&time), "2026-11-20 21:51:03.123 +0800");
    }

    /// Run again as a program of its own, whose standard error nobody reads
    /// any more, as when the disk is full (#676).
    #[test]
    fn a_line_that_cannot_be_written_does_not_end_the_thread_saying_it() {
        use std::process::{Command, Stdio};
        const ALONE: &str = "POSTPANE_TEST_NOTE_UNREAD";
        if std::env::var_os(ALONE).is_some() {
            // Until the one who started it has let go of standard error.
            let _ = std::io::read_to_string(std::io::stdin());
            crate::note!("nobody reads this");
            return;
        }
        let name = std::thread::current().name().unwrap().to_owned();
        let mut alone = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", &name, "--nocapture", "--test-threads=1"])
            .env(ALONE, "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        drop(alone.stderr.take());
        drop(alone.stdin.take());
        assert!(alone.wait().unwrap().success());
    }
}
