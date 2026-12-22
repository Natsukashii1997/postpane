//! macOS: the Dock icon follows the open windows, ⌘⌥H toggles the glow, a
//! Dock click reopens Settings, and Statistics draws under a transparent title
//! bar. The app starts without Settings (#696), so outside the Dock.
use tauri::Manager;

#[path = "macos_hotkey.rs"]
mod hotkey;

pub(crate) fn install(app: &tauri::AppHandle) {
    hotkey::install(app);
    windows_changed(app);
}

/// Settings or Statistics was shown: the app joins the Dock and app switcher.
pub(crate) fn window_opened(app: &tauri::AppHandle) {
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
}

/// The app keeps a Dock icon only while Settings or Statistics is open.
pub(crate) fn windows_changed(app: &tauri::AppHandle) {
    let any_open = ["main", "statistics"].iter().any(|label| {
        app.get_webview_window(label)
            .is_some_and(|w| w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false))
    });
    let _ = app.set_activation_policy(if any_open {
        tauri::ActivationPolicy::Regular
    } else {
        tauri::ActivationPolicy::Accessory
    });
}

/// A click on the Dock icon while no window is open.
pub(crate) fn reopened(event: &tauri::RunEvent) -> bool {
    matches!(event, tauri::RunEvent::Reopen { .. })
}

pub(crate) fn statistics_chrome<'a>(
    builder: tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
) -> tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
}

/// WebKit ends a page's content process when it crashes or grows too large,
/// and the window then draws nothing. The app logs it and reloads the page
/// from another thread: the reload reaches the event loop as a message instead
/// of borrowing the window table inside WebKit's callback, where Tauri's own
/// reload gives up silently when the table is in use (#512).
pub(crate) fn web_content_hooks(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.on_web_content_process_terminate(|webview| {
        let webview = webview.clone();
        std::thread::spawn(move || {
            super::web_process::process_ended(
                webview.label(),
                || webview.reload().map_err(|error| error.to_string()),
                |line| agent_hud_runtime::note!("{line}"),
            );
        });
    })
}

pub(crate) fn system_prefers_chinese() -> bool {
    objc2_foundation::NSLocale::preferredLanguages()
        .firstObject()
        .is_some_and(|language| language.to_string().starts_with("zh"))
}

/// An app-modal alert from a process that has not started Tauri yet.
pub(crate) fn alert(title: &str, body: &str, ok: &str) {
    use objc2_app_kit::{NSAlert, NSApplication, NSApplicationActivationPolicy};
    use objc2_foundation::{MainThreadMarker, NSString};
    let Some(mtm) = MainThreadMarker::new() else {
        eprintln!("{title}: {body}");
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    app.setActivationPolicy(NSApplicationActivationPolicy::Accessory);
    app.activate();
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(body));
    alert.addButtonWithTitle(&NSString::from_str(ok));
    alert.runModal();
}

/// Opens `url` in the default browser.
pub(crate) fn open_in_browser(url: &str) -> Result<(), String> {
    std::process::Command::new("/usr/bin/open")
        .arg(url)
        .spawn()
        .map(|_| ())
        .map_err(|error| error.to_string())
}

/// Starts dragging `window` while the left button is still down. macOS is
/// handed a press made now at the pointer: the event current when the page's
/// request arrives may no longer be the press, and a window dragged from a
/// stale event jumps or does not move (#730 PP730-P1-01). `began` is called
/// just before the drag, and not at all when none starts: the button is
/// already up, or there is no window or press to drag with (PP730-P2-05).
pub(crate) fn drag_window(
    window: &tauri::WebviewWindow,
    began: impl FnOnce(&tauri::WebviewWindow) + Send + 'static,
) {
    use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSWindow};
    let target = window.clone();
    let _ = window.run_on_main_thread(move || {
        if NSEvent::pressedMouseButtons() & 1 == 0 {
            return;
        }
        let Ok(pointer) = target.ns_window() else {
            return;
        };
        if pointer.is_null() {
            return;
        }
        let native = unsafe { &*pointer.cast::<NSWindow>() };
        let at = native.mouseLocationOutsideOfEventStream();
        let now = objc2_foundation::NSProcessInfo::processInfo().systemUptime();
        let press = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            NSEventType::LeftMouseDown,
            at,
            NSEventModifierFlags::empty(),
            now,
            native.windowNumber(),
            None,
            0,
            1,
            1.0,
        );
        if let Some(press) = press {
            began(&target);
            native.performWindowDragWithEvent(&press);
        }
    });
}
