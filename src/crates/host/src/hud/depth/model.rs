//! What a HUD window knows about its depth: what the page asked, where the
//! window was placed and read back, and the tickets that order the page's
//! requests (#720, #725).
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
    /// The last ticket handed out and the newest one accepted (#725 P1-01).
    issued: u64,
    accepted: u64,
    /// Where the window's top-left lies in the canvas, in points.
    pub(in crate::hud) offset: (f64, f64),
    /// Whether the window covers the whole canvas now.
    pub(in crate::hud) whole: bool,
    /// The display the window was last placed on, for a depth change.
    pub(in crate::hud) display: Option<Display>,
}

/// Where a window is to go, before it is placed there.
pub(in crate::hud) struct Plan {
    /// The part of the canvas, in physical pixels.
    pub(in crate::hud) frame: Rect,
    depth: Option<f64>,
    offset: (f64, f64),
}

/// What the page is told after each request: where the window is, whether
/// that is known, whether its request was taken, and its next ticket.
#[derive(serde::Serialize)]
pub struct DepthState {
    ticket: u64,
    depth: Option<f64>,
    known: bool,
    accepted: bool,
}

impl Depth {
    /// The part of `canvas` (physical pixels) the window is to cover. A host
    /// without shallow windows, or a drag, which previews across the whole
    /// canvas, always covers all of it. A page's request goes where it asks;
    /// any other configuration keeps the window's depth, or covers the whole
    /// canvas while that is not known.
    pub(in crate::hud) fn plan(&self, canvas: Rect, scale: f64, edge: Edge, shallow: bool) -> Plan {
        let asked = self.asked.unwrap_or(Some(STARTING_DEPTH));
        let depth = match (shallow, self.asking, self.applied) {
            (false, _, _) => None,
            (true, true, _) | (true, false, Applied::Never) => asked,
            (true, false, Applied::Known(depth)) => depth,
            (true, false, Applied::Unknown) => None,
        };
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

    /// The window is about to move on `display`: until it is read back,
    /// nothing is known.
    pub(in crate::hud) fn placing(&mut self, display: Option<&Display>) {
        self.applied = Applied::Unknown;
        if let Some(display) = display {
            self.display = Some(display.clone());
        }
    }

    /// The window was placed and read back at `placed` (points). A whole
    /// window is whatever its host gave; a shallow one counts when its depth
    /// and its edge are where planned. Otherwise the depth stays unknown, and
    /// the offset is where the window really starts.
    pub(in crate::hud) fn placed(
        &mut self,
        plan: &Plan,
        placed: LogicalRect,
        canvas: Rect,
        scale: f64,
        edge: Edge,
    ) {
        self.whole = plan.depth.is_none();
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
        if self.whole || same {
            self.applied = Applied::Known(plan.depth);
            self.offset = plan.offset;
        } else {
            self.applied = Applied::Unknown;
            self.offset = (
                placed.x - f64::from(canvas.x) / scale,
                placed.y - f64::from(canvas.y) / scale,
            );
        }
    }

    /// The next ticket: every request a page of this window sends carries
    /// the one its last answer gave (#725 P1-01).
    pub(in crate::hud) fn ticket(&mut self) -> u64 {
        self.issued += 1;
        self.issued
    }

    /// Takes a request's ticket unless a newer one was accepted already; the
    /// same page sending its ticket again after a failure is taken.
    pub(in crate::hud) fn accept(&mut self, ticket: u64) -> bool {
        if ticket < self.accepted {
            return false;
        }
        self.accepted = ticket;
        true
    }

    pub(in crate::hud) fn state(&mut self, accepted: bool) -> DepthState {
        let (depth, known) = match self.applied {
            Applied::Known(depth) => (depth, true),
            _ => (None, false),
        };
        DepthState {
            ticket: self.ticket(),
            depth,
            known,
            accepted,
        }
    }

    /// The whole canvas in points, from where the window was `placed`. A
    /// whole window is the canvas its host placed, which may be wider than
    /// planned: a Wayland layer HUD covers its whole output (#725 P1-02).
    pub(in crate::hud) fn canvas(
        &self,
        placed: LogicalRect,
        canvas: Rect,
        scale: f64,
    ) -> LogicalRect {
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

    fn logical(rect: Rect) -> LogicalRect {
        LogicalRect {
            x: f64::from(rect.x) / 2.0,
            y: f64::from(rect.y) / 2.0,
            width: f64::from(rect.width) / 2.0,
            height: f64::from(rect.height) / 2.0,
        }
    }

    /// Plans and places the window exactly where planned.
    fn placed(depth: &mut Depth, edge: Edge, shallow: bool) -> Rect {
        let plan = depth.plan(CANVAS, 2.0, edge, shallow);
        depth.placing(None);
        depth.placed(&plan, logical(plan.frame), CANVAS, 2.0, edge);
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
        depth.asking = true;
        assert_eq!(
            sides(placed(&mut depth, Edge::Right, true)),
            (2172, 0, 768, 1912)
        );
        assert_eq!(depth.offset, (556.0, 0.0));
        assert!(depth.applied == Applied::Known(Some(384.0)));
        depth.asked = Some(None);
        assert_eq!(sides(placed(&mut depth, Edge::Right, true)), sides(CANVAS));
        assert_eq!(depth.offset, (0.0, 0.0));
        assert!(depth.applied == Applied::Known(None));
    }

    #[test]
    fn a_host_without_shallow_windows_covers_the_whole_canvas() {
        let mut depth = Depth {
            asked: Some(Some(96.0)),
            asking: true,
            ..Depth::default()
        };
        assert_eq!(sides(placed(&mut depth, Edge::Right, false)), sides(CANVAS));
        assert_eq!(depth.offset, (0.0, 0.0));
    }

    #[test]
    fn the_page_keeps_the_whole_canvas_wherever_the_window_ends() {
        let mut depth = Depth {
            asked: Some(Some(384.0)),
            asking: true,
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
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, false);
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
    fn a_placement_not_read_back_as_planned_leaves_the_depth_unknown() {
        // #725 P2-06: a failed or unconfirmed placement is placed again.
        let mut depth = Depth::default();
        placed(&mut depth, Edge::Right, true);
        depth.placing(None);
        assert!(depth.applied == Applied::Unknown, "until the read-back");
        depth.asked = Some(Some(384.0));
        depth.asking = true;
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, true);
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
        assert_eq!(
            sides(depth.plan(CANVAS, 2.0, Edge::Right, true).frame),
            sides(CANVAS)
        );
    }

    #[test]
    fn a_menu_bar_trimming_the_top_still_reads_back_as_the_depth_asked() {
        let mut depth = Depth {
            asked: Some(Some(384.0)),
            asking: true,
            ..Depth::default()
        };
        let plan = depth.plan(CANVAS, 2.0, Edge::Right, true);
        let trimmed = LogicalRect {
            x: 1086.0,
            y: 24.0,
            width: 384.0,
            height: 932.0,
        };
        depth.placing(None);
        depth.placed(&plan, trimmed, CANVAS, 2.0, Edge::Right);
        assert!(depth.applied == Applied::Known(Some(384.0)));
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
        placed(&mut depth, Edge::Right, true);
        depth.asked = Some(Some(192.0));
        depth.asking = false;
        assert_eq!(
            sides(depth.plan(CANVAS, 2.0, Edge::Right, true).frame),
            (2172, 0, 768, 1912)
        );
        depth.asking = true;
        assert_eq!(
            sides(depth.plan(CANVAS, 2.0, Edge::Right, true).frame),
            (2556, 0, 384, 1912)
        );
    }

    #[test]
    fn a_request_older_than_the_newest_accepted_one_is_refused() {
        // #725 P1-01: tickets go up for every page of this window, reloads
        // included; a narrowing that took its ticket before a widening was
        // accepted can never land after it.
        let mut depth = Depth::default();
        let old = depth.ticket();
        let new = depth.ticket();
        assert!(new > old);
        assert!(depth.accept(new));
        assert!(!depth.accept(old));
        assert!(
            depth.accept(new),
            "the same page trying again after a failure"
        );
    }

    #[test]
    fn the_canvas_starts_where_the_window_starts_less_its_offset() {
        // #725 P2-03: a 192-point window at x 1278 shows a canvas from 530.
        assert_eq!(from_window((1278.0, 0.0), (748.0, 0.0)), (530.0, 0.0));
        assert_eq!(from_window((530.0, 0.0), (0.0, 0.0)), (530.0, 0.0));
    }
}
