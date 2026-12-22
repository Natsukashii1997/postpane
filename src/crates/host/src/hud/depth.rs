//! How far each HUD window reaches from its edge (#720, after agent-hud-open
//! 63aa2cf0). The page lays out on the whole canvas either way; at rest the
//! window covers only the part next to the edge that the page says it draws
//! on, so it no longer lies over other apps' windows and dialogs. macOS hides a
//! sheet's buttons while any window above overlaps them, transparent or not.
use std::sync::PoisonError;

use super::{
    configure, emit_geometry, host, owner_for_window, resolve_display, Display, HudConfig,
    HudState, HudWindows, InteractiveRegion, LogicalRect, Shared,
};

mod model;
pub(super) use model::*;

/// `depth` in points from the window's edge, None for the whole canvas: the
/// page asks for the whole canvas the moment the pointer starts to open the
/// panel, and for its strip and what is out beside it at rest. Without an
/// `epoch` a new page instance claims the window, which voids every request
/// of an earlier one (#725 P1-01). Every answer says where the window is.
#[tauri::command]
pub async fn hud_set_depth(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    depth: Option<f64>,
    epoch: Option<u64>,
    windows: tauri::State<'_, HudWindows>,
) -> Result<DepthState, String> {
    let shared = owner_for_window(&windows.0, &window)?;
    if depth.is_some_and(|depth| !depth.is_finite() || depth < 1.0) {
        return Err("A HUD depth must be a finite number of points, at least 1".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = shared.state.lock().unwrap_or_else(PoisonError::into_inner);
        shared.ensure_connected()?;
        let Some(epoch) = epoch else {
            let epoch = state.depth.claim();
            return Ok(state.depth.state(epoch, true));
        };
        if !state.depth.writes(epoch) {
            return Ok(state.depth.state(epoch, false));
        }
        state.depth.asked = Some(depth);
        // A hidden HUD, a drag or a host without shallow windows takes the
        // depth at its next configuration, if at all.
        let config = state.config.clone().filter(|config| config.visible);
        let display = state.depth.display.clone();
        let (Some(config), Some(mut display)) = (config, display) else {
            return Ok(state.depth.state(epoch, true));
        };
        let same = state.depth.applied == Applied::Known(depth);
        if !same && state.drag.is_none() && host::SHALLOW_WINDOWS {
            // A display whose scale changed since it was measured is measured
            // again, so the window and its pinned page share one scale.
            let scale = window.scale_factor().map_err(|error| error.to_string())?;
            if (scale - display.monitor.scale_factor()).abs() > 0.001 {
                display = resolve_display(&app, &config)?;
            }
            state.depth.asking = true;
            let before = state.geometry.as_ref().map(|geometry| geometry.canvas);
            let placed = configure(&app, config, &mut state, &shared, display, false);
            state.depth.asking = false;
            // Answered, not refused: the answer says at which revision the
            // window is no longer known, so a page can tell a failure from
            // before a newer geometry (#726).
            if let Err(error) = placed {
                agent_hud_runtime::note!("Agent HUD depth: {error}");
            }
            // A display measured anew may have changed the canvas: the page
            // lays out on the new one (#725 P2-12), also when only what
            // follows the placement failed (#726).
            let after = state.geometry.as_ref().map(|geometry| geometry.canvas);
            if let Some(geometry) = state.geometry.as_ref().filter(|_| moved(before, after)) {
                emit_geometry(&app, geometry);
            }
        }
        let answer = state.depth.state(epoch, true);
        drop(state);
        shared.changed.notify_all();
        Ok(answer)
    })
    .await
    .map_err(|error| format!("HUD depth worker failed: {error}"))?
}

/// A drag previews across the whole canvas: a shallow window grows to it
/// before the first preview.
pub(super) fn grow_for_drag(
    app: &tauri::AppHandle,
    state: &mut HudState,
    owner: &Shared,
) -> Result<(), String> {
    let Some(drag) = state.drag.as_ref().filter(|_| !state.depth.whole) else {
        return Ok(());
    };
    let (config, display) = (drag.config.clone(), drag.display.clone());
    place_drag(app, config, state, owner, display)
}

/// Places a drag's window, which goes on only once read back whole: at pickup
/// (#725 P2-11) and at every edge it moves to (#726).
pub(super) fn place_drag(
    app: &tauri::AppHandle,
    config: HudConfig,
    state: &mut HudState,
    owner: &Shared,
    display: Display,
) -> Result<(), String> {
    configure(app, config, state, owner, display, true)?;
    state.depth.grown()
}

/// Whether the canvas moved or changed size between two geometries.
fn moved(before: Option<LogicalRect>, after: Option<LogicalRect>) -> bool {
    match (before, after) {
        (Some(a), Some(b)) => {
            (a.x - b.x).abs() > 0.5
                || (a.y - b.y).abs() > 0.5
                || (a.width - b.width).abs() > 0.5
                || (a.height - b.height).abs() > 0.5
        }
        (a, b) => a.is_some() != b.is_some(),
    }
}

/// The page's size in points: the whole canvas, which a shallow window shows
/// only part of.
pub(super) fn page_size(
    window: &tauri::WebviewWindow,
    state: &HudState,
) -> Result<(f64, f64), String> {
    if let Some(geometry) = state.geometry.as_ref() {
        return Ok((geometry.canvas.width, geometry.canvas.height));
    }
    let viewport = window.inner_size().map_err(|error| error.to_string())?;
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    if !scale.is_finite() || scale <= 0.0 {
        return Err("The HUD window reported an invalid scale".into());
    }
    Ok((
        f64::from(viewport.width) / scale,
        f64::from(viewport.height) / scale,
    ))
}

/// Where the canvas's top-left is on screen, in logical points: where the
/// window is, less how far into the canvas it starts. Both are read under the
/// owner's lock, which a depth change holds while it moves the window, so a
/// pendant's panel never mixes a window from before with an offset from after
/// (#725 P2-03).
pub(crate) fn canvas_origin(window: &tauri::WebviewWindow) -> Result<(f64, f64), String> {
    use tauri::Manager;
    let windows = window.app_handle().state::<HudWindows>();
    let shared = owner_for_window(&windows.0, window)?;
    let state = shared.state.lock().unwrap_or_else(PoisonError::into_inner);
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let at = window
        .inner_position()
        .map_err(|error| error.to_string())?
        .to_logical::<f64>(scale);
    Ok(from_window((at.x, at.y), state.depth.offset))
}

/// The reported regions, which are in the canvas's points, in the window's
/// own, as a host's input shape is.
pub(super) fn window_regions(state: &HudState) -> Vec<InteractiveRegion> {
    let (dx, dy) = state.depth.offset;
    let regions = state.regions.as_deref().unwrap_or_default().iter();
    regions
        .map(|region| InteractiveRegion {
            x: region.x - dx,
            y: region.y - dy,
            ..*region
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, width: f64, height: f64) -> LogicalRect {
        LogicalRect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn a_canvas_measured_anew_at_another_size_is_sent_to_the_page() {
        // #725 P2-12: a display measured again at a new scale changes the
        // canvas; the page must lay out on the new one.
        let before = Some(rect(530.0, 0.0, 940.0, 956.0));
        assert!(!moved(before, Some(rect(530.0, 0.0, 940.0, 956.0))));
        assert!(moved(before, Some(rect(530.0, 0.0, 940.0, 800.0))));
        assert!(moved(None, Some(rect(530.0, 0.0, 940.0, 956.0))));
    }
}
