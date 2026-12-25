//! The Claude desktop questions answered or put away on the sidebar, by the
//! hashes their cards go by: no card comes back for one after a relaunch.
use rusqlite::Connection;
use std::collections::HashSet;

pub(crate) fn read(db: &Connection) -> HashSet<String> {
    db.query_row(
        "SELECT value FROM ingestion_meta WHERE key='put_away_asks'",
        [],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .and_then(|keys| serde_json::from_str(&keys).ok())
    .unwrap_or_default()
}

pub(crate) fn keep(db: &Connection, keys: &HashSet<String>) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO ingestion_meta(key,value) VALUES('put_away_asks',?1)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [serde_json::json!(keys).to_string()],
    )
    .map(|_| ())
}
