//! Taking away the ask of a host that stopped. Whether the ask still counts
//! and whether its file could be removed are two things: the card goes either
//! way (#724).
use super::{request_id, Known};
use agent_hud_core::requests::Requests;
use std::{
    collections::HashMap,
    fs,
    io::ErrorKind,
    path::Path,
    time::{Duration, SystemTime},
};

/// An ask from a session that has not checked in for this long belongs to a
/// host that stopped: it is withdrawn.
const ORPHAN_GRACE: Duration = Duration::from_secs(5);

/// Whether the ask at `path` is older than the grace. A time that cannot be
/// read gives it none.
pub(super) fn past_grace(path: &Path, now: SystemTime) -> bool {
    fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .map_or(true, |at| {
            now.duration_since(at).unwrap_or_default() > ORPHAN_GRACE
        })
}

/// Takes the ask's card away and removes its file. Returns whether the file
/// is gone; one that stays is logged the first time, and stays known, so the
/// ask is never shown again.
pub(super) fn withdraw(
    known: &mut HashMap<String, Known>,
    requests: &Requests,
    id: &str,
    session: String,
    path: &Path,
) -> bool {
    let entry = known.entry(id.to_owned()).or_insert_with(|| Known {
        request: request_id(id),
        session,
        shown: false,
        settled: false,
        withdrawn: false,
    });
    if std::mem::take(&mut entry.shown) {
        requests.settle_native(&entry.request);
    }
    let first = !std::mem::replace(&mut entry.withdrawn, true);
    match fs::remove_file(path) {
        Ok(()) => true,
        Err(error) if error.kind() == ErrorKind::NotFound => true,
        Err(error) => {
            if first {
                agent_hud_core::note!(
                    "DeepSeek plugin: asks/{id}.json could not be removed, its card is gone: {error}"
                );
            }
            false
        }
    }
}
