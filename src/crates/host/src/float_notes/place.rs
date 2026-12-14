//! Where the notes open: where they were last dragged to, while that screen
//! is still there, else beside the ball. Only a move the person made by
//! dragging the panel's header is kept: PostPane's own placing, and a screen
//! coming or going while the panel shows, are not.
use super::{inside, panel_frame, Rect, HOME_ITEM};
use std::{path::PathBuf, sync::Mutex, time::Duration};
use tauri::{Manager, WebviewWindow};

/// A screen as the window manager reports it: its name and whole frame, in
/// points. A screen that moved, changed size or went away matches no more.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub(crate) struct Screen {
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Where the person left the panel: its top-left corner, in points, on `screen`.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub(crate) struct Kept {
    pub screen: Screen,
    pub x: f64,
    pub y: f64,
}

/// What this showing of the panel knows, set each time PostPane places it.
#[derive(Debug, PartialEq)]
pub(crate) struct Showing {
    /// A drag of the header began after PostPane placed the panel.
    pub dragged: bool,
    /// Where PostPane put the panel's top-left corner.
    pub placed: (f64, f64),
    /// The screens there were when it did.
    pub screens: Vec<Screen>,
    /// The ball and its screen's usable area at the last opening: 回到猫球旁
    /// places the panel there again.
    pub ball: Rect,
    pub area: Rect,
}

/// Where the panel opens: at `kept` while a screen like its own is there,
/// pulled inside that screen's usable area; else `beside`, the ball's place.
/// `screens` pairs each screen with its usable area.
pub(crate) fn opening_frame(kept: Option<&Kept>, screens: &[(Screen, Rect)], beside: Rect) -> Rect {
    kept.and_then(|kept| {
        screens
            .iter()
            .find(|(screen, _)| *screen == kept.screen)
            .map(|(_, area)| inside(kept.x, kept.y, *area))
    })
    .unwrap_or(beside)
}

/// Whether the panel being at `at` (top-left, points) with `screens` around
/// is a place the person dragged it to.
pub(crate) fn users_move(showing: &Showing, at: (f64, f64), screens: &[Screen]) -> bool {
    let moved = (at.0 - showing.placed.0).abs() >= 0.5 || (at.1 - showing.placed.1).abs() >= 0.5;
    showing.dragged && moved && screens == showing.screens.as_slice()
}

static SHOWING: Mutex<Option<Showing>> = Mutex::new(None);
/// Counts the places kept, so only the last of a drag's moves is written.
/// Held while the file is written or removed, so a forgotten place is never
/// written back by a move that was waiting to settle.
static WRITES: Mutex<u64> = Mutex::new(0);
const FILE: &str = "float-notes-place.json";
/// The panel reports many moves while it is dragged; the last one is written.
const SETTLE: Duration = Duration::from_millis(400);

fn file() -> Option<PathBuf> {
    agent_hud_runtime::local_tools_directory()
        .ok()
        .map(|folder| folder.join(FILE))
}

pub(crate) fn kept() -> Option<Kept> {
    let text = std::fs::read(file()?).ok()?;
    serde_json::from_slice(&text).ok()
}

fn write(kept: Option<&Kept>) {
    let Some(path) = file() else { return };
    let result = match kept {
        None => match std::fs::remove_file(&path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        },
        Some(kept) => (|| {
            let temp = path.with_extension("json.tmp");
            std::fs::write(&temp, serde_json::to_vec(kept)?)?;
            std::fs::rename(&temp, &path)
        })(),
    };
    if let Err(error) = result {
        agent_hud_runtime::note!("随手记小窗位置没存上：{error}");
    }
}

/// PostPane placed the panel: moves from here on count only after a drag.
pub(crate) fn placed(showing: Showing) {
    *SHOWING.lock().unwrap_or_else(|poison| poison.into_inner()) = Some(showing);
}

/// The person began dragging the header.
pub(crate) fn drag_began() {
    if let Some(showing) = SHOWING
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .as_mut()
    {
        showing.dragged = true;
    }
}

/// The ball and area of the last opening, for 回到猫球旁.
pub(crate) fn last_ball() -> Option<(Rect, Rect)> {
    SHOWING
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .as_ref()
        .map(|showing| (showing.ball, showing.area))
}

/// The window moved to `at` on `screen`: kept when it is the person's drag,
/// written once the moves settle.
pub(crate) fn moved(at: (f64, f64), screen: Screen, screens: &[Screen]) {
    let ours = SHOWING
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
        .as_ref()
        .is_some_and(|showing| users_move(showing, at, screens));
    if !ours {
        return;
    }
    let kept = Kept {
        screen,
        x: at.0,
        y: at.1,
    };
    let turn = {
        let mut writes = WRITES.lock().unwrap_or_else(|poison| poison.into_inner());
        *writes += 1;
        *writes
    };
    std::thread::spawn(move || {
        std::thread::sleep(SETTLE);
        let writes = WRITES.lock().unwrap_or_else(|poison| poison.into_inner());
        if *writes == turn {
            write(Some(&kept));
        }
    });
}

/// 回到猫球旁: the place is forgotten, and the panel follows the ball again.
pub(crate) fn forget() {
    let mut writes = WRITES.lock().unwrap_or_else(|poison| poison.into_inner());
    *writes += 1;
    write(None);
}

// The window side: reading the screens, placing the panel, its menu.

pub(super) fn screen_of(monitor: &tauri::Monitor) -> Screen {
    let scale = monitor.scale_factor();
    let at = monitor.position().to_logical::<f64>(scale);
    let size = monitor.size().to_logical::<f64>(scale);
    Screen {
        name: monitor.name().cloned().unwrap_or_default(),
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

pub(super) fn work_area(monitor: &tauri::Monitor) -> Rect {
    let scale = monitor.scale_factor();
    let at = monitor.work_area().position.to_logical::<f64>(scale);
    let size = monitor.work_area().size.to_logical::<f64>(scale);
    Rect {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    }
}

pub(super) fn screens(window: &WebviewWindow) -> Vec<tauri::Monitor> {
    window.available_monitors().unwrap_or_default()
}

/// Puts the panel at `frame`, and starts this showing: moves from here on
/// are kept only after a drag of the header.
pub(super) fn place_at(
    notes: &WebviewWindow,
    frame: Rect,
    ball: Rect,
    area: Rect,
) -> Result<(), String> {
    placed(Showing {
        dragged: false,
        placed: (frame.x, frame.y),
        screens: screens(notes).iter().map(screen_of).collect(),
        ball,
        area,
    });
    notes
        .set_size(tauri::LogicalSize::new(frame.width, frame.height))
        .map_err(|error| error.to_string())?;
    notes
        .set_position(tauri::LogicalPosition::new(frame.x, frame.y))
        .map_err(|error| error.to_string())
}

/// The window reported a move: kept when it is the person's drag.
pub(super) fn window_moved(notes: &WebviewWindow, at: tauri::PhysicalPosition<i32>) {
    let Ok(scale) = notes.scale_factor() else {
        return;
    };
    let Ok(Some(monitor)) = notes.current_monitor() else {
        return;
    };
    let at = at.to_logical::<f64>(scale);
    let all: Vec<_> = screens(notes).iter().map(screen_of).collect();
    moved((at.x, at.y), screen_of(&monitor), &all);
}

/// 回到猫球旁: forgets the kept place and, while the panel shows, puts it
/// beside the ball again.
pub(super) fn go_home(notes: &WebviewWindow) {
    forget();
    if let Some((ball, area)) = last_ball() {
        if notes.is_visible().unwrap_or(false) {
            let _ = place_at(notes, panel_frame(ball, area), ball, area);
        }
    }
}

pub(super) fn header_menu(notes: &WebviewWindow) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    let app = notes.app_handle();
    let home = MenuItem::with_id(app, HOME_ITEM, "回到猫球旁", true, None::<&str>)?;
    notes.popup_menu(&Menu::with_items(app, &[&home])?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(name: &str, x: f64) -> Screen {
        Screen {
            name: name.into(),
            x,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
        }
    }
    fn area(x: f64) -> Rect {
        Rect {
            x,
            y: 25.0,
            width: 1440.0,
            height: 850.0,
        }
    }
    const BESIDE: Rect = Rect {
        x: 1006.0,
        y: 200.0,
        width: 368.0,
        height: 600.0,
    };
    fn showing() -> Showing {
        Showing {
            dragged: false,
            placed: (1006.0, 200.0),
            screens: vec![screen("Built-in", 0.0)],
            ball: Rect {
                x: 1382.0,
                y: 200.0,
                width: 52.0,
                height: 52.0,
            },
            area: area(0.0),
        }
    }

    #[test]
    fn with_nothing_kept_the_panel_opens_beside_the_ball() {
        let screens = [(screen("Built-in", 0.0), area(0.0))];
        assert_eq!(opening_frame(None, &screens, BESIDE), BESIDE);
    }

    #[test]
    fn a_kept_place_on_a_screen_still_there_is_where_the_panel_opens() {
        let kept = Kept {
            screen: screen("Built-in", 0.0),
            x: 300.0,
            y: 120.0,
        };
        let screens = [(screen("Built-in", 0.0), area(0.0))];
        let frame = opening_frame(Some(&kept), &screens, BESIDE);
        assert_eq!(
            (frame.x, frame.y, frame.width, frame.height),
            (300.0, 120.0, 368.0, 600.0)
        );
    }

    #[test]
    fn a_kept_place_past_the_screen_edge_is_pulled_inside_it() {
        let kept = Kept {
            screen: screen("Built-in", 0.0),
            x: 5000.0,
            y: -40.0,
        };
        let screens = [(screen("Built-in", 0.0), area(0.0))];
        let frame = opening_frame(Some(&kept), &screens, BESIDE);
        assert_eq!((frame.x, frame.y), (1440.0 - 368.0 - 12.0, 25.0 + 12.0));
    }

    #[test]
    fn a_kept_place_whose_screen_is_gone_or_moved_opens_beside_the_ball() {
        let kept = Kept {
            screen: screen("DELL", 1440.0),
            x: 1800.0,
            y: 120.0,
        };
        let only_built_in = [(screen("Built-in", 0.0), area(0.0))];
        assert_eq!(opening_frame(Some(&kept), &only_built_in, BESIDE), BESIDE);
        let moved = [
            (screen("Built-in", 0.0), area(0.0)),
            (screen("DELL", -1440.0), area(-1440.0)),
        ];
        assert_eq!(opening_frame(Some(&kept), &moved, BESIDE), BESIDE);
    }

    #[test]
    fn postpane_placing_the_panel_is_never_kept() {
        let screens = [screen("Built-in", 0.0)];
        // Not dragged: a late report of PostPane's own move, anywhere.
        assert!(!users_move(&showing(), (1006.0, 200.0), &screens));
        assert!(!users_move(&showing(), (300.0, 120.0), &screens));
    }

    #[test]
    fn a_drag_away_from_where_postpane_put_it_is_kept() {
        let mut dragged = showing();
        dragged.dragged = true;
        let screens = [screen("Built-in", 0.0)];
        assert!(users_move(&dragged, (300.0, 120.0), &screens));
        // Still where PostPane put it: a press on the header that went nowhere.
        assert!(!users_move(&dragged, (1006.2, 200.0), &screens));
    }

    #[test]
    fn a_move_while_the_screens_changed_is_not_kept() {
        let mut dragged = showing();
        dragged.dragged = true;
        let two = [screen("Built-in", 0.0), screen("DELL", 1440.0)];
        assert!(!users_move(&dragged, (300.0, 120.0), &two));
        assert!(!users_move(&dragged, (300.0, 120.0), &[]));
    }

    #[test]
    fn a_kept_place_reads_back_as_written() {
        let kept = Kept {
            screen: screen("Built-in", 0.0),
            x: 300.5,
            y: 120.0,
        };
        let text = serde_json::to_string(&kept).unwrap();
        assert_eq!(serde_json::from_str::<Kept>(&text).unwrap(), kept);
    }
}
