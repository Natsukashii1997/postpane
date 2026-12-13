//! The HUD's WKWebView inside its panel.
use super::super::{Edge, Rect};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{class, msg_send, sel, Message};
use objc2_app_kit::{NSAutoresizingMaskOptions, NSView, NSWindow};
use objc2_foundation::{NSPoint, NSRect, NSSize};

/// The web view in `view` or among its subviews.
pub(super) fn find(view: &NSView) -> Option<Retained<NSView>> {
    if view.isKindOfClass(class!(WKWebView)) {
        return Some(view.retain());
    }
    view.subviews().iter().find_map(|child| find(&child))
}

/// The window and its web view are see-through everywhere, including where
/// WebKit has not painted yet. WebKit fills that part with its "under page"
/// colour, dark by default: a sidebar window that grows as its panel starts to
/// open (#720) would show it as a dark band for a frame or two. Before the
/// window moves, the web view is held to `edge` at its size: AppKit then moves
/// it with the window in the same transaction instead of resizing it, which
/// made WebKit lay the page out again and show nothing for two frames.
pub(super) fn transparent(window: &NSWindow, edge: Edge) {
    window.setOpaque(false);
    let Some(web) = window.contentView().and_then(|content| find(&content)) else {
        return;
    };
    web.setAutoresizingMask(pin_mask(edge));
    if !web.respondsToSelector(sel!(setUnderPageBackgroundColor:)) {
        return;
    }
    // SAFETY: NSColor.clearColor returns a shared colour object, and the web
    // view answers setUnderPageBackgroundColor:, checked just above.
    unsafe {
        let clear: *mut AnyObject = msg_send![class!(NSColor), clearColor];
        let _: () = msg_send![&*web, setUnderPageBackgroundColor: clear];
    }
}

/// After the window moved: the web view covers exactly the whole `canvas`
/// (physical pixels), wherever the window ends; the window only clips it.
/// Returns the window's content rectangle, in AppKit's screen points.
pub(super) fn pin(window: &NSWindow, canvas: Rect, primary_top: f64) -> NSRect {
    let content = window.contentRectForFrameRect(window.frame());
    let Some(web) = window.contentView().and_then(|view| find(&view)) else {
        return content;
    };
    let scale = window.backingScaleFactor();
    let points = |value: i32| f64::from(value) / scale;
    let canvas = (
        points(canvas.x),
        points(canvas.y),
        f64::from(canvas.width) / scale,
        f64::from(canvas.height) / scale,
    );
    let (origin, size) = (content.origin, content.size);
    let at = (origin.x, origin.y, size.width, size.height);
    let (x, y, width, height) = page_frame(canvas, at, primary_top);
    web.setFrame(NSRect::new(NSPoint::new(x, y), NSSize::new(width, height)));
    content
}

/// The web view's frame in its content view's points (from the bottom left),
/// for a canvas given from the top left of the primary screen, whose top is
/// `primary_top`, and a window content rectangle in AppKit's screen points.
fn page_frame(
    canvas: (f64, f64, f64, f64),
    content: (f64, f64, f64, f64),
    primary_top: f64,
) -> (f64, f64, f64, f64) {
    let (x, y, width, height) = canvas;
    let bottom = primary_top - y - height;
    (x - content.0, bottom - content.1, width, height)
}

/// What holds the web view to the docked edge at its size as the window
/// around it grows or shrinks: only the margin away from the edge stretches.
fn pin_mask(edge: Edge) -> NSAutoresizingMaskOptions {
    match edge {
        Edge::Right => NSAutoresizingMaskOptions::ViewMinXMargin,
        Edge::Left => NSAutoresizingMaskOptions::ViewMaxXMargin,
        Edge::Top => NSAutoresizingMaskOptions::ViewMinYMargin,
        Edge::Bottom => NSAutoresizingMaskOptions::ViewMaxYMargin,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_stays_the_whole_canvas_wherever_the_window_ends() {
        // #720 round 4: a right-docked canvas 940 points wide from x 530 on a
        // screen 956 high, seen through a window 192 wide at x 1278. AppKit
        // counts from the bottom left; the web view's frame is in the content
        // view's points, so it starts 748 points left of the window.
        let content = (1278.0, 0.0, 192.0, 956.0);
        let canvas = (530.0, 0.0, 940.0, 956.0);
        assert_eq!(
            page_frame(canvas, content, 956.0),
            (-748.0, 0.0, 940.0, 956.0)
        );
        // The whole window: the same frame as the window's content.
        let whole = (530.0, 0.0, 940.0, 956.0);
        assert_eq!(page_frame(canvas, whole, 956.0), (0.0, 0.0, 940.0, 956.0));
        // A bottom-docked canvas 300 high shown 120 high: the window's top is
        // inside the canvas, so the page starts below the window's bottom.
        let canvas = (200.0, 656.0, 940.0, 300.0);
        let content = (200.0, 0.0, 940.0, 120.0);
        assert_eq!(page_frame(canvas, content, 956.0), (0.0, 0.0, 940.0, 300.0));
        let content = (200.0, 180.0, 940.0, 120.0);
        assert_eq!(
            page_frame(canvas, content, 956.0),
            (0.0, -180.0, 940.0, 300.0)
        );
    }

    #[test]
    fn the_page_is_held_to_its_edge_and_never_resized_with_the_window() {
        let sizable = NSAutoresizingMaskOptions::ViewWidthSizable
            | NSAutoresizingMaskOptions::ViewHeightSizable;
        for edge in [Edge::Top, Edge::Right, Edge::Bottom, Edge::Left] {
            assert!(!pin_mask(edge).intersects(sizable));
        }
        assert_eq!(
            pin_mask(Edge::Right),
            NSAutoresizingMaskOptions::ViewMinXMargin
        );
        assert_eq!(
            pin_mask(Edge::Left),
            NSAutoresizingMaskOptions::ViewMaxXMargin
        );
        assert_eq!(
            pin_mask(Edge::Top),
            NSAutoresizingMaskOptions::ViewMinYMargin
        );
        assert_eq!(
            pin_mask(Edge::Bottom),
            NSAutoresizingMaskOptions::ViewMaxYMargin
        );
    }
}
