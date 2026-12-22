//! The application shell's place in the operating system. Each host file
//! provides the same items, and callers never branch on the operating system:
//!   install(app)              at launch: global shortcut and initial Dock state
//!   window_opened(app)        Settings or Statistics was shown
//!   windows_changed(app)      Settings or Statistics was closed or hidden
//!   reopened(event)           the user asked for the app again (Dock click)
//!   statistics_chrome(b)      the Statistics window's title bar
//!   system_prefers_chinese()  the system's language, before any setting is read
//!   alert(title, body, ok)    a blocking message, before the app starts
//!   open_in_browser(url)      a web page in the default browser
//!   web_content_hooks(b)      a page whose content process ended is logged and reloaded
//!   drag_window(w, began)     the window follows the pointer while its button stays down;
//!                             `began` is called only when the drag starts
mod web_process;

#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod host;
#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod host;
#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod host;
pub(crate) use host::{
    alert, drag_window, install, open_in_browser, reopened, statistics_chrome,
    system_prefers_chinese, web_content_hooks, window_opened, windows_changed,
};
