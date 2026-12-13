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
    /// The depth the window was last placed at, as `asked` reads; only a
    /// placement that succeeded changes it, so a failed one is tried again.
    applied: Option<Option<f64>>,
    /// Where the window's top-left lies in the canvas, in points.
    offset: (f64, f64),
    /// Whether the window covers the whole canvas now.
    whole: bool,
    /// The display the window was last placed on, for a depth change.
    pub(super) display: Option<Display>,
}

/// Where a window is to go, before it is placed there.
pub(super) struct Plan {
    /// The part of the canvas, in physical pixels.
    pub(super) frame: Rect,
    depth: Option<f64>,
    offset: (f64, f64),
}

impl Depth {
    /// The part of `canvas` (physical pixels) the window is to cover. A host
    /// without shallow windows, or a drag, which previews across the whole
    /// canvas, always covers all of it. Nothing counts until `commit`.
    pub(super) fn plan(&self, canvas: Rect, scale: f64, edge: Edge, shallow: bool) -> Plan {
        let depth = self
            .asked
            .unwrap_or(Some(STARTING_DEPTH))
            .filter(|_| shallow);
        let pixels = depth.map(|depth| (depth * scale).round().max(1.0) as u32);
        let frame = depth_frame(canvas, edge, pixels);
        let offset = (
            f64::from(frame.x - canvas.x) / scale,
            f64::from(frame.y - canvas.y) / scale,
        );
        Plan {
            frame,
            depth,
            offset,
        }
    }

    /// The window was placed as `plan` said.
    pub(super) fn commit(&mut self, plan: &Plan) {
        self.applied = Some(plan.depth);
        self.whole = plan.depth.is_none();
        self.offset = plan.offset;
    }

    /// The whole canvas in points, from where the window was `placed`. A
    /// whole window is the canvas its host placed, which may be wider than
    /// planned: a Wayland layer HUD covers its whole output (#725 P1-02).
    pub(super) fn canvas(&self, placed: LogicalRect, canvas: Rect, scale: f64) -> LogicalRect {
        if self.whole {
            return placed;
        }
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
        let same = state.depth.applied == Some(depth);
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

fn from_window(window: (f64, f64), offset: (f64, f64)) -> (f64, f64) {
    (window.0 - offset.0, window.1 - offset.1)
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

    /// Plans and, as a successful placement does, commits.
    fn placed(depth: &mut Depth, edge: Edge, shallow: bool) -> Rect {
        let plan = depth.plan(CANVAS, 2.0, edge, shallow);
        depth.commit(&plan);
        plan.frame
    }

    #[test]
    fn a_window_starts_shallow_and_follows_what_the_page_asks() {
        let mut depth = Depth::default();
        // Before the page says: the starting depth, 192 points at scale 2.
        assert_eq!(
            sides(placed(&mut depth, Edge::Right, true)),
            (2556, 0, 384, 1912)
        );
        assert_eq!(depth.offset, (748.0, 0.0));
        depth.asked = Some(Some(384.0));
        assert_eq!(
            sides(placed(&mut depth, Edge::Right, true)),
            (2172, 0, 768, 1912)
        );
        assert_eq!(depth.offset, (556.0, 0.0));
        assert_eq!(depth.applied, Some(Some(384.0)));
        depth.asked = Some(None);
        assert_eq!(sides(placed(&mut depth, Edge::Right, true)), sides(CANVAS));
        assert_eq!(depth.offset, (0.0, 0.0));
        assert_eq!(depth.applied, Some(None));
    }

    #[test]
    fn a_host_without_shallow_windows_covers_the_whole_canvas() {
        let mut depth = Depth {
            asked: Some(Some(96.0)),
            ..Depth::default()
        };
        assert_eq!(sides(placed(&mut depth, Edge::Right, false)), sides(CANVAS));
        assert_eq!(depth.offset, (0.0, 0.0));
    }

    #[test]
    fn the_page_keeps_the_whole_canvas_wherever_the_window_ends() {
        let mut depth = Depth {
            asked: Some(Some(384.0)),
            ..Depth::default()
        };
        placed(&mut depth, Edge::Right, true);
        let window = LogicalRect {
            x: 1086.0,
            y: 0.0,
            width: 384.0,
            height: 956.0,
        };
        let canvas = depth.canvas(window, CANVAS, 2.0);
        assert_eq!(
            (canvas.x, canvas.y, canvas.width, canvas.height),
            (530.0, 0.0, 940.0, 956.0)
        );
    }

    #[test]
    fn a_whole_window_keeps_the_canvas_its_host_placed_even_wider_than_planned() {
        // #725 P1-02: a Wayland layer HUD covers its whole output, wider than
        // the planned 940-point column; its page must lay out on all of it.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right, false);
        let output = LogicalRect {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
        };
        let canvas = depth.canvas(output, CANVAS, 2.0);
        assert_eq!(
            (canvas.x, canvas.y, canvas.width, canvas.height),
            (0.0, 0.0, 1920.0, 1080.0)
        );
    }

    #[test]
    fn a_plan_counts_only_once_the_window_was_placed() {
        // #725 P2-06: a placement that failed leaves what was last applied, so
        // the same depth asked again is tried again.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right, true);
        depth.asked = Some(None);
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, true);
        assert_eq!(sides(plan.frame), sides(CANVAS));
        assert_eq!(depth.applied, Some(Some(STARTING_DEPTH)));
        assert_eq!(depth.offset, (748.0, 0.0));
        assert!(!depth.whole);
        depth.commit(&plan);
        assert_eq!(depth.applied, Some(None));
        assert!(depth.whole);
    }

    #[test]
    fn the_canvas_starts_where_the_window_starts_less_its_offset() {
        // #725 P2-03: a 192-point window at x 1278 shows a canvas from 530.
        assert_eq!(from_window((1278.0, 0.0), (748.0, 0.0)), (530.0, 0.0));
        assert_eq!(from_window((530.0, 0.0), (0.0, 0.0)), (530.0, 0.0));
    }
}
