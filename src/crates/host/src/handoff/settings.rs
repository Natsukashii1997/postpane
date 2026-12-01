//! The ChatGPT relay's settings, read and set from Settings' 「智能体插件」
//! page: where new review conversations open, and how many reviews one
//! leave of the person's gives (#409).
use super::{demo, Desk};
use crate::handoff::book;
use serde_json::{json, Value};
use tauri::Manager;

impl Desk {
    /// Sets the review cap, one of `book::CHOICES` (#409, #631); the next
    /// review asked counts against it, the ones under way keep theirs.
    pub(crate) fn set_review_limit(&self, limit: u32) -> Result<u32, String> {
        let data = self.data.as_deref().ok_or_else(demo)?;
        book::set_review_limit(data, limit)
    }
}

/// Only Settings sets these.
fn from_settings(window: &tauri::WebviewWindow, what: &str) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err(format!("The ChatGPT {what} is set in Settings"))
    }
}

/// Settings' 「新会话放进项目」: the project page, read (no `project`) or set.
#[tauri::command]
pub fn chatgpt_project(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    project: Option<String>,
) -> Result<Value, String> {
    from_settings(&window, "project")?;
    let desk = app.try_state::<Desk>().ok_or_else(demo)?;
    let project = match project {
        Some(text) => desk.set_project(&text)?,
        None => desk.project(),
    };
    Ok(json!({ "project": project }))
}

/// Settings' 「跨AI审核轮数上限」: the cap, read (no `limit`, `unlimited`
/// unset) or set, with the choices the setting offers (#409, #631). No cap
/// is null both ways out.
#[tauri::command]
pub fn chatgpt_review_limit(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    limit: Option<u32>,
    unlimited: Option<bool>,
) -> Result<Value, String> {
    from_settings(&window, "review cap")?;
    let desk = app.try_state::<Desk>().ok_or_else(demo)?;
    let limit = match (unlimited, limit) {
        (Some(true), _) => desk.set_review_limit(book::UNLIMITED)?,
        (_, Some(limit)) => desk.set_review_limit(limit)?,
        _ => desk.review_limit(),
    };
    Ok(cap_json(limit))
}

/// The cap as Settings reads it: no cap is null.
fn cap_json(limit: u32) -> Value {
    let shown = |n: u32| (n != book::UNLIMITED).then_some(n);
    json!({
        "limit": shown(limit),
        "choices": book::CHOICES.map(shown),
        "default": book::LIMIT,
    })
}
