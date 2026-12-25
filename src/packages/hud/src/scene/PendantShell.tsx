import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { PendantLayout, PendantRect } from "../app-pendant";
import { pendantAnchor } from "./pendant-anchor";
import { resume, settle } from "./settle";

const SHADOW =
  "drop-shadow(0 1px 1px rgba(0,0,0,.22)) drop-shadow(0 8px 14px rgba(0,0,0,.24))";

/** The part every self-built app's pendant shares (串挂同款, #155): the dashed
 * cord, the app's ball hung bare from it (no paper ring since 2026-11-11), the
 * sway from where the cord is tied. The app brings its ball's face (`children`) and its own motions,
 * keyed in global.css on `app`. */
export function PendantShell({
  app,
  layout,
  name,
  light,
  still,
  carried = false,
  open,
  data,
  onPress,
  children,
}: {
  /** Which app: global.css keys each app's motions on it. */
  app: string;
  layout: PendantLayout;
  /** The ball's accessible name. */
  name: string;
  light: boolean;
  /** Reduced motion, or animations turned off. */
  still: boolean;
  /** The strip is being dragged: the pendant rides along with it and takes
   * no pointer. */
  carried?: boolean;
  /** The app's panel shows: the ball's halo. */
  open: boolean;
  /** More data-* attributes for the app's styles (its state). */
  data?: Record<string, string | undefined>;
  /** A click on the ball, with its box in the page's points. */
  onPress: (anchor: PendantRect) => void;
  children: ReactNode;
}) {
  const { frame, horizontal, reversed, cord, ball } = layout;
  // Under the pointer, kept by hand rather than :hover so a leave can read
  // the swing's angle before it stops.
  const [hover, setHover] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // The shadow goes on once every picture in the ball has come or failed
  // (#794): when one turns up inside a drop-shadow filter, the system's WebKit
  // (macOS 27.2, webkit.org/b/322424) redraws the picture's own box and not the
  // shadow round it, which stayed cut to a square. Putting the filter on redraws
  // it all. Pictures over 500 KB decoded would still turn up later, on their own
  // (`decoding`).
  const [shaded, setShaded] = useState(false);
  const shade = (ball: HTMLElement | null) => {
    if (!ball) return;
    const pictures = [...ball.querySelectorAll("img")];
    for (const picture of pictures) picture.decoding = "sync";
    if (pictures.every((picture) => picture.complete)) setShaded(true);
  };
  const cordColor = light ? "rgba(42,41,37,.5)" : "rgba(236,231,220,.5)";
  // Along the top or bottom the cord meets the ball at its middle.
  const cordStyle: CSSProperties = horizontal
    ? {
        width: cord,
        height: 0,
        marginTop: ball / 2,
        borderTop: `1.5px dashed ${cordColor}`,
      }
    : { width: 0, height: cord, borderLeft: `1.5px dashed ${cordColor}` };
  const ballButton = (
    <button
      ref={shade}
      type="button"
      className="hud-app-pendant-ball"
      aria-label={name}
      aria-pressed={open}
      onLoadCapture={(event) => shade(event.currentTarget)}
      onErrorCapture={(event) => shade(event.currentTarget)}
      onClick={(event) => {
        const scene = event.currentTarget.closest(".hud-scene");
        onPress(
          pendantAnchor(
            event.currentTarget.getBoundingClientRect(),
            scene?.getBoundingClientRect(),
          ),
        );
      }}
      style={{
        position: "relative",
        width: ball,
        height: ball,
        flex: "none",
        padding: 0,
        border: 0,
        borderRadius: "50%",
        background: "none",
        filter: shaded ? SHADOW : undefined,
        cursor: "pointer",
      }}
    >
      <span
        className="hud-pendant-face"
        style={{
          position: "relative",
          display: "block",
          width: ball,
          height: ball,
        }}
      >
        {children}
      </span>
    </button>
  );
  const parts = [
    <span
      key="cord"
      aria-hidden="true"
      style={{ flex: "none", ...cordStyle }}
    />,
    <span key="ball" style={{ display: "flex" }}>
      {ballButton}
    </span>,
  ];
  // The pendant swings from where its cord is tied.
  const pivot = horizontal
    ? reversed
      ? "100% 50%"
      : "0 50%"
    : reversed
      ? "50% 100%"
      : "50% 0";
  const dataAttributes = Object.fromEntries(
    Object.entries(data ?? {}).map(([key, value]) => [`data-${key}`, value]),
  );
  return (
    <div
      ref={root}
      className="hud-app-pendant"
      data-app={app}
      data-motion={still ? "still" : "on"}
      data-hover={hover}
      data-open={open}
      onPointerEnter={() => {
        resume(root.current);
        setHover(true);
      }}
      onPointerLeave={() => {
        if (!still) settle(root.current);
        setHover(false);
      }}
      {...dataAttributes}
      style={{
        position: "absolute",
        left: frame.x,
        top: frame.y,
        width: frame.width,
        height: frame.height,
        zIndex: 3,
        userSelect: "none",
        pointerEvents: carried ? "none" : undefined,
      }}
    >
      <div
        className="hud-pendant-sway"
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: horizontal ? "row" : "column",
          alignItems: horizontal ? "flex-start" : "center",
          transformOrigin: pivot,
        }}
      >
        {reversed ? parts.reverse() : parts}
      </div>
    </div>
  );
}
