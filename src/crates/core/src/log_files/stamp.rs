//! A listed file's length and time, which say whether it changed (moved out
//! of `log_files.rs`, #719).
use std::{fs, path::Path};

use super::FileStamp;

pub(crate) fn stamp(path: &Path, source: &'static str, metadata: &fs::Metadata) -> FileStamp {
    let related = if source == "grok-bot" {
        path.parent()
            .map(|dir| crate::grok_cache::path(dir, crate::grok_cache::ACCOUNT_KEY))
    } else if source == "antigravity" {
        path.parent().and_then(Path::parent).map(|dir| {
            dir.join("annotations")
                .join(path.file_stem().unwrap_or_default())
                .with_extension("pbtxt")
        })
    } else {
        agent_hud_agents::transcript::kept_names::kept_name_file(path, source)
    };
    let related_meta = related.and_then(|p| fs::metadata(p).ok());
    FileStamp {
        source,
        length: if crate::source_db::accepts(path, source) {
            metadata.len().saturating_add(
                fs::metadata(format!("{}-wal", path.to_string_lossy()))
                    .map(|m| m.len())
                    .unwrap_or(0),
            )
        } else if source == "codex" && crate::compressed::is_archive(path) {
            crate::compressed::text_length(path).unwrap_or(metadata.len())
        } else {
            metadata.len()
        },
        modified: metadata
            .modified()
            .ok()
            .into_iter()
            // An empty write-ahead log holds no write: a reader opening the
            // database leaves one, and its time made every read after look
            // like a change (#719, upstream `6f2d6ae6`).
            .chain(if crate::source_db::accepts(path, source) {
                fs::metadata(format!("{}-wal", path.to_string_lossy()))
                    .ok()
                    .filter(|m| m.len() > 0)
                    .and_then(|m| m.modified().ok())
            } else {
                None
            })
            .chain(related_meta.and_then(|m| m.modified().ok()))
            .max(),
    }
}
