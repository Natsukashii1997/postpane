//! What a HUD window knows about its depth: what the page asked, where the
//! window was placed and read back, and which page instance may ask (#720,
//! #725).
use super::super::{Display, Edge, LogicalRect, Rect};

/// How far a window reaches before its page has said, in points: about what
/// a sidebar at rest takes, so a starting HUD never covers the screen.
const STARTING_DEPTH: f64 = 192.0;

/// What is known about where the window was placed.
#[derive(Clone, Copy, Default, PartialEq)]
pub(in crate::hud) enum Applied {
    /// Never placed yet.
    #[default]
    Never,
    /// Placed and read back at this depth: None for the whole canvas.
    Known(Option<f64>),
    /// A placement failed, timed out or read back otherwise (#725 P2-06).
    Unknown,
}

#[derive(Default)]
pub(in crate::hud) struct Depth {
    /// What the page last asked: None before it asked, Some(None) for the
    /// whole canvas, Some(Some(points)) for that far from the edge.
    pub(in crate::hud) asked: Option<Option<f64>>,
    /// Whether this configuration is a page's request; any other keeps the
    /// depth the window has, so only the page ever narrows it (#725 P2-02).
    pub(in crate::hud) asking: bool,
    pub(in crate::hud) applied: Applied,
    /// The page instance that claimed the window last: only its requests
    /// are taken (#725 P1-01).
    epoch: u64,
    /// Moves at every read-back, so the page sees a window the host placed
    /// on its own (#725 P2-08).
    revision: u64,
    /// Where the window's top-left lies in the canvas, in points.
    pub(in crate::hud) offset: (f64, f64),
    /// Whether the window covers the whole canvas now, as read back.
    pub(in crate::hud) whole: bool,
    /// Whether the page is pinned at the canvas inside the window, as on a
    /// Mac; elsewhere the window is the canvas.
    pinned: bool,
    /// The display the window was last placed on, for a depth change.
    pub(in crate::hud) display: Option<Display>,
}

/// Where a window is to go, before it is placed there.
pub(in crate::hud) struct Plan {
    /// The part of the canvas, in physical pixels.
    pub(in crate::hud) frame: Rect,
    depth: Option<f64>,
    /// Whether the read-back is checked against the plan: a host with
    /// shallow windows pins its page; any other takes what it was given.
    pinned: bool,
}

/// What a page is told after each request: its own epoch, whether its
/// request was taken, and where the window is.
#[derive(serde::Serialize)]
pub struct DepthState {
    pub(in crate::hud) epoch: u64,
    pub(in crate::hud) accepted: bool,
    depth: Option<f64>,
    known: bool,
    revision: u64,
}

/// Where the window is, as the page reads it with every geometry.
#[derive(Clone, serde::Serialize)]
pub struct DepthReport {
    /// Whether the window at rest follows the depth the page asks.
    pub(in crate::hud) follows: bool,
    depth: Option<f64>,
    pub(in crate::hud) known: bool,
    pub(in crate::hud) revision: u64,
}

impl Depth {
    /// The part of `canvas` (physical pixels) the window is to cover, on a
    /// host with `shallow` windows or not, `dragging` or not. A host without
    /// shallow windows, or a drag, which previews across the whole canvas,
    /// covers all of it. A page's request goes where it asks; any
    /// other configuration keeps the window's depth, or covers the whole
    /// canvas while that is not known.
    pub(in crate::hud) fn plan(
        &self,
        canvas: Rect,
        scale: f64,
        edge: Edge,
        (shallow, dragging): (bool, bool),
    ) -> Plan {
        let asked = self.asked.unwrap_or(Some(STARTING_DEPTH));
        let depth = match (shallow && !dragging, self.asking, self.applied) {
            (false, _, _) => None,
            (true, true, _) | (true, false, Applied::Never) => asked,
            (true, false, Applied::Known(depth)) => depth,
            (true, false, Applied::Unknown) => None,
        };
        let pixels = depth.map(|depth| (depth * scale).round().max(1.0) as u32);
        Plan {
            frame: depth_frame(canvas, edge, pixels),
            depth,
            pinned: shallow,
        }
    }

    /// The window is about to move on `display`: until it is read back,
    /// nothing is known, and a page reading the window now learns that, at a
    /// new revision (#725 P2-05). Nor is it known whole: a drag starting
    /// after a placement that never read back grows it first (#726).
    pub(in crate::hud) fn placing(&mut self, display: Option<&Display>) {
        self.applied = Applied::Unknown;
        self.whole = false;
        self.revision += 1;
        if let Some(display) = display {
            self.display = Some(display.clone());
        }
    }

    /// The window was placed and read back at `placed` (points). Where the
    /// page is pinned, the depth counts when the window's edge and depth are
    /// where planned, the whole canvas included (#725 P2-06); otherwise it
    /// stays unknown. The offset is always where the window really starts in
    /// the canvas, on both axes, so the pointer and pendants use the canvas
    /// where the page is pinned (#725 P2-09). Elsewhere the window is the
    /// canvas its host gave, which may be wider than planned (#725 P1-02).
    pub(in crate::hud) fn placed(
        &mut self,
        plan: &Plan,
        placed: LogicalRect,
        canvas: Rect,
        scale: f64,
        edge: Edge,
    ) {
        self.revision += 1;
        self.pinned = plan.pinned;
        if !plan.pinned {
            self.applied = Applied::Known(None);
            self.whole = true;
            self.offset = (0.0, 0.0);
            return;
        }
        let planned = |at: i32, size: u32| (f64::from(at) / scale, f64::from(size) / scale);
        let (near, size, got_near, got_size) = match edge {
            Edge::Top | Edge::Bottom => {
                let (y, height) = planned(plan.frame.y, plan.frame.height);
                (y, height, placed.y, placed.height)
            }
            Edge::Left | Edge::Right => {
                let (x, width) = planned(plan.frame.x, plan.frame.width);
                (x, width, placed.x, placed.width)
            }
        };
        let same = (near - got_near).abs() <= 0.5 && (size - got_size).abs() <= 0.5;
        self.applied = if same {
            Applied::Known(plan.depth)
        } else {
            Applied::Unknown
        };
        self.whole = self.applied == Applied::Known(None);
        self.offset = (
            placed.x - f64::from(canvas.x) / scale,
            placed.y - f64::from(canvas.y) / scale,
        );
    }

    /// Whether a drag may go on: its window was read back whole (#725 P2-11).
    pub(in crate::hud) fn grown(&self) -> Result<(), String> {
        if self.whole {
            Ok(())
        } else {
            Err("The HUD window did not grow to its whole canvas for the drag".into())
        }
    }

    /// A page instance takes the window over: every earlier one's requests,
    /// on their way or later, are refused from now on (#725 P1-01).
    pub(in crate::hud) fn claim(&mut self) -> u64 {
        self.epoch += 1;
        self.epoch
    }

    /// Whether a request of the page instance with `epoch` is taken.
    pub(in crate::hud) fn writes(&self, epoch: u64) -> bool {
        epoch == self.epoch
    }

    /// The answer to the instance with `epoch`; a refused one learns nothing
    /// that would let it ask again.
    pub(in crate::hud) fn state(&self, epoch: u64, accepted: bool) -> DepthState {
        let report = self.report(true);
        DepthState {
            epoch,
            accepted,
            depth: report.depth,
            known: report.known,
            revision: report.revision,
        }
    }

    pub(in crate::hud) fn report(&self, follows: bool) -> DepthReport {
        let (depth, known) = match self.applied {
            Applied::Known(depth) => (depth, true),
            _ => (None, false),
        };
        DepthReport {
            follows,
            depth,
            known,
            revision: self.revision,
        }
    }

    /// The whole canvas in points, from where the window was `placed`: where
    /// the page is pinned, the window's place less its offset; elsewhere the
    /// window itself.
    pub(in crate::hud) fn canvas(
        &self,
        placed: LogicalRect,
        canvas: Rect,
        scale: f64,
    ) -> LogicalRect {
        if !self.pinned {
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
pub(in crate::hud) fn depth_frame(canvas: Rect, edge: Edge, depth: Option<u32>) -> Rect {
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

/// Where the canvas starts on screen, given where the window starts and how
/// far into the canvas that is.
pub(in crate::hud) fn from_window(window: (f64, f64), offset: (f64, f64)) -> (f64, f64) {
    (window.0 - offset.0, window.1 - offset.1)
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

    fn logical(rect: Rect) -> LogicalRect {
        LogicalRect {
            x: f64::from(rect.x) / 2.0,
            y: f64::from(rect.y) / 2.0,
            width: f64::from(rect.width) / 2.0,
            height: f64::from(rect.height) / 2.0,
        }
    }

    /// Plans on a Mac (shallow windows) and places exactly where planned.
    fn placed(depth: &mut Depth, edge: Edge) -> Rect {
        let plan = depth.plan(CANVAS, 2.0, edge, (true, false));
        depth.placing(None);
        depth.placed(&plan, logical(plan.frame), CANVAS, 2.0, edge);
        plan.frame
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
        assert_eq!(sides(placed(&mut depth, Edge::Right)), (2556, 0, 384, 1912));
        assert_eq!(depth.offset, (748.0, 0.0));
        depth.asked = Some(Some(384.0));
        depth.asking = true;
        assert_eq!(sides(placed(&mut depth, Edge::Right)), (2172, 0, 768, 1912));
        assert_eq!(depth.offset, (556.0, 0.0));
        assert!(depth.applied == Applied::Known(Some(384.0)));
        depth.asked = Some(None);
        assert_eq!(sides(placed(&mut depth, Edge::Right)), sides(CANVAS));
        assert_eq!(depth.offset, (0.0, 0.0));
        assert!(depth.applied == Applied::Known(None));
    }

    #[test]
    fn a_drag_covers_the_whole_canvas() {
        let depth = Depth {
            asked: Some(Some(96.0)),
            asking: true,
            ..Depth::default()
        };
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, true));
        assert_eq!(sides(plan.frame), sides(CANVAS));
    }

    #[test]
    fn a_host_without_shallow_windows_keeps_the_canvas_it_placed_even_wider() {
        // #725 P1-02: a Wayland layer HUD covers its whole output, wider than
        // the planned 940-point column; its page must lay out on all of it.
        let mut depth = Depth::default();
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (false, false));
        assert_eq!(sides(plan.frame), sides(CANVAS));
        let output = LogicalRect {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1080.0,
        };
        depth.placing(None);
        depth.placed(&plan, output, CANVAS, 2.0, Edge::Right);
        assert!(depth.applied == Applied::Known(None));
        let canvas = depth.canvas(output, CANVAS, 2.0);
        assert_eq!(
            (canvas.x, canvas.y, canvas.width, canvas.height),
            (0.0, 0.0, 1920.0, 1080.0)
        );
    }

    #[test]
    fn a_whole_window_read_back_narrower_is_not_known_whole() {
        // #725 P2-06: a Mac window AppKit left 192 points wide after it was
        // asked to cover the whole canvas is placed again, not taken as done.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right);
        depth.asked = Some(None);
        depth.asking = true;
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        let narrow = LogicalRect {
            x: 1278.0,
            y: 0.0,
            width: 192.0,
            height: 956.0,
        };
        depth.placing(None);
        depth.placed(&plan, narrow, CANVAS, 2.0, Edge::Right);
        assert!(depth.applied == Applied::Unknown);
        assert!(!depth.whole, "a drag must still grow it first");
    }

    #[test]
    fn a_placement_not_read_back_as_planned_leaves_the_depth_unknown() {
        // #725 P2-06: a failed or unconfirmed placement is placed again.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right);
        depth.placing(None);
        assert!(depth.applied == Applied::Unknown, "until the read-back");
        depth.asked = Some(Some(384.0));
        depth.asking = true;
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        // AppKit left the window 192 points wide.
        let left = LogicalRect {
            x: 1278.0,
            y: 0.0,
            width: 192.0,
            height: 956.0,
        };
        depth.placed(&plan, left, CANVAS, 2.0, Edge::Right);
        assert!(depth.applied == Applied::Unknown);
        assert_eq!(depth.offset, (748.0, 0.0), "where the window really is");
        // Not knowing, a configuration that is not a page's request covers
        // everything rather than guess.
        depth.asking = false;
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        assert_eq!(sides(plan.frame), sides(CANVAS));
    }

    #[test]
    fn a_window_trimmed_along_its_edge_keeps_the_canvas_where_the_page_is_pinned() {
        // #725 P2-09: a menu bar trims the top 24 points. The page stays
        // pinned at the canvas's top (y 0); the pointer and pendants must use
        // that same top, not the window's.
        let mut depth = Depth {
            asked: Some(Some(384.0)),
            asking: true,
            ..Depth::default()
        };
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        let trimmed = LogicalRect {
            x: 1086.0,
            y: 24.0,
            width: 384.0,
            height: 932.0,
        };
        depth.placing(None);
        depth.placed(&plan, trimmed, CANVAS, 2.0, Edge::Right);
        assert!(depth.applied == Applied::Known(Some(384.0)));
        assert_eq!(depth.offset, (556.0, 24.0));
        let canvas = depth.canvas(trimmed, CANVAS, 2.0);
        assert_eq!(
            (canvas.x, canvas.y, canvas.width, canvas.height),
            (530.0, 0.0, 940.0, 956.0)
        );
        assert_eq!(from_window((1086.0, 24.0), depth.offset), (530.0, 0.0));
    }

    #[test]
    fn only_a_page_request_narrows_a_configuration_keeps_what_is_there() {
        // #725 P2-02: saving a new position reconfigures the window; it must
        // not narrow a window the page has not asked to narrow yet.
        let mut depth = Depth {
            asked: Some(Some(384.0)),
            asking: true,
            ..Depth::default()
        };
        placed(&mut depth, Edge::Right);
        depth.asked = Some(Some(192.0));
        depth.asking = false;
        let keep = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        assert_eq!(sides(keep.frame), (2172, 0, 768, 1912));
        depth.asking = true;
        let asked = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        assert_eq!(sides(asked.frame), (2556, 0, 384, 1912));
    }

    #[test]
    fn a_new_page_claiming_the_window_voids_every_older_page_request() {
        // #725 P1-01: a page instance claims the window; any request of an
        // earlier one, on its way or later, is refused, and a refusal never
        // hands it a way back.
        let mut depth = Depth::default();
        let old = depth.claim();
        assert!(depth.writes(old));
        let new = depth.claim();
        assert!(new > old);
        assert!(!depth.writes(old));
        assert!(depth.writes(new));
        let refused = depth.state(old, false);
        assert_eq!((refused.epoch, refused.accepted), (old, false));
    }

    #[test]
    fn every_read_back_moves_the_revision_the_page_follows() {
        // #725 P2-08: the host placing the window on its own (a retry after a
        // failed reconfiguration) reaches the page through its geometry.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right);
        let first = depth.report(true);
        depth.asking = false;
        depth.placing(None);
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, false));
        depth.placed(&plan, logical(plan.frame), CANVAS, 2.0, Edge::Right);
        let then = depth.report(true);
        assert!(then.revision > first.revision);
        assert!(then.follows && then.known);
    }

    #[test]
    fn the_canvas_starts_where_the_window_starts_less_its_offset() {
        // #725 P2-03: a 192-point window at x 1278 shows a canvas from 530.
        assert_eq!(from_window((1278.0, 0.0), (748.0, 0.0)), (530.0, 0.0));
        assert_eq!(from_window((530.0, 0.0), (0.0, 0.0)), (530.0, 0.0));
    }

    #[test]
    fn a_placement_under_way_is_reported_unknown_with_a_new_revision() {
        // #725 P2-05: a placement that fails half way leaves the window
        // unknown; a page must not mistake that for the last known depth.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right);
        let known = depth.report(true);
        depth.placing(None);
        let unknown = depth.report(true);
        assert!(!unknown.known);
        assert!(unknown.revision > known.revision);
    }

    #[test]
    fn a_drag_goes_on_only_once_the_window_was_read_back_whole() {
        // #725 P2-11: AppKit leaving the window 192 points wide must not let
        // a drag preview where the window is not.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right);
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, (true, true));
        let narrow = LogicalRect {
            x: 1278.0,
            y: 0.0,
            width: 192.0,
            height: 956.0,
        };
        depth.placing(None);
        depth.placed(&plan, narrow, CANVAS, 2.0, Edge::Right);
        assert!(depth.grown().is_err());
        depth.placing(None);
        depth.placed(&plan, logical(plan.frame), CANVAS, 2.0, Edge::Right);
        assert!(depth.grown().is_ok());
    }

    #[test]
    fn a_placement_that_never_read_back_must_grow_before_a_drag() {
        // #726: the window was whole, then a placement failed before its
        // read-back: a drag must not trust the whole canvas of before.
        let mut depth = Depth {
            asked: Some(None),
            asking: true,
            ..Depth::default()
        };
        placed(&mut depth, Edge::Right);
        assert!(depth.grown().is_ok());
        depth.placing(None);
        assert!(!depth.whole);
        assert!(depth.grown().is_err());
    }
}
