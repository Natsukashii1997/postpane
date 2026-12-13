//! How far each HUD window reaches from its edge (#720, after agent-hud-open
//! 63aa2cf0). The page lays out on the whole canvas either way; at rest the
//! window covers only the part next to the edge that the page says it draws
//! on, so it no longer lies over other apps' windows and dialogs. macOS hides a
//! sheet's buttons while any window above overlaps them, transparent or not.
use std::sync::PoisonError;

use super::{
    configure, host, owner_for_window, Display, Edge, HudState, HudWindows, InteractiveRegion,
    LogicalRect, Rect, Shared,
};

/// How far a window reaches before its page has said, in points: about what
/// a sidebar at rest takes, so a starting HUD never covers the screen.
const STARTING_DEPTH: f64 = 192.0;

#[derive(Default)]
pub(super) struct Depth {
    /// What the page last asked: None before it asked, Some(None) for the
    /// whole canvas, Some(Some(points)) for that far from the edge.
    asked: Option<Option<f64>>,
    /// Where the window's top-left lies in the canvas, in points.
    offset: (f64, f64),
    /// Whether the window covers the whole canvas now.
    whole: bool,
    /// The display the window was last placed on, for a depth change.
    pub(super) display: Option<Display>,
}

impl Depth {
    /// The part of `canvas` (physical pixels) the window covers now. A host
    /// without shallow windows, or a drag, which previews across the whole
    /// canvas, always covers all of it.
    pub(super) fn frame(&mut self, canvas: Rect, scale: f64, edge: Edge, shallow: bool) -> Rect {
        let depth = self
            .asked
            .unwrap_or(Some(STARTING_DEPTH))
            .filter(|_| shallow)
            .map(|depth| (depth * scale).round().max(1.0) as u32);
        let frame = depth_frame(canvas, edge, depth);
        self.whole = depth.is_none();
        self.offset = (
            f64::from(frame.x - canvas.x) / scale,
            f64::from(frame.y - canvas.y) / scale,
        );
        frame
    }

    /// The whole canvas in points, from where the window was `placed`.
    pub(super) fn canvas(&self, placed: LogicalRect, canvas: Rect, scale: f64) -> LogicalRect {
        LogicalRect {
            x: placed.x - self.offset.0,
            y: placed.y - self.offset.1,
            width: f64::from(canvas.width) / scale,
            height: f64::from(canvas.height) / scale,
        }
    }
}

/// The part of a canvas the window covers: all of it, or the `depth` physical
/// pixels next to its edge, never empty and never deeper than the canvas.
pub(super) fn depth_frame(canvas: Rect, edge: Edge, depth: Option<u32>) -> Rect {
    let Some(depth) = depth else {
        return canvas;
    };
    let width = depth.clamp(1, canvas.width);
    let height = depth.clamp(1, canvas.height);
    match edge {
        Edge::Top => Rect { height, ..canvas },
        Edge::Bottom => Rect {
            y: canvas.y.saturating_add((canvas.height - height) as i32),
            height,
            ..canvas
        },
        Edge::Left => Rect { width, ..canvas },
        Edge::Right => Rect {
            x: canvas.x.saturating_add((canvas.width - width) as i32),
            width,
            ..canvas
        },
    }
}

/// `depth` in points from the window's edge, None for the whole canvas: the
/// page asks for the whole canvas the moment the pointer starts to open the
/// panel, and for its strip and what is out beside it at rest.
#[tauri::command]
pub async fn hud_set_depth(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    depth: Option<f64>,
    windows: tauri::State<'_, HudWindows>,
) -> Result<(), String> {
    let shared = owner_for_window(&windows.0, &window)?;
    if depth.is_some_and(|depth| !depth.is_finite() || depth < 1.0) {
        return Err("A HUD depth must be a finite number of points, at least 1".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut state = shared.state.lock().unwrap_or_else(PoisonError::into_inner);
        shared.ensure_connected()?;
        let same = state.depth.asked == Some(depth) && state.depth.whole == depth.is_none();
        state.depth.asked = Some(depth);
        // A hidden HUD, a drag or a host without shallow windows takes the
        // depth at its next configuration, if at all.
        let config = state.config.clone().filter(|config| config.visible);
        let display = state.depth.display.clone();
        let (Some(config), Some(display)) = (config, display) else {
            return Ok(());
        };
        if same || state.drag.is_some() || !host::SHALLOW_WINDOWS {
            return Ok(());
        }
        configure(&app, config, &mut state, &shared, display, false)?;
        drop(state);
        shared.changed.notify_all();
        Ok(())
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
    configure(app, config, state, owner, display, true).map(|_| ())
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

    const CANVAS: Rect = Rect {
        x: 1060,
        y: 0,
        width: 1880,
        height: 1912,
    };

    fn sides(rect: Rect) -> (i32, i32, u32, u32) {
        (rect.x, rect.y, rect.width, rect.height)
    }

    #[test]
    fn a_shallow_window_keeps_to_its_edge_of_the_canvas() {
        assert_eq!(sides(depth_frame(CANVAS, Edge::Right, None)), sides(CANVAS));
        assert_eq!(
            sides(depth_frame(CANVAS, Edge::Right, Some(768))),
            (2172, 0, 768, 1912)
        );
        assert_eq!(
            sides(depth_frame(CANVAS, Edge::Left, Some(160))),
            (1060, 0, 160, 1912)
        );
        assert_eq!(
            sides(depth_frame(CANVAS, Edge::Top, Some(240))),
            (1060, 0, 1880, 240)
        );
        assert_eq!(
            sides(depth_frame(CANVAS, Edge::Bottom, Some(240))),
            (1060, 1672, 1880, 240)
        );
        assert_eq!(depth_frame(CANVAS, Edge::Right, Some(9000)).width, 1880);
        assert_eq!(depth_frame(CANVAS, Edge::Bottom, Some(0)).height, 1);
    }

    #[test]
    fn a_window_starts_shallow_and_follows_what_the_page_asks() {
        let mut depth = Depth::default();
        // Before the page says: the starting depth, 192 points at scale 2.
        assert_eq!(
            sides(depth.frame(CANVAS, 2.0, Edge::Right, true)),
            (2556, 0, 384, 1912)
        );
        assert_eq!(depth.offset, (748.0, 0.0));
        depth.asked = Some(Some(384.0));
        assert_eq!(
            sides(depth.frame(CANVAS, 2.0, Edge::Right, true)),
            (2172, 0, 768, 1912)
        );
        assert_eq!(depth.offset, (556.0, 0.0));
        depth.asked = Some(None);
        assert_eq!(
            sides(depth.frame(CANVAS, 2.0, Edge::Right, true)),
            sides(CANVAS)
        );
        assert_eq!(depth.offset, (0.0, 0.0));
    }

    #[test]
    fn a_host_without_shallow_windows_covers_the_whole_canvas() {
        let mut depth = Depth {
            asked: Some(Some(96.0)),
            ..Depth::default()
        };
        assert_eq!(
            sides(depth.frame(CANVAS, 2.0, Edge::Right, false)),
            sides(CANVAS)
        );
        assert_eq!(depth.offset, (0.0, 0.0));
    }

    #[test]
    fn the_page_keeps_the_whole_canvas_wherever_the_window_ends() {
        let mut depth = Depth {
            asked: Some(Some(384.0)),
            ..Depth::default()
        };
        depth.frame(CANVAS, 2.0, Edge::Right, true);
        let placed = LogicalRect {
            x: 1086.0,
            y: 0.0,
            width: 384.0,
            height: 956.0,
        };
        let canvas = depth.canvas(placed, CANVAS, 2.0);
        assert_eq!(
            (canvas.x, canvas.y, canvas.width, canvas.height),
            (530.0, 0.0, 940.0, 956.0)
        );
    }
}
