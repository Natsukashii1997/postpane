//! Explicit operating-system actions. No login registration happens merely by
//! constructing this owner. The HUD island is the alert surface on every
//! platform; the one system notification is the daily self-check's when it
//! did not pass (#544-6, 常浩 2026-11-30), in `self_check/macos.rs`.
use serde_json::{json, Value};
use std::sync::{Mutex, PoisonError};
use tauri::Manager;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(unix)]
mod unix;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "linux")]
use linux as target;
#[cfg(target_os = "macos")]
use macos as target;
#[cfg(target_os = "windows")]
use windows as target;

/// Where a client's command line may be installed: `dirs` in order, with the
/// host's executable names, after any copy bundled inside its app.
pub(crate) fn cli_candidates(
    home: &std::path::Path,
    command: &str,
    dirs: Vec<std::path::PathBuf>,
) -> Vec<std::path::PathBuf> {
    target::cli_candidates(home, command, dirs)
}

/// A desktop app's own copy of a client's command line, where the host's
/// account readers also look for it (none outside Windows).
pub(crate) fn bundled_cli(command: &str) -> Option<std::path::PathBuf> {
    target::bundled_cli(command)
}

/// A new file only this user can read, where the host has file modes.
pub(crate) fn private_output(options: &mut std::fs::OpenOptions) {
    target::private_output(options)
}

/// A command the user can copy into the host's normal interactive shell.
pub(crate) fn client_command_line(arguments: &[String]) -> String {
    target::client_command_line(arguments)
}

/// Client setup runs in the background even when its executable is a console
/// app, and through the system proxy as it is now (#567, #648).
pub(crate) fn configure_client_command(command: &mut std::process::Command) {
    target::configure_client_command(command);
    agent_hud_runtime::hand_system_proxy(command);
}

pub(crate) fn stop_client(child: &mut std::process::Child) {
    target::stop_client(child)
}

pub struct System {
    identifier: String,
    cached: Mutex<Option<Value>>,
}
impl System {
    pub fn new(identifier: String) -> Self {
        Self {
            identifier,
            cached: Mutex::new(None),
        }
    }
    pub fn register_if_never_registered(&self) {
        if target::register_if_never_registered() {
            *self.cached.lock().unwrap_or_else(PoisonError::into_inner) = None;
        }
    }
    fn refresh(&self) -> Result<Value, String> {
        let status = target::status(&self.identifier)?;
        *self.cached.lock().unwrap_or_else(PoisonError::into_inner) = Some(status.clone());
        Ok(status)
    }
    pub fn project(&self, snapshot: &mut Value) {
        let mut status = self
            .cached
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        if status.is_none() {
            status = self.refresh().ok();
        }
        if let Some(status) = status {
            if let Some(enabled) = status["launchAtLogin"]["enabled"].as_bool() {
                if status["launchAtLogin"]["status"] != "disabled" {
                    // This is the OS's current registration, not a remembered desired toggle.
                    snapshot["settings"]["launchAtLogin"] = json!(enabled);
                }
            }
            snapshot["connection"]["system"] = status;
        }
    }
    /// A desktop host invokes this before saving its corresponding Core setting.
    /// None means this is not an OS action. Errors never claim the setting changed.
    pub fn set_setting(&self, key: &str, value: &Value) -> Result<Option<Value>, String> {
        if key != "launchAtLogin" {
            return Ok(None);
        }
        let enabled = value
            .as_bool()
            .ok_or("The system setting must be a boolean")?;
        target::set_login(&self.identifier, enabled)?;
        let status = self.refresh()?;
        Ok(Some(status["launchAtLogin"]["enabled"].clone()))
    }
}

#[tauri::command]
pub async fn native_system_status(app: tauri::AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<System>().refresh())
        .await
        .map_err(|_| "System status worker failed".to_owned())?
}
