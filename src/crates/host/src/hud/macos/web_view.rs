//! The HUD's WKWebView inside its panel.
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{class, msg_send, sel, Message};
use objc2_app_kit::{NSView, NSWindow};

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
/// open (#720) would show it as a dark band for a frame or two.
pub(super) fn transparent(window: &NSWindow) {
    window.setOpaque(false);
    let Some(web) = window.contentView().and_then(|content| find(&content)) else {
        return;
    };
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
